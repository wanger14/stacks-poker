import { describe, expect, it } from "vitest";
import { calculateOdds, cardToInt, evaluateBest, fullDeck, HandCategory, intToCard, OddsError, scoreHand, seededRng, shuffle } from "../src";

const h = (s: string) => s.split(" ");

describe("fast evaluator", () => {
  it("round-trips cards", () => {
    for (const c of fullDeck()) expect(intToCard(cardToInt(c))).toBe(c);
  });
  it("orders hands exactly like the reference evaluator", () => {
    const rng = seededRng(3);
    for (let t = 0; t < 4000; t++) {
      const d = shuffle(fullDeck(), rng);
      const a = d.slice(0, 7), b = d.slice(7, 14);
      const fa = scoreHand(a.map(cardToInt)), fb = scoreHand(b.map(cardToInt));
      const ra = evaluateBest(a), rb = evaluateBest(b);
      expect(fa >> 20).toBe(ra.category);
      expect(Math.sign(fa - fb)).toBe(Math.sign(ra.value - rb.value));
    }
  });
  it("knows the tricky ones", () => {
    const s = (x: string) => scoreHand(h(x).map(cardToInt));
    expect(s("Ah 2d 3c 4s 5h 9d Kc") >> 20).toBe(HandCategory.Straight); // wheel
    expect(s("6h 2d 3c 4s 5h 9d Kc")).toBeGreaterThan(s("Ah 2d 3c 4s 5h 9d Kc")); // 6-high beats wheel
    expect(s("Kh Kd Ks 7c 7d 7h 2s") >> 20).toBe(HandCategory.FullHouse); // two trips
    expect(s("Ah Ad Kc Kd Qs Qh 2s")).toBe(s("Ah Ad Kc Kd Qs Qh 3s")); // third pair plays as kicker
    expect(s("9h 8h 7h 6h 5h Ah Kh") >> 20).toBe(HandCategory.StraightFlush);
  });
});

describe("calculateOdds", () => {
  it("is exact heads-up on the flop and counts every showdown", () => {
    const r = calculateOdds({ hole: h("Ah Ad"), board: h("Kc 7d 2s"), opponents: 1, rng: seededRng(1) });
    expect(r.method).toBe("exact");
    expect(r.samples).toBe(1081 * 990);
    expect(r.win + r.tie + r.lose).toBeCloseTo(1, 12);
    expect(r.equity).toBeGreaterThan(0.85);
    expect(r.current?.category).toBe(HandCategory.OnePair);
    expect(r.finalHand!.reduce((a, f) => a + f.probability, 0)).toBeCloseTo(1, 12);
    expect(r.explanation[0]).toMatch(/1,070,190 showdowns/);
  });
  it("counts flush-draw outs with the hypergeometric chance", () => {
    const r = calculateOdds({ hole: h("Ah Kh"), board: h("7h 2h 9c"), opponents: 1, rng: seededRng(1) });
    const hearts = r.outs!.cards.filter((c) => c[1] === "h");
    expect(hearts.length).toBe(9);
    // 9 flush outs + 6 overcard pair outs (3 aces, 3 kings) => 15
    expect(r.outs!.cards.length).toBe(15);
    expect(r.outs!.byRiver).toBeCloseTo(1 - (32 * 31) / (47 * 46), 10);
    expect(r.outs!.nextCard).toBeCloseTo(15 / 47, 10);
  });
  it("is exact on the turn and river", () => {
    const turn = calculateOdds({ hole: h("Qs Qd"), board: h("Jc 8d 3h 2c"), rng: seededRng(1) });
    expect(turn.samples).toBe(46 * 990);
    const river = calculateOdds({ hole: h("Qs Qd"), board: h("Jc 8d 3h 2c 5s"), rng: seededRng(1) });
    expect(river.samples).toBe(990);
    expect(river.finalHand).toBeUndefined();
  });
  it("simulates preflop and multiway with a confidence margin close to known values", () => {
    const aa = calculateOdds({ hole: h("As Ac"), opponents: 1, trials: 60000, rng: seededRng(9) });
    expect(aa.method).toBe("simulation");
    expect(Math.abs(aa.equity - 0.852)).toBeLessThan(0.01); // AA vs random hand is about 85.2%
    expect(aa.margin!).toBeLessThan(0.005);
    const multi = calculateOdds({ hole: h("As Ac"), opponents: 4, trials: 30000, rng: seededRng(9) });
    expect(Math.abs(multi.equity - 0.557)).toBeLessThan(0.02); // about 55.7% vs 4 random hands
  });
  it("gives lower odds against more opponents", () => {
    const input = { hole: h("8s 7s"), board: h("9s 6d 2h"), rng: seededRng(5) };
    const exact = calculateOdds({ ...input, opponents: 1 });
    const sim2 = calculateOdds({ ...input, opponents: 2, trials: 40000 });
    expect(sim2.equity).toBeLessThan(exact.equity);
  });
  it("rejects bad input", () => {
    expect(() => calculateOdds({ hole: h("As"), rng: seededRng(1) })).toThrow(OddsError);
    expect(() => calculateOdds({ hole: h("As As"), rng: seededRng(1) })).toThrow(/twice/);
    expect(() => calculateOdds({ hole: h("As Kd"), board: h("2c 3c"), rng: seededRng(1) })).toThrow(/0, 3, 4 or 5/);
    expect(() => calculateOdds({ hole: h("As Kd"), opponents: 9, rng: seededRng(1) })).toThrow(/1 to 8/);
  });
});
