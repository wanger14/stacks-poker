/**
 * Smart settle-up for a finished game.
 *
 * 1. chipPayouts(): turns everyone's final chip count into money, exactly. The pot is shared in proportion
 *    to chips using the largest-remainder method, so the payouts always add up to the pot to the cent.
 * 2. settleSmart(): finds the FEWEST possible e-Transfers. It splits the players into the largest number of
 *    groups whose results cancel out (each group of k people needs only k-1 transfers), using an exact
 *    search over subsets. Home games are small, so this is instant; above 16 players it falls back to the
 *    greedy method, which is never worse than players - 1 transfers.
 *
 * The app never moves money: these are instructions people follow in their own bank app.
 */
import { assertCents, sumCents, type Cents } from "./money";
import { settleFewestPayments, SettlementError, type Net, type Payment } from "./settlement";

export interface ChipStack {
  playerId: string;
  chips: number;
}

/** Share `potCents` in proportion to chips. Sum of payouts === potCents exactly. */
export function chipPayouts(stacks: readonly ChipStack[], potCents: Cents): { playerId: string; payoutCents: Cents }[] {
  assertCents(potCents, "potCents");
  for (const s of stacks) {
    if (!Number.isInteger(s.chips) || s.chips < 0) throw new SettlementError("Chip counts must be whole numbers of 0 or more");
  }
  const total = stacks.reduce((a, s) => a + s.chips, 0);
  if (total === 0) throw new SettlementError("Nobody has any chips: the total chip count is 0");
  if (potCents * total > Number.MAX_SAFE_INTEGER || potCents * Math.max(...stacks.map((s) => s.chips)) > Number.MAX_SAFE_INTEGER) {
    throw new SettlementError("Numbers too large to split exactly");
  }
  const parts = stacks.map((s) => {
    const exact = potCents * s.chips;
    return { playerId: s.playerId, base: Math.floor(exact / total), rem: exact % total };
  });
  let left = potCents - parts.reduce((a, p) => a + p.base, 0);
  const order = [...parts].sort((a, b) => b.rem - a.rem || (a.playerId < b.playerId ? -1 : a.playerId > b.playerId ? 1 : 0));
  for (const p of order) {
    if (left <= 0) break;
    if (p.rem > 0) { p.base += 1; left -= 1; }
  }
  return parts.map((p) => ({ playerId: p.playerId, payoutCents: p.base }));
}

export interface SmartSettlement {
  payments: Payment[];
  /** How many transfers the simple "biggest loser pays biggest winner" method would need. */
  greedyCount: number;
  /** True when the exact search ran (16 or fewer people with a non-zero result). */
  optimal: boolean;
  explanation: string[];
}

const byId = (a: Net, b: Net) => (a.playerId < b.playerId ? -1 : a.playerId > b.playerId ? 1 : 0);
const popcount = (x: number) => { let c = 0; while (x) { x &= x - 1; c++; } return c; };

export const SMART_SETTLE_MAX_PLAYERS = 16;

export function settleSmart(nets: readonly Net[]): SmartSettlement {
  nets.forEach((n) => assertCents(n.netCents));
  const total = sumCents(nets.map((n) => n.netCents));
  if (total !== 0) throw new SettlementError(`Results must add up to zero before settling (off by ${total} cents)`);
  const greedy = settleFewestPayments(nets);
  const active = nets.filter((n) => n.netCents !== 0).sort(byId);
  const n = active.length;
  if (n === 0) return { payments: [], greedyCount: 0, optimal: true, explanation: ["Everyone broke even. Nobody owes anything."] };
  if (n > SMART_SETTLE_MAX_PLAYERS) {
    return { payments: greedy, greedyCount: greedy.length, optimal: false,
      explanation: [`${greedy.length} transfers. With more than ${SMART_SETTLE_MAX_PLAYERS} players the biggest loser pays the biggest winner until everyone is square.`] };
  }

  const full = (1 << n) - 1;
  const sum = new Float64Array(1 << n);
  for (let m = 1; m <= full; m++) {
    const low = m & -m;
    sum[m] = sum[m ^ low]! + active[31 - Math.clz32(low)]!.netCents;
  }
  // best[m] = the most zero-sum groups the players in m can be split into (meaningful when sum[m] === 0).
  const best = new Int8Array(1 << n);
  for (let m = 1; m <= full; m++) {
    let b = 0;
    for (let rest = m; rest; rest &= rest - 1) {
      const without = m ^ (rest & -rest);
      if (best[without]! > b) b = best[without]!;
    }
    best[m] = b + (sum[m] === 0 ? 1 : 0);
  }

  // Peel off the smallest zero-sum groups that keep the optimum.
  const groups: number[] = [];
  let remaining = full;
  while (remaining) {
    let pick = remaining;
    let pickSize = popcount(remaining);
    for (let s = (remaining - 1) & remaining; s; s = (s - 1) & remaining) {
      if (sum[s] !== 0) continue;
      const size = popcount(s);
      if (size < pickSize && best[remaining ^ s]! + 1 === best[remaining]!) { pick = s; pickSize = size; }
    }
    groups.push(pick);
    remaining ^= pick;
  }

  const payments: Payment[] = [];
  for (const g of groups) {
    const members = active.filter((_, i) => g & (1 << i));
    payments.push(...settleFewestPayments(members));
  }
  const explanation = [
    payments.length === 1 ? "Just 1 transfer settles everyone." : `${payments.length} transfers settle everyone. That's the fewest possible.`,
  ];
  if (greedy.length > payments.length) explanation.push(`The usual "biggest loser pays biggest winner" method would take ${greedy.length}.`);
  if (groups.length > 1) explanation.push(`The results split into ${groups.length} groups that cancel out on their own, so nobody pays across groups.`);
  return { payments, greedyCount: greedy.length, optimal: true, explanation };
}

/** Everyone settles with one person (handy when the host collected the cash). */
export function settleThroughHost(nets: readonly Net[], hostId: string): Payment[] {
  const total = sumCents(nets.map((n) => n.netCents));
  if (total !== 0) throw new SettlementError(`Results must add up to zero before settling (off by ${total} cents)`);
  if (!nets.some((n) => n.playerId === hostId)) throw new SettlementError("The host must be a player");
  const out: Payment[] = [];
  for (const n of [...nets].sort(byId)) {
    if (n.playerId === hostId || n.netCents === 0) continue;
    out.push(n.netCents < 0 ? { fromPlayerId: n.playerId, toPlayerId: hostId, amountCents: -n.netCents } : { fromPlayerId: hostId, toPlayerId: n.playerId, amountCents: n.netCents });
  }
  return out;
}
