/**
 * Training coach and practice bots. Everything here is for learning with play chips.
 * Advice is plain-language and explains the numbers behind it.
 */
import { CATEGORY_NAMES, evaluateBest, fullDeck, HandCategory, normalizeCard, type Card } from "./evaluator";
import { chenScore, estimateEquity, handClass, hitChance, potOdds, preflopOpenAdvice, shuffle, type Position, type Rng } from "./equity";
import { buildPots, legalActions, potSize, type TableAction, type TableState } from "./table";

export type Recommendation = "fold" | "check" | "call" | "raise";

export interface CoachAdvice {
  recommendation: Recommendation;
  /** suggested raise/bet total, when recommending a raise */
  raiseTo?: number;
  equity: number;
  potOdds: number;
  toCall: number;
  pot: number;
  opponents: number;
  madeHand?: string;
  handClass: string;
  position: Position;
  reasons: string[];
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

/** Position of a seat relative to the button for the current hand. */
export function seatPosition(state: TableState, seat: number): Position {
  const n = state.seats.length;
  const live: number[] = [];
  for (let k = 1; k <= n; k++) {
    const i = (state.button + k) % n;
    if (!state.seats[i]!.out) live.push(i);
  }
  // live: left of button ... button last
  const idx = live.indexOf(seat);
  const count = live.length;
  if (count === 2) return seat === state.button ? "small_blind" : "big_blind";
  if (idx === count - 1) return "late"; // button
  if (idx === 0) return "small_blind";
  if (idx === 1) return "big_blind";
  if (idx === count - 2) return "late"; // cutoff
  const rest = count - 4; // seats between BB and cutoff
  const pos = idx - 2;
  return pos < Math.ceil(rest / 2) ? "early" : "middle";
}

function clampRaise(state: TableState, want: number): number {
  const legal = legalActions(state);
  return Math.max(legal.minRaiseTo, Math.min(legal.maxRaiseTo, Math.round(want)));
}

/** Coach advice for the seat whose turn it is. */
export function coachAdvice(state: TableState, rng: Rng, iterations = 1500): CoachAdvice {
  const seatIdx = state.toAct;
  const seat = state.seats[seatIdx]!;
  const legal = legalActions(state);
  const pot = potSize(state);
  const opponents = state.seats.filter((s, i) => i !== seatIdx && !s.out && !s.folded).length;
  const eq = estimateEquity({ hole: seat.hole, board: state.board, opponents: Math.max(1, opponents), iterations, rng }).equity;
  const po = potOdds(pot, legal.toCall);
  const position = seatPosition(state, seatIdx);
  const hc = handClass(seat.hole);
  const madeHand = state.board.length >= 3 ? evaluateBest([...seat.hole, ...state.board]).name : undefined;
  const reasons: string[] = [];
  let recommendation: Recommendation;
  let raiseTo: number | undefined;

  const unopened = state.street === "preflop" && state.currentBet <= state.bigBlind;
  if (unopened) {
    const pre = preflopOpenAdvice(seat.hole, position);
    reasons.push(pre.reason);
    if (pre.action === "raise" && legal.canRaise) {
      recommendation = "raise";
      raiseTo = clampRaise(state, state.bigBlind * 3);
      reasons.push(`A standard open is about 3 big blinds (${raiseTo}).`);
    } else if (legal.canCheck) {
      recommendation = "check";
      reasons.push("It's free to see the flop, so check rather than fold.");
    } else {
      recommendation = pre.action === "raise" ? "call" : "fold";
    }
  } else {
    reasons.push(`Against ${opponents} opponent${opponents === 1 ? "" : "s"}, ${hc}${madeHand ? ` (${madeHand.toLowerCase()})` : ""} wins about ${pct(eq)} of the time if everyone goes to showdown.`);
    if (legal.toCall === 0) {
      if (eq >= 0.6 && legal.canRaise) {
        recommendation = "raise";
        raiseTo = clampRaise(state, Math.max(state.bigBlind, pot * 0.66));
        reasons.push(`You're ahead often enough to bet for value. About two-thirds of the pot (${raiseTo}) makes weaker hands pay.`);
      } else {
        recommendation = "check";
        reasons.push(eq >= 0.4 ? "Your hand has some value, but betting mostly gets called by better hands. Check." : "Your hand is weak here. Checking keeps the pot small and costs nothing.");
      }
    } else {
      reasons.push(`To call ${legal.toCall} into a pot of ${pot}, you need to win at least ${pct(po)} of the time (pot odds).`);
      if (eq < po) {
        recommendation = "fold";
        reasons.push(`${pct(eq)} is less than the ${pct(po)} you need, so calling loses chips over time.`);
      } else if (eq >= Math.max(0.6, po + 0.2) && legal.canRaise) {
        recommendation = "raise";
        raiseTo = clampRaise(state, state.currentBet * 2.5 + (pot - state.currentBet) * 0.5);
        reasons.push(`You're a big favourite. Raising (to about ${raiseTo}) builds the pot while you're ahead.`);
      } else {
        recommendation = "call";
        reasons.push(`${pct(eq)} is more than the ${pct(po)} you need, so calling makes money in the long run.`);
      }
    }
  }
  return { recommendation, raiseTo, equity: eq, potOdds: po, toCall: legal.toCall, pot, opponents, madeHand, handClass: hc, position, reasons };
}

export interface DecisionGrade {
  verdict: "good" | "ok" | "mistake";
  message: string;
}

/** Compare what the player did with the coach's advice. */
export function gradeDecision(advice: CoachAdvice, action: TableAction): DecisionGrade {
  const did: Recommendation = action.type;
  const rec = advice.recommendation;
  if (did === rec) return { verdict: "good", message: "Good decision. That's what the coach would do." };
  if (did === "fold" && advice.toCall === 0) return { verdict: "mistake", message: "You folded when you could check for free. Never fold when checking is allowed." };
  if (did === "fold") {
    const edge = advice.equity - advice.potOdds;
    return edge > 0.1
      ? { verdict: "mistake", message: `You folded with ${pct(advice.equity)} equity when you only needed ${pct(advice.potOdds)}. That hand was worth continuing.` }
      : { verdict: "ok", message: "A close spot. Folding is fine here, though the numbers slightly favoured continuing." };
  }
  if (rec === "fold" && (did === "call" || did === "raise")) {
    return { verdict: "mistake", message: `You put chips in with ${pct(advice.equity)} equity but needed ${pct(advice.potOdds)}. Over many hands this loses chips.` };
  }
  if (rec === "raise" && (did === "call" || did === "check")) return { verdict: "ok", message: "Fine, but a raise would have won more when you're this far ahead." };
  if ((rec === "call" || rec === "check") && did === "raise") return { verdict: "ok", message: "A bit aggressive. Raising with a medium hand often only gets called by better hands." };
  return { verdict: "ok", message: "Reasonable." };
}

export type BotStyle = "tight" | "loose" | "calling";

/** Simple practice-bot strategy based on starting-hand score, equity and pot odds. */
export function botAction(state: TableState, rng: Rng, style: BotStyle = "tight"): TableAction {
  const seat = state.seats[state.toAct]!;
  const legal = legalActions(state);
  const pot = potSize(state);
  const loosen = style === "loose" ? 2 : style === "calling" ? 3 : 0;
  if (state.street === "preflop") {
    const score = chenScore(seat.hole);
    const bigBet = legal.toCall > state.bigBlind * 4;
    if (score >= 10 - loosen / 2 && legal.canRaise && rng() < 0.85) return { type: "raise", to: clampRaise(state, Math.max(state.bigBlind * 3, state.currentBet * 3)) };
    if (legal.canCheck) return { type: "check" };
    if (score >= (bigBet ? 9 : 6) - loosen) return { type: "call" };
    return { type: "fold" };
  }
  const opponents = Math.max(1, state.seats.filter((s, i) => i !== state.toAct && !s.out && !s.folded).length);
  const eq = estimateEquity({ hole: seat.hole, board: state.board, opponents, iterations: 250, rng }).equity;
  const po = potOdds(pot, legal.toCall);
  if (eq > 0.7 - loosen * 0.03 && legal.canRaise && rng() < 0.8) {
    return { type: "raise", to: clampRaise(state, legal.toCall === 0 ? pot * 0.66 : state.currentBet * 2.5) };
  }
  if (legal.canCheck) {
    if (style !== "calling" && legal.canRaise && rng() < 0.08) return { type: "raise", to: clampRaise(state, pot * 0.5) }; // occasional bluff
    return { type: "check" };
  }
  if (eq + loosen * 0.04 >= po) return { type: "call" };
  return { type: "fold" };
}

// ------------------------------------------------------------------ scenario drills

export interface Drill {
  kind: "best_hand" | "who_wins" | "pot_odds" | "preflop" | "side_pot" | "outs";
  title: string;
  prompt: string;
  hole?: Card[];
  board?: Card[];
  hands?: Card[][];
  facts?: { label: string; value: string }[];
  options: string[];
  answer: number;
  explanation: string[];
}

const pick = <T>(xs: readonly T[], rng: Rng): T => xs[Math.floor(rng() * xs.length)]!;

export function drillBestHand(rng: Rng): Drill {
  const d = shuffle(fullDeck(), rng);
  const hole = d.slice(0, 2);
  const board = d.slice(2, 7);
  const best = evaluateBest([...hole, ...board]);
  const cats = [best.category, ...shuffle([0, 1, 2, 3, 4, 5, 6, 7].filter((c) => c !== best.category), rng).slice(0, 3)].sort((a, b) => b - a);
  return {
    kind: "best_hand",
    title: "What's your best hand?",
    prompt: "Use any five of your two cards and the five on the board.",
    hole, board,
    options: cats.map((c) => CATEGORY_NAMES[c as HandCategory]),
    answer: cats.indexOf(best.category),
    explanation: [`Your best five cards: ${best.best5.join(" ")}.`, `That's ${best.name.toLowerCase()}.`],
  };
}

export function drillWhoWins(rng: Rng, players = 3): Drill {
  const d = shuffle(fullDeck(), rng);
  const board = d.slice(0, 5);
  const hands = Array.from({ length: players }, (_, i) => d.slice(5 + i * 2, 7 + i * 2));
  const values = hands.map((h) => evaluateBest([...h, ...board]));
  const top = Math.max(...values.map((v) => v.value));
  const winners = values.flatMap((v, i) => (v.value === top ? [i] : []));
  const options = [...hands.map((_, i) => `Player ${i + 1}`), "Split pot"];
  return {
    kind: "who_wins",
    title: "Which hand wins?",
    prompt: "Each player makes their best five cards from their two cards plus the board.",
    board, hands, options,
    answer: winners.length > 1 ? players : winners[0]!,
    explanation: values.map((v, i) => `Player ${i + 1}: ${v.name}${winners.includes(i) ? " ← wins" : ""}`),
  };
}

/** Count cards that would make a straight or better for the player (used for draw drills). */
export function countOuts(hole: readonly Card[], board: readonly Card[]): number {
  const used = new Set([...hole, ...board].map(normalizeCard));
  const now = evaluateBest([...hole, ...board]).category;
  if (now >= HandCategory.Straight) return 0;
  return fullDeck().filter((c) => !used.has(c) && evaluateBest([...hole, ...board, c]).category >= HandCategory.Straight).length;
}

const DRAW_NAMES: Record<number, string> = { 4: "a gutshot straight draw", 8: "an open-ended straight draw", 9: "a flush draw", 12: "a flush draw plus a gutshot", 15: "a flush draw plus an open-ended straight draw" };

export function drillOuts(rng: Rng): Drill {
  for (let attempt = 0; attempt < 5000; attempt++) {
    const d = shuffle(fullDeck(), rng);
    const hole = d.slice(0, 2);
    const board = d.slice(2, 5);
    if (evaluateBest([...hole, ...board]).category > HandCategory.OnePair) continue;
    const outs = countOuts(hole, board);
    if (!DRAW_NAMES[outs]) continue;
    const opts = shuffle([...new Set([outs, 4, 8, 9, 12, 15].filter((x) => x !== outs))], rng).slice(0, 3).concat(outs).sort((a, b) => a - b);
    return {
      kind: "outs",
      title: "Count your outs",
      prompt: "How many cards left in the deck would give you a straight or better?",
      hole, board, options: opts.map(String), answer: opts.indexOf(outs),
      explanation: [`You have ${DRAW_NAMES[outs]}: ${outs} outs.`, `Rule of 4 and 2: with two cards to come, ${outs} × 4 ≈ ${outs * 4}% (exact ${pct(hitChance(outs, 47, 2))}). With one card to come, ${outs} × 2 ≈ ${outs * 2}%.`],
    };
  }
  /* c8 ignore next */
  return drillBestHand(rng);
}

export function drillPotOdds(rng: Rng): Drill {
  const base = drillOuts(rng);
  if (base.kind !== "outs") return base;
  const outs = Number(base.options[base.answer]);
  const pot = pick([40, 60, 80, 100, 120, 150, 200], rng);
  const bet = pick([20, 30, 40, 50, 60, 80, 100, 150], rng);
  const need = potOdds(pot + bet, bet);
  const chance = hitChance(outs, 47, 1);
  const call = chance >= need;
  return {
    kind: "pot_odds",
    title: "Call or fold?",
    prompt: `On the flop your opponent bets ${bet} into a pot of ${pot}. Assume you only win if you hit your draw on the turn. Do you call?`,
    hole: base.hole, board: base.board,
    facts: [{ label: "Pot before the bet", value: String(pot) }, { label: "Bet to call", value: String(bet) }],
    options: ["Call", "Fold"],
    answer: call ? 0 : 1,
    explanation: [
      `You have ${outs} outs, so you hit on the turn about ${pct(chance)} of the time (${outs} of 47 unseen cards).`,
      `Pot odds: call ${bet} to win a pot of ${pot + bet + bet}. You need to win ${bet} / ${pot + bet + bet} = ${pct(need)}.`,
      call ? `${pct(chance)} is at least ${pct(need)}, so calling pays off over time.` : `${pct(chance)} is below ${pct(need)}, so folding saves chips over time.`,
    ],
  };
}

export function drillPreflop(rng: Rng): Drill {
  const d = shuffle(fullDeck(), rng);
  const hole = d.slice(0, 2);
  const position = pick<Position>(["early", "middle", "late", "small_blind"], rng);
  const adv = preflopOpenAdvice(hole, position);
  const label = { early: "early position", middle: "middle position", late: "on the button", small_blind: "in the small blind", big_blind: "in the big blind" }[position];
  return {
    kind: "preflop",
    title: "Raise or fold?",
    prompt: `Everyone before you folded. You're ${label} with ${handClass(hole)}.`,
    hole, options: ["Raise", "Fold"], answer: adv.action === "raise" ? 0 : 1,
    explanation: [adv.reason, "This uses the Chen formula, a simple starting-hand score. It's a guide for beginners, not a strict rule."],
  };
}

export function drillSidePot(rng: Rng): Drill {
  const names = ["Ana", "Ben", "Chloe"];
  let stacks: number[];
  do stacks = names.map(() => pick([20, 40, 50, 60, 80, 100, 120, 150], rng));
  while (new Set(stacks).size < 3);
  const pots = buildPots(stacks, [false, false, false]);
  const shortest = stacks.indexOf(Math.min(...stacks));
  const main = pots[0]!.amount;
  const wrong = new Set<number>([main]);
  while (wrong.size < 4) wrong.add(Math.max(10, main + pick([-40, -30, -20, -10, 10, 20, 30, 40, 60], rng)));
  const options = [...wrong].sort((a, b) => a - b);
  return {
    kind: "side_pot",
    title: "Side pots",
    prompt: `Everyone is all-in before the flop. ${names.map((n, i) => `${n} has ${stacks[i]}`).join(", ")}. How big is the main pot ${names[shortest]} can win?`,
    options: options.map(String),
    answer: options.indexOf(main),
    explanation: [
      `A player can only win from each opponent what they put in themselves. ${names[shortest]} put in ${stacks[shortest]}, so the main pot is ${stacks[shortest]} × 3 = ${main}.`,
      ...pots.slice(1).map((p, i) => `Side pot ${i + 1}: ${p.amount}, only ${p.eligible.map((e) => names[e]).join(" and ")} can win it.`),
    ],
  };
}

export const DRILL_KINDS = ["best_hand", "who_wins", "outs", "pot_odds", "preflop", "side_pot"] as const;

export function makeDrill(kind: (typeof DRILL_KINDS)[number], rng: Rng): Drill {
  switch (kind) {
    case "best_hand": return drillBestHand(rng);
    case "who_wins": return drillWhoWins(rng);
    case "outs": return drillOuts(rng);
    case "pot_odds": return drillPotOdds(rng);
    case "preflop": return drillPreflop(rng);
    case "side_pot": return drillSidePot(rng);
  }
}
