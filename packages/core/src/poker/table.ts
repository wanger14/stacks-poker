/**
 * No-limit Texas Hold'em table engine for the PRACTICE table (play chips only, never money).
 * Pure and immutable: every action returns a new state. Randomness is injected.
 *
 * Rules implemented: blinds (heads-up: button posts the small blind and acts first preflop),
 * check / call / bet / raise / fold / all-in, minimum raise = size of the last full raise,
 * a short all-in does not reopen raising for players who already acted, side pots,
 * uncalled bets returned, split pots (odd chips to the first winner left of the button).
 */
import { CardError, evaluateBest, fullDeck, type Card } from "./evaluator";
import { shuffle, type Rng } from "./equity";

export type Street = "preflop" | "flop" | "turn" | "river" | "showdown";

export interface Seat {
  id: string;
  name: string;
  isBot: boolean;
  stack: number;
  /** chips put in on the current street */
  bet: number;
  /** chips put in this hand (all streets) */
  committed: number;
  folded: boolean;
  allIn: boolean;
  /** not dealt in this hand (no chips) */
  out: boolean;
  hole: Card[];
}

export interface PotResult {
  amount: number;
  eligible: number[];
  winners: number[];
}

export interface HandResult {
  pots: PotResult[];
  /** chips won per seat index */
  won: number[];
  /** best hand name per seat that reached showdown */
  shown: Record<number, string>;
  /** true if the hand ended because everyone else folded */
  uncontested: boolean;
}

export interface LogLine {
  seat: number;
  text: string;
  street: Street;
}

export interface TableState {
  seats: Seat[];
  button: number;
  smallBlind: number;
  bigBlind: number;
  street: Street;
  board: Card[];
  deck: Card[];
  /** seat to act, or -1 when the hand is over */
  toAct: number;
  currentBet: number;
  minRaise: number;
  /** seats that still have to act this betting round, in order */
  pending: number[];
  /** seats that may only call or fold (a short all-in didn't reopen the betting for them) */
  noRaise: number[];
  handOver: boolean;
  result?: HandResult;
  log: LogLine[];
  handNumber: number;
}

export type TableAction = { type: "fold" } | { type: "check" } | { type: "call" } | { type: "raise"; to: number };

export interface LegalActions {
  toCall: number;
  canCheck: boolean;
  canCall: boolean;
  canRaise: boolean;
  /** smallest legal "raise to" (or bet) total for this street */
  minRaiseTo: number;
  /** all-in total for this street */
  maxRaiseTo: number;
}

export class TableError extends Error {
  override name = "TableError";
}

const inHand = (s: Seat) => !s.out && !s.folded;
const canAct = (s: Seat) => inHand(s) && !s.allIn;

/** Seat indexes after `from` (exclusive), wrapping, that satisfy `pred`. */
function after(seats: readonly Seat[], from: number, pred: (s: Seat) => boolean): number[] {
  const out: number[] = [];
  for (let k = 1; k <= seats.length; k++) {
    const i = (from + k) % seats.length;
    if (pred(seats[i]!)) out.push(i);
  }
  return out;
}

function put(seat: Seat, amount: number): number {
  const a = Math.min(amount, seat.stack);
  seat.stack -= a;
  seat.bet += a;
  seat.committed += a;
  if (seat.stack === 0) seat.allIn = true;
  return a;
}

export interface NewSeat {
  id: string;
  name: string;
  isBot: boolean;
  stack: number;
}

/** Deal a new hand. `button` is moved forward to a seat that has chips if needed. */
export function startHand(
  players: readonly NewSeat[],
  opts: { button: number; smallBlind: number; bigBlind: number; rng: Rng; handNumber?: number },
): TableState {
  if (opts.smallBlind <= 0 || opts.bigBlind < opts.smallBlind) throw new TableError("Blinds must be positive and big >= small");
  const seats: Seat[] = players.map((p) => ({
    ...p, bet: 0, committed: 0, folded: false, allIn: false, out: p.stack <= 0, hole: [],
  }));
  const live = seats.filter((s) => !s.out).length;
  if (live < 2) throw new TableError("Need at least 2 players with chips");
  let button = ((opts.button % seats.length) + seats.length) % seats.length;
  if (seats[button]!.out) button = after(seats, button, (s) => !s.out)[0]!;

  const order = after(seats, button, (s) => !s.out); // left of button ... button last
  const sb = live === 2 ? button : order[0]!;
  const bb = live === 2 ? order[0]! : order[1]!;

  const deck = shuffle(fullDeck(), opts.rng);
  for (let round = 0; round < 2; round++) for (const i of [...order]) seats[i]!.hole.push(deck.shift()!);

  const log: LogLine[] = [];
  put(seats[sb]!, opts.smallBlind);
  log.push({ seat: sb, text: `posts small blind ${seats[sb]!.bet}`, street: "preflop" });
  put(seats[bb]!, opts.bigBlind);
  log.push({ seat: bb, text: `posts big blind ${seats[bb]!.bet}`, street: "preflop" });

  const state: TableState = {
    seats, button, smallBlind: opts.smallBlind, bigBlind: opts.bigBlind, street: "preflop", board: [], deck,
    toAct: -1, currentBet: Math.max(opts.bigBlind, seats[sb]!.bet), minRaise: opts.bigBlind,
    pending: after(seats, bb, canAct), noRaise: [], handOver: false, log, handNumber: opts.handNumber ?? 1,
  };
  return settleRound(state);
}

export function legalActions(state: TableState): LegalActions {
  if (state.handOver || state.toAct < 0) throw new TableError("The hand is over");
  const seat = state.seats[state.toAct]!;
  const toCall = Math.min(state.currentBet - seat.bet, seat.stack);
  const maxRaiseTo = seat.bet + seat.stack;
  const othersCanAct = state.seats.some((s, i) => i !== state.toAct && canAct(s));
  const canRaise = !state.noRaise.includes(state.toAct) && seat.stack > toCall && othersCanAct;
  const minRaiseTo = Math.min(state.currentBet + state.minRaise, maxRaiseTo);
  return { toCall, canCheck: toCall === 0, canCall: toCall > 0, canRaise, minRaiseTo, maxRaiseTo };
}

/** Apply one action for the seat whose turn it is. */
export function applyAction(prev: TableState, action: TableAction): TableState {
  const legal = legalActions(prev);
  const state: TableState = JSON.parse(JSON.stringify(prev)) as TableState; // plain data, safe to deep-copy
  const i = state.toAct;
  const seat = state.seats[i]!;
  const street = state.street;
  switch (action.type) {
    case "fold":
      seat.folded = true;
      state.log.push({ seat: i, text: "folds", street });
      break;
    case "check":
      if (!legal.canCheck) throw new TableError(`You can't check: ${legal.toCall} to call`);
      state.log.push({ seat: i, text: "checks", street });
      break;
    case "call": {
      if (!legal.canCall) throw new TableError("Nothing to call; check instead");
      const paid = put(seat, legal.toCall);
      state.log.push({ seat: i, text: seat.allIn ? `calls ${paid} and is all-in` : `calls ${paid}`, street });
      break;
    }
    case "raise": {
      if (!legal.canRaise) throw new TableError("Raising isn't allowed here");
      const to = Math.floor(action.to);
      if (to > legal.maxRaiseTo) throw new TableError(`You only have ${legal.maxRaiseTo} in total`);
      if (to < legal.minRaiseTo) throw new TableError(`The minimum is ${legal.minRaiseTo}`);
      const wasBet = state.currentBet === 0;
      put(seat, to - seat.bet);
      const increment = to - state.currentBet;
      const others = after(state.seats, i, canAct).filter((x) => x !== i);
      if (increment >= state.minRaise) {
        state.minRaise = increment;
        state.noRaise = [];
        state.pending = others;
      } else {
        // short all-in: everyone must respond, but those who already acted may not re-raise
        const add = others.filter((s) => !state.pending.includes(s));
        state.noRaise = [...new Set([...state.noRaise, ...add])];
        state.pending = others;
      }
      state.currentBet = Math.max(state.currentBet, to);
      const verb = wasBet ? "bets" : "raises to";
      state.log.push({ seat: i, text: `${verb} ${wasBet ? seat.bet : to}${seat.allIn ? " (all-in)" : ""}`, street });
      return settleRound(state, true);
    }
  }
  state.pending = state.pending.filter((p) => p !== i);
  return settleRound(state);
}

/** Decide who acts next, or move to the next street / showdown. */
function settleRound(state: TableState, raised = false): TableState {
  if (!raised) state.pending = state.pending.filter((p) => canAct(state.seats[p]!));
  const contenders = state.seats.filter(inHand);
  if (contenders.length === 1) return finish(state);
  if (state.pending.length > 0) {
    state.toAct = state.pending[0]!;
    return state;
  }
  // betting round complete
  if (state.street === "river") return finish(state);
  for (const s of state.seats) s.bet = 0;
  state.currentBet = 0;
  state.minRaise = state.bigBlind;
  state.noRaise = [];
  const next: Street = state.street === "preflop" ? "flop" : state.street === "flop" ? "turn" : "river";
  state.street = next;
  const n = next === "flop" ? 3 : 1;
  state.board.push(...state.deck.splice(0, n));
  const actors = after(state.seats, state.button, canAct);
  state.pending = actors.length >= 2 ? actors : [];
  return settleRound(state);
}

/** Split chips in pots by how much each player put in. Folded players' chips count but they can't win. */
export function buildPots(committed: readonly number[], folded: readonly boolean[]): { amount: number; eligible: number[] }[] {
  const levels = [...new Set(committed.filter((c) => c > 0))].sort((a, b) => a - b);
  const pots: { amount: number; eligible: number[] }[] = [];
  let prev = 0;
  for (const level of levels) {
    let amount = 0;
    committed.forEach((c) => {
      amount += Math.min(c, level) - Math.min(c, prev);
    });
    const eligible = committed.flatMap((c, i) => (c >= level && !folded[i] ? [i] : []));
    const last = pots[pots.length - 1];
    if (eligible.length === 0 && last) last.amount += amount;
    else if (last && last.eligible.join() === eligible.join()) last.amount += amount;
    else pots.push({ amount, eligible });
    prev = level;
  }
  return pots.filter((p) => p.amount > 0 && p.eligible.length > 0);
}

function finish(state: TableState): TableState {
  const seats = state.seats;
  const contenders = seats.flatMap((s, i) => (inHand(s) ? [i] : []));
  const uncontested = contenders.length === 1;
  if (!uncontested) {
    while (state.board.length < 5) state.board.push(state.deck.shift()!);
  }
  const pots = buildPots(seats.map((s) => s.committed), seats.map((s) => !inHand(s)));
  const won = seats.map(() => 0);
  const shown: Record<number, string> = {};
  const values: Record<number, number> = {};
  if (!uncontested) {
    for (const i of contenders) {
      const hv = evaluateBest([...seats[i]!.hole, ...state.board]);
      values[i] = hv.value;
      shown[i] = hv.name;
    }
  }
  const leftOfButton = after(seats, state.button, () => true);
  const results: PotResult[] = pots.map((p) => {
    let winners = p.eligible;
    if (p.eligible.length > 1) {
      const top = Math.max(...p.eligible.map((i) => values[i]!));
      winners = p.eligible.filter((i) => values[i] === top);
    }
    winners = leftOfButton.filter((i) => winners.includes(i));
    const share = Math.floor(p.amount / winners.length);
    let odd = p.amount - share * winners.length;
    for (const w of winners) {
      won[w]! += share + (odd > 0 ? 1 : 0);
      if (odd > 0) odd--;
    }
    return { amount: p.amount, eligible: p.eligible, winners };
  });
  // safety net: any chips not in an eligible pot go to the first contender left of the button
  const leftover = seats.reduce((a, s) => a + s.committed, 0) - won.reduce((a, b) => a + b, 0);
  if (leftover > 0) won[leftOfButton.find((i) => contenders.includes(i))!]! += leftover;
  seats.forEach((s, i) => {
    s.stack += won[i]!;
    s.bet = 0;
  });
  state.result = { pots: results, won, shown, uncontested };
  state.street = uncontested ? state.street : "showdown";
  state.handOver = true;
  state.toAct = -1;
  state.pending = [];
  for (const [i, amt] of won.entries()) {
    if (amt > 0) state.log.push({ seat: i, text: uncontested ? `wins ${amt}` : `wins ${amt} with ${shown[i]?.toLowerCase()}`, street: state.street });
  }
  return state;
}

/** Deal the next hand with the same players, moving the button one seat. */
export function nextHand(state: TableState, rng: Rng): TableState {
  if (!state.handOver) throw new TableError("Finish the current hand first");
  const players = state.seats.map((s) => ({ id: s.id, name: s.name, isBot: s.isBot, stack: s.stack }));
  const button = after(state.seats, state.button, (s) => s.stack > 0)[0] ?? state.button;
  return startHand(players, { button, smallBlind: state.smallBlind, bigBlind: state.bigBlind, rng, handNumber: state.handNumber + 1 });
}

/** Total chips in the pot right now (all streets, including current bets). */
export function potSize(state: TableState): number {
  return state.handOver ? 0 : state.seats.reduce((a, s) => a + s.committed, 0);
}

/** Total chips at the table (stacks + pot). Constant for the life of a table. */
export function totalChips(state: TableState): number {
  return state.seats.reduce((a, s) => a + s.stack, 0) + (state.handOver ? 0 : state.seats.reduce((a, s) => a + s.committed, 0));
}

export function assertCards(cards: readonly Card[]): void {
  if (new Set(cards).size !== cards.length) throw new CardError("The same card appears twice");
}
