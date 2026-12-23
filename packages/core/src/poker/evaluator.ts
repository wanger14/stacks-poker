/**
 * Texas Hold'em hand evaluator. Cards are 2-char strings: rank + suit,
 * e.g. "As" (ace of spades), "Td" (ten of diamonds), "7h", "2c".
 * Finds the best 5-card hand out of 5-7 cards and compares hands.
 */

export const RANKS = "23456789TJQKA";
export const SUITS = "cdhs";

export type Card = string;

export enum HandCategory {
  HighCard = 0,
  OnePair = 1,
  TwoPair = 2,
  ThreeOfAKind = 3,
  Straight = 4,
  Flush = 5,
  FullHouse = 6,
  FourOfAKind = 7,
  StraightFlush = 8,
}

export const CATEGORY_NAMES: Record<HandCategory, string> = {
  [HandCategory.HighCard]: "High card",
  [HandCategory.OnePair]: "One pair",
  [HandCategory.TwoPair]: "Two pair",
  [HandCategory.ThreeOfAKind]: "Three of a kind",
  [HandCategory.Straight]: "Straight",
  [HandCategory.Flush]: "Flush",
  [HandCategory.FullHouse]: "Full house",
  [HandCategory.FourOfAKind]: "Four of a kind",
  [HandCategory.StraightFlush]: "Straight flush",
};

export interface HandValue {
  category: HandCategory;
  name: string; // e.g. "Royal flush", "Full house, kings full of sevens"
  /** Bigger is better. Equal values = split pot. */
  value: number;
  best5: Card[];
}

export class CardError extends Error {
  override name = "CardError";
}

const RANK_NAMES = ["Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Jack", "Queen", "King", "Ace"];
const plural = (r: number) => (r === 4 ? "Sixes" : RANK_NAMES[r] + "s");

export function parseCard(card: Card): { rank: number; suit: number } {
  const c = card.trim();
  if (c.length !== 2) throw new CardError(`Bad card "${card}"`);
  const rank = RANKS.indexOf(c[0]!.toUpperCase());
  const suit = SUITS.indexOf(c[1]!.toLowerCase());
  if (rank < 0 || suit < 0) throw new CardError(`Bad card "${card}"`);
  return { rank, suit };
}

export function normalizeCard(card: Card): Card {
  const { rank, suit } = parseCard(card);
  return RANKS[rank]! + SUITS[suit]!;
}

export function fullDeck(): Card[] {
  return [...RANKS].flatMap((r) => [...SUITS].map((s) => r + s));
}

function assertUnique(cards: readonly Card[]): void {
  const norm = cards.map(normalizeCard);
  if (new Set(norm).size !== norm.length) throw new CardError("The same card appears twice");
}

/** Pack category + up to 5 tiebreak ranks into one comparable number. */
function score(category: HandCategory, tiebreak: number[]): number {
  let v = category;
  for (let i = 0; i < 5; i++) v = v * 13 + (tiebreak[i] ?? 0);
  return v;
}

/** Highest straight rank (top card) from a set of ranks, or -1. Handles the wheel A-2-3-4-5. */
function straightHigh(ranks: Set<number>): number {
  for (let hi = 12; hi >= 4; hi--) {
    let ok = true;
    for (let k = 0; k < 5; k++) if (!ranks.has(hi - k)) ok = false;
    if (ok) return hi;
  }
  if ([12, 0, 1, 2, 3].every((r) => ranks.has(r))) return 3; // five-high
  return -1;
}

export function evaluate5(cards: readonly Card[]): HandValue {
  if (cards.length !== 5) throw new CardError("evaluate5 needs exactly 5 cards");
  assertUnique(cards);
  const parsed = cards.map(parseCard);
  const ranks = parsed.map((c) => c.rank);
  const flush = parsed.every((c) => c.suit === parsed[0]!.suit);
  const sHigh = straightHigh(new Set(ranks));
  const isStraight = new Set(ranks).size === 5 && sHigh >= 0;

  const counts = new Map<number, number>();
  for (const r of ranks) counts.set(r, (counts.get(r) ?? 0) + 1);
  // groups sorted by count desc, then rank desc
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const byGroup = groups.map(([r]) => r);
  const desc = [...ranks].sort((a, b) => b - a);
  const best5 = cards.map(normalizeCard);

  let category: HandCategory;
  let tiebreak: number[];
  let name: string;

  if (isStraight && flush) {
    category = HandCategory.StraightFlush;
    tiebreak = [sHigh];
    name = sHigh === 12 ? "Royal flush" : `Straight flush, ${RANK_NAMES[sHigh]} high`;
  } else if (groups[0]![1] === 4) {
    category = HandCategory.FourOfAKind;
    tiebreak = byGroup;
    name = `Four of a kind, ${plural(byGroup[0]!)}`;
  } else if (groups[0]![1] === 3 && groups[1]![1] === 2) {
    category = HandCategory.FullHouse;
    tiebreak = byGroup;
    name = `Full house, ${plural(byGroup[0]!)} full of ${plural(byGroup[1]!)}`;
  } else if (flush) {
    category = HandCategory.Flush;
    tiebreak = desc;
    name = `Flush, ${RANK_NAMES[desc[0]!]} high`;
  } else if (isStraight) {
    category = HandCategory.Straight;
    tiebreak = [sHigh];
    name = `Straight, ${RANK_NAMES[sHigh]} high`;
  } else if (groups[0]![1] === 3) {
    category = HandCategory.ThreeOfAKind;
    tiebreak = byGroup;
    name = `Three of a kind, ${plural(byGroup[0]!)}`;
  } else if (groups[0]![1] === 2 && groups[1]![1] === 2) {
    category = HandCategory.TwoPair;
    tiebreak = byGroup;
    name = `Two pair, ${plural(byGroup[0]!)} and ${plural(byGroup[1]!)}`;
  } else if (groups[0]![1] === 2) {
    category = HandCategory.OnePair;
    tiebreak = byGroup;
    name = `Pair of ${plural(byGroup[0]!)}`;
  } else {
    category = HandCategory.HighCard;
    tiebreak = desc;
    name = `${RANK_NAMES[desc[0]!]} high`;
  }
  return { category, name, value: score(category, tiebreak), best5 };
}

function* combinations<T>(items: readonly T[], k: number, start = 0, acc: T[] = []): Generator<T[]> {
  if (acc.length === k) {
    yield [...acc];
    return;
  }
  for (let i = start; i <= items.length - (k - acc.length); i++) {
    acc.push(items[i]!);
    yield* combinations(items, k, i + 1, acc);
    acc.pop();
  }
}

/** Best 5-card hand from 5, 6 or 7 cards (best 5 of 7 in Hold'em). */
export function evaluateBest(cards: readonly Card[]): HandValue {
  if (cards.length < 5 || cards.length > 7) throw new CardError("Need 5 to 7 cards");
  assertUnique(cards);
  let best: HandValue | undefined;
  for (const combo of combinations(cards, 5)) {
    const v = evaluate5(combo);
    if (!best || v.value > best.value) best = v;
  }
  return best!;
}

export interface ShowdownResult {
  /** Indexes of the winning hands (more than one = split pot). */
  winners: number[];
  hands: HandValue[];
}

/** "Which hand wins?" - board of 5 cards, each player has 2 hole cards. */
export function showdown(board: readonly Card[], holeCards: readonly (readonly Card[])[]): ShowdownResult {
  if (board.length !== 5) throw new CardError("The board needs 5 cards");
  if (holeCards.length < 2) throw new CardError("Need at least 2 players");
  holeCards.forEach((h) => {
    if (h.length !== 2) throw new CardError("Each player needs exactly 2 hole cards");
  });
  assertUnique([...board, ...holeCards.flat()]);
  const hands = holeCards.map((h) => evaluateBest([...board, ...h]));
  const top = Math.max(...hands.map((h) => h.value));
  return { winners: hands.flatMap((h, i) => (h.value === top ? [i] : [])), hands };
}
