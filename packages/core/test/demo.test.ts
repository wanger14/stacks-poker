import { describe, expect, it } from "vitest";
import { buildLeaderboard, computeEdgeScore, demoSessionsFor, generateDemoData, netOf } from "../src";

const NOW = new Date("2026-12-02T12:00:00Z");

describe("demo data", () => {
  const d = generateDemoData(NOW);

  it("is deterministic", () => {
    expect(generateDemoData(NOW)).toEqual(d);
  });

  it("has the required variety", () => {
    expect(d.players).toHaveLength(13);
    expect(d.rooms).toHaveLength(3);
    expect(d.games.length).toBeGreaterThan(40);
    expect(d.games.some((g) => !g.verified)).toBe(true);
    expect(d.games.some((g) => g.unverifiedReason === "discrepancy")).toBe(true);
    expect(d.games.some((g) => g.players.some((p) => p.isGuest))).toBe(true);
    expect(d.games.some((g) => g.players.some((p) => p.joinedAt > g.startedAt))).toBe(true);
  });

  it("every verified game balances to the cent", () => {
    for (const g of d.games.filter((g) => g.verified)) {
      expect(g.players.reduce((a, p) => a + p.cashedOutCents - p.boughtInCents, 0)).toBe(0);
    }
  });

  it("produces a ready Edge Score and a leaderboard", () => {
    const mine = demoSessionsFor(d, "me");
    expect(mine.length).toBeGreaterThan(20);
    expect(computeEdgeScore(mine, { now: NOW }).status).toBe("ready");
    const cands = d.players.map((p) => {
      const ss = demoSessionsFor(d, p.id);
      const e = computeEdgeScore(ss, { now: NOW });
      return {
        userId: p.id, displayName: p.name, optedIn: true, verifiedSessions: ss.filter((s) => s.verified).length, verifiedHours: 0,
        minimumSampleMet: e.status === "ready", metrics: e.status === "ready" ? { edge: e.score } : {},
      };
    });
    expect(buildLeaderboard(cands, { metric: "edge", scope: "friends" }).length).toBeGreaterThan(5);
    expect(mine.map(netOf).every(Number.isInteger)).toBe(true);
  });
});
