import { describe, expect, it } from "vitest";
import { bankrollHealth, computeEdgeScore, computeForm, computeTiltRisk, gradeSession, SCORE_CONFIG, shrink } from "../src";
import { NOW, session } from "./helpers";

describe("config", () => {
  it("edge weights sum to 1", () => {
    const sum = Object.values(SCORE_CONFIG.edge.weights).reduce((a, b) => a + b, 0);
    expect(sum).toBeCloseTo(1);
  });
});

describe("Edge Score", () => {
  it("shows Calibrating until 5 sessions or 10 hours", () => {
    const r = computeEdgeScore([session({ hours: 3 }), session({ hours: 3 })], { now: NOW });
    expect(r.status).toBe("calibrating");
    expect(computeEdgeScore([session({ hours: 6 }), session({ hours: 5 })], { now: NOW }).status).toBe("ready");
  });

  it("ignores unverified and old sessions", () => {
    const old = Array.from({ length: 6 }, () => session({ daysAgo: 120 }));
    const unverified = Array.from({ length: 6 }, () => session({ verified: false }));
    expect(computeEdgeScore([...old, ...unverified], { now: NOW }).status).toBe("calibrating");
  });

  it("shrinkage: one lucky night doesn't beat a long solid record", () => {
    expect(shrink(30, 0, 20)).toBe(0);
    expect(shrink(30, 4, 20)).toBe(5);
    const lucky = [session({ hours: 11, net: 30000 })]; // 600bb in 11h = 54 bb/hr, tiny sample
    const solid = Array.from({ length: 20 }, (_, i) => session({ hours: 4, net: 1000, daysAgo: i + 1 })); // 5 bb/hr over 80h
    const a = computeEdgeScore(lucky, { now: NOW });
    const b = computeEdgeScore(solid, { now: NOW });
    if (a.status !== "ready" || b.status !== "ready") throw new Error("expected ready");
    const results = (r: typeof a) => r.components.find((c) => c.key === "results")!;
    // The lucky player's raw rate is 10x higher, but shrinkage keeps them within reach.
    expect(results(a).value - results(b).value).toBeLessThan(30);
    expect(b.score).toBeGreaterThan(a.score);
  });

  it("explains itself: 5 components whose points add up to the score", () => {
    const ss = Array.from({ length: 8 }, (_, i) => session({ net: i % 2 ? 1500 : -500, daysAgo: i + 1, plan: { maxBuyIns: 2 }, confirmDelayHours: 2 }));
    const r = computeEdgeScore(ss, { now: NOW, payDelaysHours: [3, 10, 30] });
    if (r.status !== "ready") throw new Error("expected ready");
    expect(r.components.map((c) => c.key)).toEqual(["results", "consistency", "discipline", "activity", "reliability"]);
    expect(Math.abs(r.components.reduce((a, c) => a + c.points, 0) - r.score)).toBeLessThanOrEqual(1);
    r.components.forEach((c) => {
      expect(c.value).toBeGreaterThanOrEqual(0);
      expect(c.value).toBeLessThanOrEqual(100);
      expect(c.reason.length).toBeGreaterThan(10);
    });
    expect(r.components.find((c) => c.key === "discipline")!.reason).toMatch(/kept 8 of 8/);
  });

  it("caps activity so grinding isn't rewarded", () => {
    const some = Array.from({ length: 8 }, (_, i) => session({ hours: 4, daysAgo: i + 1 }));
    const tons = Array.from({ length: 30 }, (_, i) => session({ hours: 8, daysAgo: i + 1 }));
    const act = (ss: typeof some) => {
      const r = computeEdgeScore(ss, { now: NOW });
      return r.status === "ready" ? r.components.find((c) => c.key === "activity")!.value : -1;
    };
    expect(act(some)).toBe(100);
    expect(act(tons)).toBe(100);
  });

  it("discipline drops when plans are broken", () => {
    const late = new Date(NOW.getTime() - 86_400_000 - 3 * 3_600_000).toISOString(); // planned end 3h before actual
    const kept = Array.from({ length: 6 }, (_, i) => session({ daysAgo: 1, id: `k${i}`, buyIns: 1, plan: { maxBuyIns: 2 } }));
    const broken = Array.from({ length: 6 }, (_, i) => session({ daysAgo: 1, id: `b${i}`, buyIns: 4, plan: { maxBuyIns: 2, plannedEndAt: late } }));
    const d = (ss: typeof kept) => {
      const r = computeEdgeScore(ss, { now: NOW });
      return r.status === "ready" ? r.components.find((c) => c.key === "discipline")!.value : -1;
    };
    expect(d(kept)).toBe(100);
    expect(d(broken)).toBe(0);
  });

  it("uses ROI when stakes are unknown, and labels it", () => {
    const ss = Array.from({ length: 6 }, (_, i) => session({ bigBlindCents: undefined, net: 1000, daysAgo: i + 1 }));
    const r = computeEdgeScore(ss, { now: NOW });
    if (r.status !== "ready") throw new Error("expected ready");
    expect(r.usesRoi).toBe(true);
    expect(r.components[0]!.reason).toMatch(/ROI/);
  });

  it("reliability rewards fast payers and is neutral without data", () => {
    const ss = Array.from({ length: 6 }, (_, i) => session({ daysAgo: i + 1 }));
    const rel = (pay?: number[]) => {
      const r = computeEdgeScore(ss, { now: NOW, payDelaysHours: pay });
      return r.status === "ready" ? r.components.find((c) => c.key === "reliability")! : undefined;
    };
    expect(rel()!.value).toBe(75);
    expect(rel([2, 5])!.value).toBe(100);
    expect(rel([24 * 20])!.value).toBe(0);
  });

  it("is deterministic", () => {
    const ss = Array.from({ length: 10 }, (_, i) => session({ id: `d${i}`, net: (i * 737) % 3000 - 1000, daysAgo: i + 1 }));
    expect(computeEdgeScore(ss, { now: NOW })).toEqual(computeEdgeScore([...ss].reverse(), { now: NOW }));
  });
});

describe("Form", () => {
  it("calibrates, then goes green/red relative to own baseline", () => {
    expect(computeForm([session(), session()]).status).toBe("calibrating");
    const baseline = Array.from({ length: 6 }, (_, i) => session({ net: i % 2 ? 500 : -500, daysAgo: 30 + i }));
    const hot = Array.from({ length: 5 }, (_, i) => session({ net: 3000, daysAgo: 5 - i }));
    const cold = Array.from({ length: 5 }, (_, i) => session({ net: -3000, daysAgo: 5 - i }));
    const h = computeForm([...baseline, ...hot]);
    const c = computeForm([...baseline, ...cold]);
    expect(h).toMatchObject({ status: "ready", state: "green", label: "In form" });
    expect(c).toMatchObject({ status: "ready", state: "red", label: "Off form" });
    const flat = computeForm([...baseline, ...Array.from({ length: 5 }, (_, i) => session({ net: i % 2 ? 500 : -500, daysAgo: 5 - i }))]);
    expect(flat).toMatchObject({ state: "yellow" });
  });
});

describe("Session Grade", () => {
  it("gives A for a disciplined winning session with reasons", () => {
    const g = gradeSession(session({ net: 2000, plan: { maxBuyIns: 2, plannedEndAt: session().endedAt }, confirmDelayHours: 1 }));
    expect(g.grade).toBe("A");
    expect(g.reasons).toHaveLength(3);
    expect(g.reasons).toContain("Stuck to your 2-buy-in limit");
  });

  it("gives F for chasing past the plan", () => {
    const s = session({ net: -15000, buyIns: 4, boughtInCents: 20000, hours: 6 });
    const plannedEnd = new Date(Date.parse(s.endedAt) - 1.5 * 3_600_000).toISOString();
    const g = gradeSession({ ...s, plan: { maxBuyIns: 2, plannedEndAt: plannedEnd } });
    expect(g.grade).toBe("F");
    expect(g.reasons).toEqual(expect.arrayContaining(["Went 2 buy-ins past your limit", "Played 1.5 h past your plan"]));
  });

  it("grades without a plan", () => {
    expect(gradeSession(session({ net: 0 })).grade).toBe("C");
  });
});

describe("Tilt Risk", () => {
  it("is low for a calm session", () => {
    expect(computeTiltRisk({ now: NOW, history: [], current: { startedAt: NOW.toISOString(), buyIns: 1 } }).level).toBe("low");
  });

  it("goes high with chasing patterns, with calm wording", () => {
    const bigLoss = session({ net: -15000, boughtInCents: 15000, buyIns: 3, daysAgo: 0.2 });
    const r = computeTiltRisk({
      now: NOW,
      history: [bigLoss],
      current: { startedAt: new Date(NOW.getTime() - 6 * 3_600_000).toISOString(), buyIns: 4, checkIn: { sleepHours: 4, drinksPlanned: 4, mood: 1 } },
      weeklyLossLimitCents: 10000,
    });
    expect(r.level).toBe("high");
    expect(r.factors).toEqual(expect.arrayContaining(["3 rebuys this session", "Over your weekly loss limit", "Low sleep last night"]));
    expect(r.message).not.toMatch(/due|win it back|chase/i);
  });

  it("detects starting soon after a big loss (medium)", () => {
    const bigLoss = session({ net: -10000, boughtInCents: 10000, buyIns: 2, daysAgo: 0.25 });
    expect(computeTiltRisk({ now: NOW, history: [bigLoss], current: { startedAt: NOW.toISOString(), buyIns: 1 } }).level).toBe("medium");
  });
});

describe("Bankroll Health", () => {
  it("measures in buy-ins", () => {
    expect(bankrollHealth(100000, 5000)).toMatchObject({ buyIns: 20, state: "green" });
    expect(bankrollHealth(60000, 5000)).toMatchObject({ buyIns: 12, state: "yellow" });
    expect(bankrollHealth(20000, 5000)).toMatchObject({ state: "red" });
    expect(bankrollHealth(1000, 0)).toBeUndefined();
  });
});
