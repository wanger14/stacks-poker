import { describe, expect, it } from "vitest";
import { CardError, evaluate5, evaluateBest, fullDeck, HAND_RANKINGS, HandCategory, showdown } from "../src";

const h = (s: string) => s.split(" ");

describe("evaluate5", () => {
  it.each([
    ["As Ks Qs Js Ts", HandCategory.StraightFlush, "Royal flush"],
    ["9h 8h 7h 6h 5h", HandCategory.StraightFlush, "Straight flush, Nine high"],
    ["5d 4d 3d 2d Ad", HandCategory.StraightFlush, "Straight flush, Five high"],
    ["Qc Qd Qh Qs 7d", HandCategory.FourOfAKind, "Four of a kind, Queens"],
    ["Kc Kd Ks 4h 4c", HandCategory.FullHouse, "Full house, Kings full of Fours"],
    ["Ad Jd 8d 5d 2d", HandCategory.Flush, "Flush, Ace high"],
    ["Tc 9d 8s 7h 6c", HandCategory.Straight, "Straight, Ten high"],
    ["Ac 2d 3h 4s 5c", HandCategory.Straight, "Straight, Five high"],
    ["7c 7d 7s Kh 2d", HandCategory.ThreeOfAKind, "Three of a kind, Sevens"],
    ["Jh Js 5c 5d Ah", HandCategory.TwoPair, "Two pair, Jacks and Fives"],
    ["6c 6s Ad 9h 3c", HandCategory.OnePair, "Pair of Sixes"],
    ["Ac Qd 8h 5s 3c", HandCategory.HighCard, "Ace high"],
  ])("%s", (cards, cat, name) => {
    const v = evaluate5(h(cards));
    expect(v.category).toBe(cat);
    expect(v.name).toBe(name);
  });

  it("orders categories and kickers correctly", () => {
    const v = (s: string) => evaluate5(h(s)).value;
    expect(v("As Ks Qs Js Ts")).toBeGreaterThan(v("Ks Qs Js Ts 9s"));
    expect(v("2c 3d 4h 5s 6c")).toBeGreaterThan(v("Ac 2d 3h 4s 5c")); // wheel is the lowest straight
    expect(v("Ac Ad Kh 7s 3c")).toBeGreaterThan(v("Ac Ad Qh Js Tc")); // kicker
    expect(v("Kc Kd 2h 2s 3c")).toBeGreaterThan(v("Qc Qd Jh Js Ac")); // top pair decides two pair
    expect(v("3c 3d 3h 2s 2c")).toBeGreaterThan(v("Ac Kc Qc Jc 9c")); // boat beats flush
    expect(v("Ac Kd Qh Js 9c")).toBe(v("As Kh Qd Jc 9s")); // suits never break ties
  });

  it("rejects bad input", () => {
    expect(() => evaluate5(h("As Ks Qs Js"))).toThrow(CardError);
    expect(() => evaluate5(h("As As Qs Js Ts"))).toThrow(/twice/);
    expect(() => evaluate5(h("Xs Ks Qs Js Ts"))).toThrow(CardError);
    expect(() => evaluate5(["Asx", "Ks", "Qs", "Js", "Ts"])).toThrow(CardError);
  });

  it("matches known category counts over all 2,598,960 hands", { timeout: 120_000 }, () => {
    const deck = fullDeck();
    const counts = new Array(9).fill(0);
    for (let a = 0; a < 52; a++)
      for (let b = a + 1; b < 52; b++)
        for (let c = b + 1; c < 52; c++)
          for (let d = c + 1; d < 52; d++)
            for (let e = d + 1; e < 52; e++) counts[evaluate5([deck[a]!, deck[b]!, deck[c]!, deck[d]!, deck[e]!]).category]++;
    expect(counts).toEqual([1302540, 1098240, 123552, 54912, 10200, 5108, 3744, 624, 40]);
  });
});

describe("best of 7 and showdown", () => {
  it("finds the best 5 of 7", () => {
    expect(evaluateBest(h("As Ks 2d 7c Qs Js Ts")).name).toBe("Royal flush");
    expect(evaluateBest(h("Ah Ad Ac Kd Kh 2s 2c")).name).toBe("Full house, Aces full of Kings");
    expect(() => evaluateBest(h("As Ks"))).toThrow(CardError);
  });

  it("picks winners and splits pots", () => {
    const r = showdown(h("Ah 9d 7c 7s 2h"), [h("Ac Qd"), h("As Jc"), h("9h 9c")]);
    expect(r.winners).toEqual([2]); // nines full beats aces up
    expect(r.hands[0]!.name).toBe("Two pair, Aces and Sevens");
    expect(showdown(h("Ah 9d 7c 7s 2h"), [h("Ac Qd"), h("As Jc")]).winners).toEqual([0]); // queen kicker beats jack
    expect(showdown(h("Ah Kd 7c 7s 2h"), [h("Ac Qd"), h("As Jc")]).winners).toEqual([0, 1]); // king on board plays for both
    const split = showdown(h("Ah Kd Qc Js Th"), [h("2c 3d"), h("4h 5s")]);
    expect(split.winners).toEqual([0, 1]); // board plays
    expect(() => showdown(h("Ah Kd Qc Js"), [h("2c 3d"), h("4h 5s")])).toThrow(CardError);
    expect(() => showdown(h("Ah Kd Qc Js Th"), [h("2c 3d")])).toThrow(CardError);
    expect(() => showdown(h("Ah Kd Qc Js Th"), [h("2c 3d"), h("Ah 5s")])).toThrow(/twice/);
    expect(() => showdown(h("Ah Kd Qc Js Th"), [h("2c 3d 4d"), h("4h 5s")])).toThrow(CardError);
  });

  it("hand ranking reference examples evaluate to their own category, best to worst", () => {
    const values = HAND_RANKINGS.map((r) => evaluate5(r.example));
    expect(values[0]!.name).toBe("Royal flush");
    for (let i = 1; i < values.length; i++) expect(values[i - 1]!.value).toBeGreaterThan(values[i]!.value);
    const pct = HAND_RANKINGS.reduce((a, r) => a + r.fiveCardOddsPercent, 0);
    expect(pct).toBeCloseTo(100, 1);
  });
});
