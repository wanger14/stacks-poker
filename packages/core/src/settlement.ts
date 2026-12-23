/**
 * Settlement: turn each player's net result into a list of payments.
 *
 * Default is "fewest payments" using a greedy min-cash-flow: repeatedly match
 * the biggest debtor with the biggest creditor. It never needs more than
 * (players - 1) payments. Finding the TRUE minimum number of payments is
 * NP-hard (it reduces to subset-sum), so greedy is the standard practical choice.
 *
 * The app never moves money. These are instructions people follow in their own
 * bank / payment app.
 */
import { assertCents, sumCents, type Cents } from "./money";

export interface Net {
  playerId: string;
  netCents: Cents;
}

export interface Payment {
  fromPlayerId: string;
  toPlayerId: string;
  amountCents: Cents;
}

export class SettlementError extends Error {
  override name = "SettlementError";
}

function assertBalanced(nets: readonly Net[]): void {
  nets.forEach((n) => assertCents(n.netCents));
  const total = sumCents(nets.map((n) => n.netCents));
  if (total !== 0) throw new SettlementError(`Nets must sum to zero before settling (off by ${total} cents)`);
}

/** Fewest-payments settlement (greedy, deterministic: ties broken by playerId). */
export function settleFewestPayments(nets: readonly Net[]): Payment[] {
  assertBalanced(nets);
  const order = (a: { id: string; amt: number }, b: { id: string; amt: number }) =>
    b.amt - a.amt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const creditors = nets.filter((n) => n.netCents > 0).map((n) => ({ id: n.playerId, amt: n.netCents }));
  const debtors = nets.filter((n) => n.netCents < 0).map((n) => ({ id: n.playerId, amt: -n.netCents }));
  const payments: Payment[] = [];

  while (creditors.length && debtors.length) {
    creditors.sort(order);
    debtors.sort(order);
    const c = creditors[0]!;
    const d = debtors[0]!;
    const amount = Math.min(c.amt, d.amt);
    payments.push({ fromPlayerId: d.id, toPlayerId: c.id, amountCents: amount });
    c.amt -= amount;
    d.amt -= amount;
    if (c.amt === 0) creditors.shift();
    if (d.amt === 0) debtors.shift();
  }
  return payments;
}

/** Everyone settles with the banker: losers pay the banker, the banker pays winners. */
export function settleWithBanker(nets: readonly Net[], bankerId: string): Payment[] {
  assertBalanced(nets);
  if (!nets.some((n) => n.playerId === bankerId)) throw new SettlementError("Banker must be a player in the game");
  const payments: Payment[] = [];
  for (const n of [...nets].sort((a, b) => (a.playerId < b.playerId ? -1 : 1))) {
    if (n.playerId === bankerId || n.netCents === 0) continue;
    payments.push(
      n.netCents < 0
        ? { fromPlayerId: n.playerId, toPlayerId: bankerId, amountCents: -n.netCents }
        : { fromPlayerId: bankerId, toPlayerId: n.playerId, amountCents: n.netCents },
    );
  }
  return payments;
}

/** Add this game's nets onto running room balances (for groups that settle monthly). */
export function applyCarryOver(previous: readonly Net[], current: readonly Net[]): Net[] {
  const map = new Map<string, Cents>();
  for (const n of [...previous, ...current]) map.set(n.playerId, (map.get(n.playerId) ?? 0) + n.netCents);
  return [...map.entries()].map(([playerId, netCents]) => ({ playerId, netCents })).sort((a, b) => (a.playerId < b.playerId ? -1 : 1));
}

/** Check that a set of payments exactly settles the nets (used in tests and before saving). */
export function paymentsSettle(nets: readonly Net[], payments: readonly Payment[]): boolean {
  const bal = new Map<string, Cents>(nets.map((n) => [n.playerId, n.netCents]));
  for (const p of payments) {
    if (p.amountCents <= 0) return false;
    bal.set(p.fromPlayerId, (bal.get(p.fromPlayerId) ?? 0) + p.amountCents);
    bal.set(p.toPlayerId, (bal.get(p.toPlayerId) ?? 0) - p.amountCents);
  }
  return [...bal.values()].every((v) => v === 0);
}

// ---- Payment status ------------------------------------------------------

export type PaymentStatus = "unpaid" | "marked_sent" | "confirmed_received";
export type PaymentAction = "mark_sent" | "confirm_received" | "undo";

/**
 * Unpaid -> Marked sent (by payer) -> Confirmed received (by receiver).
 * The receiver may also confirm directly (e.g. cash handed over).
 */
export function nextPaymentStatus(
  status: PaymentStatus,
  action: PaymentAction,
  actor: "payer" | "receiver",
): PaymentStatus {
  if (action === "mark_sent" && actor === "payer" && status === "unpaid") return "marked_sent";
  if (action === "confirm_received" && actor === "receiver" && status !== "confirmed_received") return "confirmed_received";
  if (action === "undo" && actor === "payer" && status === "marked_sent") return "unpaid";
  if (action === "undo" && actor === "receiver" && status === "confirmed_received") return "marked_sent";
  throw new SettlementError(`Can't ${action} as ${actor} when payment is ${status}`);
}

// ---- e-Transfer helpers ---------------------------------------------------

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Suggested memo, e.g. "Stacks Dec 2 game". Kept short: banks limit memo length. */
export function settlementMemo(appName: string, gameDate: Date): string {
  return `${appName} ${MONTHS[gameDate.getMonth()]} ${gameDate.getDate()} game`.slice(0, 60);
}

/** Median of numbers (used for time-to-pay). Returns undefined for an empty list. */
export function median(values: readonly number[]): number | undefined {
  if (!values.length) return undefined;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1]! + s[mid]!) / 2;
}

/** Reminder nudges are rate-limited: at most one per `minHoursBetween`, max `maxReminders` total. */
export function canSendReminder(
  sentAt: readonly string[],
  now: Date,
  opts: { minHoursBetween: number; maxReminders: number; enabled: boolean } = { minHoursBetween: 24, maxReminders: 3, enabled: true },
): boolean {
  if (!opts.enabled || sentAt.length >= opts.maxReminders) return false;
  const last = sentAt.reduce((m, t) => (t > m ? t : m), "");
  return !last || now.getTime() - Date.parse(last) >= opts.minHoursBetween * 3_600_000;
}
