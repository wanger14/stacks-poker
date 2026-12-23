import { describe, expect, it } from "vitest";
import { chipPayouts, seededRng, settleFewestPayments, settleSmart, settleThroughHost, SettlementError, type Net, type Payment } from "../src";

const apply = (nets: readonly Net[], pays: readonly Payment[]) => {
  const bal = new Map(nets.map((n) => [n.playerId, n.netCents]));
  for (const p of pays) {
    expect(p.amountCents).toBeGreaterThan(0);
    expect(Number.isInteger(p.amountCents)).toBe(true);
    bal.set(p.fromPlayerId, bal.get(p.fromPlayerId)! + p.amountCents);
    bal.set(p.toPlayerId, bal.get(p.toPlayerId)! - p.amountCents);
  }
  return [...bal.values()];
};

/** Brute-force minimum transfers: n - max zero-sum partition, for checking small cases. */
function bruteMin(values: number[]): number {
  const v = values.filter((x) => x !== 0);
  let best = 0;
  const rec = (rest: number[], parts: number) => {
    if (!rest.length) { best = Math.max(best, parts); return; }
    const [first, ...others] = rest;
    const n = others.length;
    for (let m = 0; m < 1 << n; m++) {
      let s = first!;
      const pick: number[] = [], left: number[] = [];
      others.forEach((x, i) => (m & (1 << i) ? (s += x, pick.push(x)) : left.push(x)));
      if (s === 0) rec(left, parts + 1);
    }
  };
  rec(v, 0);
  return v.length - best;
}

describe("chipPayouts", () => {
  it("shares the pot in proportion to chips, exact to the cent", () => {
    const out = chipPayouts([{ playerId: "a", chips: 1000 }, { playerId: "b", chips: 2000 }, { playerId: "c", chips: 0 }], 6000);
    expect(out).toEqual([{ playerId: "a", payoutCents: 2000 }, { playerId: "b", payoutCents: 4000 }, { playerId: "c", payoutCents: 0 }]);
  });
  it("hands leftover cents to the largest remainders so the total always matches", () => {
    const out = chipPayouts([{ playerId: "a", chips: 1 }, { playerId: "b", chips: 1 }, { playerId: "c", chips: 1 }], 1000);
    expect(out.map((o) => o.payoutCents).reduce((x, y) => x + y)).toBe(1000);
    expect(out.map((o) => o.payoutCents).sort()).toEqual([333, 333, 334]);
    const rng = seededRng(7);
    for (let t = 0; t < 200; t++) {
      const stacks = Array.from({ length: 2 + Math.floor(rng() * 8) }, (_, i) => ({ playerId: `p${i}`, chips: Math.floor(rng() * 5000) }));
      if (stacks.every((s) => s.chips === 0)) stacks[0]!.chips = 1;
      const pot = Math.floor(rng() * 500_000);
      expect(chipPayouts(stacks, pot).reduce((a, o) => a + o.payoutCents, 0)).toBe(pot);
    }
  });
  it("rejects bad counts", () => {
    expect(() => chipPayouts([{ playerId: "a", chips: 1.5 }], 100)).toThrow(SettlementError);
    expect(() => chipPayouts([{ playerId: "a", chips: -1 }], 100)).toThrow(SettlementError);
    expect(() => chipPayouts([{ playerId: "a", chips: 0 }], 100)).toThrow(/0/);
  });
});

describe("settleSmart", () => {
  it("beats greedy when results cancel out in pairs", () => {
    // a owes 10 to d, b owes 7 to e: greedy chains these, the exact search keeps the pairs apart.
    const nets: Net[] = [
      { playerId: "a", netCents: -1000 }, { playerId: "b", netCents: -700 }, { playerId: "c", netCents: -350 },
      { playerId: "d", netCents: 1050 }, { playerId: "e", netCents: 1000 },
    ];
    const s = settleSmart(nets);
    expect(apply(nets, s.payments).every((x) => x === 0)).toBe(true);
    expect(s.payments.length).toBe(bruteMin(nets.map((n) => n.netCents)));
    expect(s.payments.length).toBe(3);
    expect(s.greedyCount).toBe(4);
    expect(s.optimal).toBe(true);
    expect(s.explanation[0]).toMatch(/fewest possible/);
  });
  it("is never worse than greedy and always matches the brute-force minimum", () => {
    const rng = seededRng(42);
    let strictlyBetter = 0;
    for (let t = 0; t < 300; t++) {
      const n = 2 + Math.floor(rng() * 7);
      const vals = Array.from({ length: n - 1 }, () => (Math.floor(rng() * 9) - 4) * 500);
      vals.push(-vals.reduce((a, b) => a + b, 0));
      const nets = vals.map((v, i) => ({ playerId: `p${i}`, netCents: v }));
      const s = settleSmart(nets);
      expect(apply(nets, s.payments).every((x) => x === 0)).toBe(true);
      expect(s.payments.length).toBe(bruteMin(vals));
      const g = settleFewestPayments(nets).length;
      expect(s.payments.length).toBeLessThanOrEqual(g);
      if (s.payments.length < g) strictlyBetter++;
    }
    expect(strictlyBetter).toBeGreaterThan(0);
  });
  it("handles nobody owing, unbalanced input and big tables", () => {
    expect(settleSmart([{ playerId: "a", netCents: 0 }]).payments).toEqual([]);
    expect(() => settleSmart([{ playerId: "a", netCents: 5 }])).toThrow(/add up to zero/);
    const big = Array.from({ length: 20 }, (_, i) => ({ playerId: `p${String(i).padStart(2, "0")}`, netCents: i < 10 ? -100 * (i + 1) : 100 * (i - 9) }));
    const s = settleSmart(big);
    expect(s.optimal).toBe(false);
    expect(apply(big, s.payments).every((x) => x === 0)).toBe(true);
  });
  it("is deterministic", () => {
    const nets: Net[] = [{ playerId: "b", netCents: 500 }, { playerId: "a", netCents: -300 }, { playerId: "c", netCents: -200 }];
    expect(settleSmart(nets)).toEqual(settleSmart([...nets].reverse()));
  });
});

describe("settleThroughHost", () => {
  it("routes every transfer through the host", () => {
    const nets: Net[] = [{ playerId: "h", netCents: -100 }, { playerId: "a", netCents: 300 }, { playerId: "b", netCents: -200 }];
    const p = settleThroughHost(nets, "h");
    expect(p).toEqual([{ fromPlayerId: "h", toPlayerId: "a", amountCents: 300 }, { fromPlayerId: "b", toPlayerId: "h", amountCents: 200 }]);
    expect(apply(nets, p).every((x) => x === 0)).toBe(true);
  });
});
