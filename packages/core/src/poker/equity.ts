/**
 * Equity (chance to win) and preflop helpers for the training coach.
 * Pure: randomness comes from an injected rng so tests are repeatable.
 */
import { CardError, evaluateBest, fullDeck, normalizeCard, parseCard, RANKS, type Card } from "./evaluator";

export type Rng = () => number;

/** Small fast seeded PRNG (mulberry32). Same seed, same sequence. */
export function seededRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher-Yates shuffle into a new array. */
export function shuffle<T>(items: readonly T[], rng: Rng): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

export interface EquityResult {
  /** Share of runouts won outright (0..1) */
  win: number;
  /** Share of runouts split (0..1) */
  tie: number;
  /** win + tie shared, i.e. your expected share of the pot (0..1) */
  equity: number;
  iterations: number;
}

/**
 * Monte Carlo equity of `hole` against `opponents` random hands, given the
 * board so far (0, 3, 4 or 5 cards). Opponents' hands are unknown.
 */
export function estimateEquity(opts: {
  hole: readonly Card[];
  board?: readonly Card[];
  opponents: number;
  iterations?: number;
  rng: Rng;
  /** Cards known to be out of the deck (e.g. folded and shown) */
  dead?: readonly Card[];
}): EquityResult {
  const board = (opts.board ?? []).map(normalizeCard);
  const hole = opts.hole.map(normalizeCard);
  if (hole.length !== 2) throw new CardError("Need exactly 2 hole cards");
  if (![0, 3, 4, 5].includes(board.length)) throw new CardError("Board must have 0, 3, 4 or 5 cards");
  if (opts.opponents < 1 || opts.opponents > 9) throw new CardError("Opponents must be 1 to 9");
  const used = new Set([...hole, ...board, ...(opts.dead ?? []).map(normalizeCard)]);
  if (used.size !== hole.length + board.length + (opts.dead?.length ?? 0)) throw new CardError("The same card appears twice");
  const deck = fullDeck().filter((c) => !used.has(c));
  const iterations = opts.iterations ?? 2000;
  const need = 5 - board.length + opts.opponents * 2;
  let win = 0;
  let tie = 0;
  let share = 0;
  for (let it = 0; it < iterations; it++) {
    // partial shuffle: only the cards we need
    const d = deck.slice();
    for (let i = 0; i < need; i++) {
      const j = i + Math.floor(opts.rng() * (d.length - i));
      [d[i], d[j]] = [d[j]!, d[i]!];
    }
    const runout = [...board, ...d.slice(0, 5 - board.length)];
    const mine = evaluateBest([...hole, ...runout]).value;
    let best = mine;
    let tiedWith = 0;
    let lost = false;
    for (let o = 0; o < opts.opponents; o++) {
      const off = 5 - board.length + o * 2;
      const v = evaluateBest([d[off]!, d[off + 1]!, ...runout]).value;
      if (v > mine) {
        lost = true;
        break;
      }
      if (v === mine) tiedWith++;
      if (v > best) best = v;
    }
    if (lost) continue;
    if (tiedWith === 0) {
      win++;
      share += 1;
    } else {
      tie++;
      share += 1 / (tiedWith + 1);
    }
  }
  return { win: win / iterations, tie: tie / iterations, equity: share / iterations, iterations };
}

/** "AKs", "QQ", "72o" style label for two hole cards. */
export function handClass(hole: readonly Card[]): string {
  if (hole.length !== 2) throw new CardError("Need exactly 2 hole cards");
  const [a, b] = hole.map(parseCard) as [{ rank: number; suit: number }, { rank: number; suit: number }];
  const hi = a.rank >= b.rank ? a : b;
  const lo = a.rank >= b.rank ? b : a;
  if (hi.rank === lo.rank) return RANKS[hi.rank]! + RANKS[lo.rank]!;
  return RANKS[hi.rank]! + RANKS[lo.rank]! + (hi.suit === lo.suit ? "s" : "o");
}

/**
 * Chen formula: a well-known, simple way to score starting hands (-1 to 20).
 * Used only for teaching and for the practice bots.
 */
export function chenScore(hole: readonly Card[]): number {
  const [a, b] = hole.map(parseCard) as [{ rank: number; suit: number }, { rank: number; suit: number }];
  const hi = Math.max(a.rank, b.rank);
  const lo = Math.min(a.rank, b.rank);
  const base = (r: number) => (r === 12 ? 10 : r === 11 ? 8 : r === 10 ? 7 : r === 9 ? 6 : (r + 2) / 2);
  let s = base(hi);
  if (hi === lo) return Math.max(5, s * 2);
  if (a.suit === b.suit) s += 2;
  const gap = hi - lo - 1;
  s -= gap === 0 ? 0 : gap === 1 ? 1 : gap === 2 ? 2 : gap === 3 ? 4 : 5;
  if (gap <= 1 && hi < 10) s += 1; // both below queen and connected / one gap
  return Math.ceil(s);
}

export type Position = "early" | "middle" | "late" | "small_blind" | "big_blind";

export const POSITION_LABELS: Record<Position, string> = {
  early: "Early position (first to act)",
  middle: "Middle position",
  late: "Late position (on or near the button)",
  small_blind: "Small blind",
  big_blind: "Big blind",
};

/** Minimum Chen score to raise first in, by position (a simple, tight-ish teaching chart). */
export const OPEN_THRESHOLDS: Record<Position, number> = { early: 9, middle: 8, late: 6, small_blind: 7, big_blind: 7 };

export interface PreflopAdvice {
  action: "raise" | "fold";
  score: number;
  threshold: number;
  reason: string;
}

/** What to do when nobody has raised before you. */
export function preflopOpenAdvice(hole: readonly Card[], position: Position): PreflopAdvice {
  const score = chenScore(hole);
  const threshold = OPEN_THRESHOLDS[position];
  const label = handClass(hole);
  if (score >= threshold) {
    return {
      action: "raise",
      score,
      threshold,
      reason: `${label} scores ${score}. From ${POSITION_LABELS[position].toLowerCase()} you can open-raise hands scoring ${threshold}+.`,
    };
  }
  return {
    action: "fold",
    score,
    threshold,
    reason:
      position === "early" || position === "middle"
        ? `${label} scores ${score}, below the ${threshold} you want from here. Many players still have to act after you, so stay tight.`
        : `${label} scores ${score}, below ${threshold}. Folding weak hands is the cheapest decision in poker.`,
  };
}

/** Pot odds: the share of the final pot you must put in to call. */
export function potOdds(potBeforeCall: number, toCall: number): number {
  if (toCall <= 0) return 0;
  return toCall / (potBeforeCall + toCall);
}

/** Exact chance to hit one of `outs` with `cardsToCome` (1 or 2) cards from `unseen` cards. */
export function hitChance(outs: number, unseen: number, cardsToCome: 1 | 2): number {
  if (cardsToCome === 1) return outs / unseen;
  const miss = ((unseen - outs) * (unseen - outs - 1)) / (unseen * (unseen - 1));
  return 1 - miss;
}
