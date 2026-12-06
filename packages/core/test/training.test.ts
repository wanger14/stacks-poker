import { describe, expect, it } from "vitest";
import {
  applyAction, botAction, buildPots, chenScore, coachAdvice, countOuts, DRILL_KINDS, estimateEquity, gradeDecision, handClass,
  hitChance, legalActions, makeDrill, nextHand, potOdds, preflopOpenAdvice, seatPosition, seededRng, startHand, totalChips,
  type NewSeat, type TableState,
} from "../src";

const players = (stacks: number[]): NewSeat[] => stacks.map((s, i) => ({ id: "p" + i, name: "P" + i, isBot: i > 0, stack: s }));

describe("equity", () => {
  it("aces win about 85% heads-up", () => {
    const r = estimateEquity({ hole: ["As", "Ah"], opponents: 1, iterations: 6000, rng: seededRng(1) });
    expect(r.equity).toBeGreaterThan(0.82);
    expect(r.equity).toBeLessThan(0.88);
  });
  it("is repeatable with the same seed", () => {
    const a = estimateEquity({ hole: ["7c", "2d"], opponents: 2, iterations: 500, rng: seededRng(9) });
    const b = estimateEquity({ hole: ["7c", "2d"], opponents: 2, iterations: 500, rng: seededRng(9) });
    expect(a).toEqual(b);
  });
  it("a made nut flush on the river is ~always ahead", () => {
    const r = estimateEquity({ hole: ["Ah", "Kh"], board: ["2h", "7h", "9h", "Jc", "3s"], opponents: 1, iterations: 800, rng: seededRng(3) });
    expect(r.equity).toBeGreaterThan(0.97);
  });
  it("rejects bad input", () => {
    expect(() => estimateEquity({ hole: ["As"], opponents: 1, rng: seededRng(1) })).toThrow();
    expect(() => estimateEquity({ hole: ["As", "As"], opponents: 1, rng: seededRng(1) })).toThrow();
    expect(() => estimateEquity({ hole: ["As", "Ks"], board: ["2c"], opponents: 1, rng: seededRng(1) })).toThrow();
    expect(() => estimateEquity({ hole: ["As", "Ks"], opponents: 0, rng: seededRng(1) })).toThrow();
  });
});

describe("starting hands", () => {
  it("labels hands", () => {
    expect(handClass(["Kd", "As"])).toBe("AKo");
    expect(handClass(["Th", "Jh"])).toBe("JTs");
    expect(handClass(["7c", "7d"])).toBe("77");
  });
  it("scores with the Chen formula", () => {
    expect(chenScore(["As", "Ah"])).toBe(20);
    expect(chenScore(["As", "Ks"])).toBe(12);
    expect(chenScore(["Js", "Ts"])).toBe(9);
    expect(chenScore(["Qs", "Qh"])).toBe(14);
    expect(chenScore(["2s", "2h"])).toBe(5);
    expect(chenScore(["7s", "2h"])).toBe(-1);
  });
  it("opens strong hands and folds weak ones", () => {
    expect(preflopOpenAdvice(["As", "Ks"], "early").action).toBe("raise");
    expect(preflopOpenAdvice(["9s", "4h"], "early").action).toBe("fold");
    expect(preflopOpenAdvice(["Ts", "9s"], "late").action).toBe("raise");
    expect(preflopOpenAdvice(["Ts", "9s"], "early").reason).toMatch(/stay tight/);
  });
  it("pot odds and hit chances", () => {
    expect(potOdds(100, 50)).toBeCloseTo(1 / 3);
    expect(potOdds(100, 0)).toBe(0);
    expect(hitChance(9, 47, 1)).toBeCloseTo(9 / 47);
    expect(hitChance(9, 47, 2)).toBeCloseTo(0.3497, 3);
  });
});

describe("side pots", () => {
  it("splits by contribution", () => {
    expect(buildPots([100, 300, 300], [false, false, false])).toEqual([
      { amount: 300, eligible: [0, 1, 2] },
      { amount: 400, eligible: [1, 2] },
    ]);
  });
  it("folded chips stay in but the folder can't win", () => {
    expect(buildPots([50, 200, 200], [true, false, false])).toEqual([{ amount: 450, eligible: [1, 2] }]);
  });
  it("returns an uncalled excess to its owner", () => {
    expect(buildPots([500, 200], [false, false])).toEqual([
      { amount: 400, eligible: [0, 1] },
      { amount: 300, eligible: [0] },
    ]);
  });
});

describe("table engine", () => {
  it("posts blinds and starts with the player left of the big blind", () => {
    const s = startHand(players([1000, 1000, 1000, 1000]), { button: 0, smallBlind: 5, bigBlind: 10, rng: seededRng(1) });
    expect(s.seats[1]!.bet).toBe(5);
    expect(s.seats[2]!.bet).toBe(10);
    expect(s.toAct).toBe(3);
    expect(s.seats.every((x) => x.hole.length === 2)).toBe(true);
    expect(seatPosition(s, 0)).toBe("late");
    expect(seatPosition(s, 1)).toBe("small_blind");
  });
  it("heads-up: button posts small blind and acts first preflop, last after", () => {
    let s = startHand(players([1000, 1000]), { button: 0, smallBlind: 5, bigBlind: 10, rng: seededRng(2) });
    expect(s.seats[0]!.bet).toBe(5);
    expect(s.toAct).toBe(0);
    expect(seatPosition(s, 0)).toBe("small_blind");
    s = applyAction(s, { type: "call" });
    expect(s.toAct).toBe(1); // big blind option
    s = applyAction(s, { type: "check" });
    expect(s.street).toBe("flop");
    expect(s.board).toHaveLength(3);
    expect(s.toAct).toBe(1);
  });
  it("everyone folds: the last player wins the blinds uncontested", () => {
    let s = startHand(players([1000, 1000, 1000]), { button: 0, smallBlind: 5, bigBlind: 10, rng: seededRng(3) });
    s = applyAction(s, { type: "fold" }); // button
    s = applyAction(s, { type: "fold" }); // sb
    expect(s.handOver).toBe(true);
    expect(s.result!.uncontested).toBe(true);
    expect(s.seats[2]!.stack).toBe(1005);
  });
  it("enforces check/call/raise rules", () => {
    let s = startHand(players([1000, 1000, 1000]), { button: 0, smallBlind: 5, bigBlind: 10, rng: seededRng(4) });
    expect(() => applyAction(s, { type: "check" })).toThrow(/can't check/);
    expect(() => applyAction(s, { type: "raise", to: 15 })).toThrow(/minimum is 20/);
    s = applyAction(s, { type: "raise", to: 30 });
    expect(legalActions(s).minRaiseTo).toBe(50);
    expect(() => applyAction(s, { type: "raise", to: 5000 })).toThrow(/only have/);
  });
  it("a short all-in does not reopen raising for someone who already acted", () => {
    let s = startHand(players([1000, 1000, 45]), { button: 0, smallBlind: 5, bigBlind: 10, rng: seededRng(5) });
    // seat 0 (button) acts first in 3-handed; seat 2 is BB with 45
    s = applyAction(s, { type: "raise", to: 30 }); // seat0 raises to 30 (raise of 20)
    s = applyAction(s, { type: "call" }); // seat1 SB calls 30
    s = applyAction(s, { type: "raise", to: 45 }); // seat2 BB all-in 45: increment 15 < 20
    expect(s.toAct).toBe(0);
    expect(legalActions(s).canRaise).toBe(false);
    s = applyAction(s, { type: "call" });
    expect(legalActions(s).canRaise).toBe(false);
    s = applyAction(s, { type: "call" });
    expect(s.street).toBe("flop");
  });
  it("all-in players: board runs out and side pots pay correctly", () => {
    let s = startHand(players([100, 300, 300]), { button: 0, smallBlind: 5, bigBlind: 10, rng: seededRng(6) });
    s = applyAction(s, { type: "raise", to: 100 }); // seat0 all-in
    s = applyAction(s, { type: "raise", to: 300 }); // seat1 all-in
    s = applyAction(s, { type: "call" }); // seat2 calls all-in
    expect(s.handOver).toBe(true);
    expect(s.board).toHaveLength(5);
    expect(s.result!.pots.map((p) => p.amount)).toEqual([300, 400]);
    expect(s.seats.reduce((a, x) => a + x.stack, 0)).toBe(700);
  });
  it("conserves chips across many bot-played hands", () => {
    const rng = seededRng(42);
    let s: TableState = startHand(players([500, 500, 500, 500]), { button: 0, smallBlind: 5, bigBlind: 10, rng });
    const total = totalChips(s);
    let hands = 0;
    while (hands < 60 && s.seats.filter((x) => x.stack > 0).length > 1) {
      let guard = 0;
      while (!s.handOver && guard++ < 200) s = applyAction(s, botAction(s, rng, (["tight", "loose", "calling"] as const)[s.toAct % 3]));
      expect(s.handOver).toBe(true);
      expect(totalChips(s)).toBe(total);
      hands++;
      if (s.seats.filter((x) => x.stack > 0).length > 1) s = nextHand(s, rng);
    }
    expect(hands).toBeGreaterThan(5);
  }, 30_000);
});

describe("coach", () => {
  it("advises raising aces preflop and grades a fold as a mistake", () => {
    const rng = seededRng(7);
    const s = startHand(players([1000, 1000, 1000]), { button: 0, smallBlind: 5, bigBlind: 10, rng });
    s.seats[0]!.hole = ["As", "Ah"];
    s.deck = s.deck.filter((c) => c !== "As" && c !== "Ah");
    const adv = coachAdvice(s, rng, 400);
    expect(adv.recommendation).toBe("raise");
    expect(adv.raiseTo).toBe(30);
    expect(gradeDecision(adv, { type: "raise", to: 30 }).verdict).toBe("good");
    expect(gradeDecision(adv, { type: "fold" }).verdict).toBe("mistake");
  });
  it("explains pot odds when facing a bet", () => {
    const rng = seededRng(8);
    let s = startHand(players([1000, 1000]), { button: 0, smallBlind: 5, bigBlind: 10, rng });
    s = applyAction(s, { type: "raise", to: 300 });
    const adv = coachAdvice(s, rng, 400);
    expect(adv.toCall).toBe(290);
    expect(adv.reasons.join(" ")).toMatch(/pot odds/);
    expect(["fold", "call", "raise"]).toContain(adv.recommendation);
  });
  it("never folds when checking is free", () => {
    expect(gradeDecision({ recommendation: "check", equity: 0.2, potOdds: 0, toCall: 0, pot: 20, opponents: 1, handClass: "72o", position: "big_blind", reasons: [] }, { type: "fold" }).verdict).toBe("mistake");
  });
});

describe("drills", () => {
  it("every drill kind produces a valid question", () => {
    const rng = seededRng(11);
    for (let n = 0; n < 15; n++) for (const k of DRILL_KINDS) {
      const d = makeDrill(k, rng);
      expect(d.options.length).toBeGreaterThanOrEqual(2);
      expect(d.answer).toBeGreaterThanOrEqual(0);
      expect(d.answer).toBeLessThan(d.options.length);
      expect(d.explanation.length).toBeGreaterThan(0);
    }
  });
  it("counts outs for a flush draw", () => {
    expect(countOuts(["Ah", "Kh"], ["2h", "7h", "Jc"])).toBe(9);
    expect(countOuts(["9c", "8d"], ["7h", "6s", "2c"])).toBe(8);
  });
});
