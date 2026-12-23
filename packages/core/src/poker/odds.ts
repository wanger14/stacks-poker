/**
 * Hand odds: your chance of winning with your two cards (and the flop, if dealt).
 *
 * - Heads-up with a flop or turn: EXACT. Every remaining turn/river is dealt against every hand the opponent
 *   could hold (on the flop: 1,081 run-outs x 990 opponent hands = 1,070,190 showdowns). No sampling error.
 * - Before the flop, or against 2+ opponents: Monte Carlo simulation with a 95% confidence interval.
 * - Plus the exact chance of finishing with each hand type, and your outs with the hypergeometric
 *   chance of hitting them.
 *
 * Uses a fast integer evaluator: cards are 0..51 (rank * 4 + suit), scores compare as plain numbers.
 */
import { CATEGORY_NAMES, CardError, HandCategory, normalizeCard, RANKS, SUITS, type Card } from "./evaluator";
import { type Rng } from "./equity";

export const cardToInt = (c: Card): number => {
  const n = normalizeCard(c);
  return RANKS.indexOf(n[0]!) * 4 + SUITS.indexOf(n[1]!);
};
export const intToCard = (i: number): Card => RANKS[i >> 2]! + SUITS[i & 3]!;

const rc = new Int8Array(13);
const sc = new Int8Array(4);
const sm = new Int32Array(4);

function straightHigh(mask: number): number {
  for (let h = 12; h >= 4; h--) if (((mask >> (h - 4)) & 31) === 31) return h;
  return (mask & 0x100f) === 0x100f ? 3 : -1;
}
/** Pack the highest `count` ranks of `mask` into nibbles, starting at bit `shift`. */
function topRanks(mask: number, count: number, shift: number): number {
  let out = 0;
  for (let r = 12; r >= 0 && count > 0; r--) {
    if (mask & (1 << r)) { out |= r << shift; shift -= 4; count--; }
  }
  return out;
}

/** Score the best 5-card hand among `n` cards (5-7). Bigger is better; equal means a split. Category = score >> 20. */
export function scoreHand(cards: ArrayLike<number>, n = cards.length): number {
  rc.fill(0); sc.fill(0); sm.fill(0);
  let mask = 0;
  for (let i = 0; i < n; i++) {
    const c = cards[i]!;
    const r = c >> 2, s = c & 3;
    rc[r]!++; sc[s]!++; sm[s]! |= 1 << r; mask |= 1 << r;
  }
  for (let s = 0; s < 4; s++) {
    if (sc[s]! >= 5) {
      const st = straightHigh(sm[s]!);
      if (st >= 0) return (8 << 20) | (st << 16);
      return (5 << 20) | topRanks(sm[s]!, 5, 16);
    }
  }
  let quad = -1, trips = -1, trips2 = -1, p1 = -1, p2 = -1;
  for (let r = 12; r >= 0; r--) {
    const k = rc[r]!;
    if (k === 4) quad = r;
    else if (k === 3) { if (trips < 0) trips = r; else if (trips2 < 0) trips2 = r; }
    else if (k === 2) { if (p1 < 0) p1 = r; else if (p2 < 0) p2 = r; }
  }
  if (quad >= 0) return (7 << 20) | (quad << 16) | topRanks(mask & ~(1 << quad), 1, 12);
  if (trips >= 0 && (trips2 >= 0 || p1 >= 0)) return (6 << 20) | (trips << 16) | (Math.max(trips2, p1) << 12);
  const st = straightHigh(mask);
  if (st >= 0) return (4 << 20) | (st << 16);
  if (trips >= 0) return (3 << 20) | (trips << 16) | topRanks(mask & ~(1 << trips), 2, 12);
  if (p1 >= 0 && p2 >= 0) return (2 << 20) | (p1 << 16) | (p2 << 12) | topRanks(mask & ~(1 << p1) & ~(1 << p2), 1, 8);
  if (p1 >= 0) return (1 << 20) | (p1 << 16) | topRanks(mask & ~(1 << p1), 3, 12);
  return topRanks(mask, 5, 16);
}

/** Hand type from 2-7 cards (with fewer than 5 cards only pairs/trips/quads can show). */
export function categoryOf(cards: ArrayLike<number>, n = cards.length): HandCategory {
  if (n >= 5) return (scoreHand(cards, n) >> 20) as HandCategory;
  const counts = new Int8Array(13);
  for (let i = 0; i < n; i++) counts[cards[i]! >> 2]!++;
  let pairs = 0, trips = 0, quads = 0;
  for (const k of counts) { if (k === 4) quads++; else if (k === 3) trips++; else if (k === 2) pairs++; }
  if (quads) return HandCategory.FourOfAKind;
  if (trips && pairs) return HandCategory.FullHouse;
  if (trips) return HandCategory.ThreeOfAKind;
  if (pairs >= 2) return HandCategory.TwoPair;
  if (pairs) return HandCategory.OnePair;
  return HandCategory.HighCard;
}

export interface OddsInput {
  hole: readonly Card[];
  /** 0, 3, 4 or 5 shared cards. */
  board?: readonly Card[];
  /** 1-8 opponents with unknown cards. */
  opponents?: number;
  /** Simulation size when an exact count isn't possible. */
  trials?: number;
  rng: Rng;
}

export interface OddsResult {
  method: "exact" | "simulation";
  win: number;
  tie: number;
  lose: number;
  /** Your share of the pot on average: win + your part of split pots. */
  equity: number;
  /** Showdowns counted (exact) or simulated. */
  samples: number;
  /** Simulation only: the true equity is within +/- this 95% of the time. */
  margin?: number;
  current?: { category: HandCategory; name: string };
  /** Chance of ending with each hand type by the river (exact). Only when 3 or 4 board cards are out. */
  finalHand?: { category: HandCategory; name: string; probability: number }[];
  outs?: { cards: Card[]; nextCard: number; byRiver?: number };
  explanation: string[];
}

export class OddsError extends Error {
  override name = "OddsError";
}

const choose2 = (n: number) => (n * (n - 1)) / 2;
const fmtInt = (n: number) => n.toLocaleString("en-CA");

function validate(input: OddsInput): { hole: number[]; board: number[]; opponents: number; unseen: number[] } {
  if (input.hole.length !== 2) throw new OddsError("Pick your two cards.");
  const board = input.board ?? [];
  if (![0, 3, 4, 5].includes(board.length)) throw new OddsError("The board has 0, 3, 4 or 5 cards.");
  const opponents = input.opponents ?? 1;
  if (!Number.isInteger(opponents) || opponents < 1 || opponents > 8) throw new OddsError("Choose 1 to 8 opponents.");
  let hole: number[], b: number[];
  try {
    hole = input.hole.map(cardToInt);
    b = board.map(cardToInt);
  } catch (e) {
    throw new OddsError((e as CardError).message);
  }
  const used = new Set([...hole, ...b]);
  if (used.size !== hole.length + b.length) throw new OddsError("The same card can't appear twice.");
  const unseen: number[] = [];
  for (let i = 0; i < 52; i++) if (!used.has(i)) unseen.push(i);
  return { hole, board: b, opponents, unseen };
}

export function calculateOdds(input: OddsInput): OddsResult {
  const { hole, board, opponents, unseen } = validate(input);
  const explanation: string[] = [];
  const out: Partial<OddsResult> = {};

  // ----- current hand, final-hand distribution and outs (exact, independent of opponents)
  if (board.length >= 3) {
    const cards = [...hole, ...board];
    const cat = categoryOf(cards);
    out.current = { category: cat, name: CATEGORY_NAMES[cat] };
  }
  if (board.length === 3 || board.length === 4) {
    const counts = new Float64Array(9);
    const buf = new Int32Array(7);
    buf[0] = hole[0]!; buf[1] = hole[1]!;
    board.forEach((c, i) => (buf[2 + i] = c));
    let runouts = 0;
    if (board.length === 3) {
      for (let i = 0; i < unseen.length; i++) for (let j = i + 1; j < unseen.length; j++) {
        buf[5] = unseen[i]!; buf[6] = unseen[j]!;
        counts[scoreHand(buf, 7) >> 20]!++; runouts++;
      }
    } else {
      for (const x of unseen) { buf[6] = x; counts[scoreHand(buf, 7) >> 20]!++; runouts++; }
    }
    out.finalHand = [...counts].map((k, c) => ({ category: c as HandCategory, name: CATEGORY_NAMES[c as HandCategory], probability: k / runouts }))
      .filter((x) => x.probability > 0).reverse();

    // Outs: next cards that lift you to a better hand type than the board alone shows.
    const heroNow = out.current!.category;
    const outs: number[] = [];
    for (const x of unseen) {
      const mine = categoryOf([...hole, ...board, x]);
      const boardOnly = categoryOf([...board, x]);
      if (mine > heroNow && mine > boardOnly) outs.push(x);
    }
    const u = unseen.length;
    out.outs = {
      cards: outs.map(intToCard),
      nextCard: outs.length / u,
      byRiver: board.length === 3 ? 1 - choose2(u - outs.length) / choose2(u) : undefined,
    };
  }

  // ----- win / tie / lose
  if (opponents === 1 && board.length >= 3) {
    let win = 0, tie = 0, lose = 0;
    const hero = new Int32Array(7), vil = new Int32Array(7);
    hero[0] = hole[0]!; hero[1] = hole[1]!;
    const toCome = 5 - board.length;
    const runouts: number[][] = [];
    if (toCome === 0) runouts.push([]);
    else if (toCome === 1) for (const x of unseen) runouts.push([x]);
    else for (let i = 0; i < unseen.length; i++) for (let j = i + 1; j < unseen.length; j++) runouts.push([unseen[i]!, unseen[j]!]);
    for (const ro of runouts) {
      const b5 = [...board, ...ro];
      for (let k = 0; k < 5; k++) { hero[2 + k] = b5[k]!; vil[2 + k] = b5[k]!; }
      const hs = scoreHand(hero, 7);
      const rest = unseen.filter((x) => !ro.includes(x));
      for (let i = 0; i < rest.length; i++) {
        vil[0] = rest[i]!;
        for (let j = i + 1; j < rest.length; j++) {
          vil[1] = rest[j]!;
          const vs = scoreHand(vil, 7);
          if (hs > vs) win++; else if (hs === vs) tie++; else lose++;
        }
      }
    }
    const n = win + tie + lose;
    explanation.push(
      toCome === 2
        ? `Exact: every possible turn and river (${fmtInt(runouts.length)}) against every hand your opponent could hold (${fmtInt(choose2(unseen.length - 2))}): ${fmtInt(n)} showdowns.`
        : toCome === 1
          ? `Exact: every possible river (${fmtInt(runouts.length)}) against every hand your opponent could hold (${fmtInt(choose2(unseen.length - 1))}): ${fmtInt(n)} showdowns.`
          : `Exact: all ${fmtInt(n)} hands your opponent could hold.`,
      "No guessing or sampling: these are the true odds against one random hand.",
    );
    return { method: "exact", win: win / n, tie: tie / n, lose: lose / n, equity: (win + tie / 2) / n, samples: n, ...out, explanation };
  }

  const trials = Math.max(1000, Math.min(200_000, input.trials ?? (opponents === 1 ? 40_000 : 25_000)));
  const rng = input.rng;
  const deck = unseen.slice();
  const need = 5 - board.length + opponents * 2;
  const hero = new Int32Array(7), vil = new Int32Array(7);
  hero[0] = hole[0]!; hero[1] = hole[1]!;
  let win = 0, tie = 0, lose = 0, eqSum = 0, eqSq = 0;
  for (let t = 0; t < trials; t++) {
    // partial Fisher-Yates: draw `need` cards
    for (let i = 0; i < need; i++) {
      const j = i + Math.floor(rng() * (deck.length - i));
      const tmp = deck[i]!; deck[i] = deck[j]!; deck[j] = tmp;
    }
    let d = 0;
    for (let k = 0; k < 5; k++) {
      const c = k < board.length ? board[k]! : deck[d++]!;
      hero[2 + k] = c; vil[2 + k] = c;
    }
    const hs = scoreHand(hero, 7);
    let bestOpp = -1, tiedWith = 0;
    for (let o = 0; o < opponents; o++) {
      vil[0] = deck[d++]!; vil[1] = deck[d++]!;
      const vs = scoreHand(vil, 7);
      if (vs > bestOpp) { bestOpp = vs; tiedWith = vs === hs ? 1 : 0; } else if (vs === bestOpp && vs === hs) tiedWith++;
    }
    let share = 0;
    if (hs > bestOpp) { win++; share = 1; } else if (hs === bestOpp) { tie++; share = 1 / (tiedWith + 1); } else lose++;
    eqSum += share; eqSq += share * share;
  }
  const mean = eqSum / trials;
  const sd = Math.sqrt(Math.max(0, eqSq / trials - mean * mean));
  const margin = (1.96 * sd) / Math.sqrt(trials);
  explanation.push(
    `Simulated ${fmtInt(trials)} random deals${board.length ? "" : " of all five shared cards"} against ${opponents === 1 ? "one opponent" : `${opponents} opponents`}.`,
    `95% confidence: the true chance is within ±${(margin * 100).toFixed(1)} points of this number.`,
    board.length < 3 && opponents === 1 ? "Add the flop to get exact odds." : "",
  );
  return { method: "simulation", win: win / trials, tie: tie / trials, lose: lose / trials, equity: mean, samples: trials, margin, ...out, explanation: explanation.filter(Boolean) };
}
