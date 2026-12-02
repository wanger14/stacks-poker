import { describe, expect, it } from "vitest";
import { buildLeaderboard, headToHead, longestProfitableStreak, RankingError, seasonFor, suggestRival, tierFor, inSeason, type LeaderboardCandidate } from "../src";
import { session } from "./helpers";

const cand = (userId: string, edge: number, over: Partial<LeaderboardCandidate> = {}): LeaderboardCandidate => ({
  userId, displayName: userId, optedIn: true, verifiedSessions: 10, verifiedHours: 40, minimumSampleMet: true, metrics: { edge, net: edge * 100 }, ...over,
});

describe("leaderboards", () => {
  it("ranks eligible players only, ties share a rank", () => {
    const rows = buildLeaderboard(
      [cand("ann", 80), cand("bob", 90), cand("cat", 80), cand("dan", 99, { optedIn: false }), cand("eve", 95, { minimumSampleMet: false }), cand("fay", 97, { flagged: true }), cand("gus", 70)],
      { metric: "edge", scope: "friends" },
    );
    expect(rows.map((r) => [r.rank, r.userId, r.tier])).toEqual([
      [1, "bob", "Diamond"], [2, "ann", "Platinum"], [2, "cat", "Platinum"], [4, "gus", "Gold"],
    ]);
  });

  it("dollar rankings only inside rooms that allow them", () => {
    const cs = [cand("a", 50), cand("b", 60)];
    expect(() => buildLeaderboard(cs, { metric: "net", scope: "friends" })).toThrow(RankingError);
    expect(() => buildLeaderboard(cs, { metric: "net", scope: "room" })).toThrow(RankingError);
    expect(buildLeaderboard(cs, { metric: "net", scope: "room", roomAllowsDollarRankings: true })[0]!.userId).toBe("b");
  });

  it("tiers", () => {
    expect([90, 80, 70, 55, 10].map(tierFor)).toEqual(["Diamond", "Platinum", "Gold", "Silver", "Bronze"]);
  });
});

describe("seasons", () => {
  it("are quarterly", () => {
    expect(seasonFor(new Date("2026-12-02T00:00:00Z"))).toEqual({ id: "2026-Q4", startsAt: "2026-10-01T00:00:00.000Z", endsAt: "2027-01-01T00:00:00.000Z" });
    expect(seasonFor(new Date("2027-01-01T00:00:00Z")).id).toBe("2027-Q1");
    const s = seasonFor(new Date("2026-11-01T00:00:00Z"));
    expect(inSeason(session({ daysAgo: 1 }), s)).toBe(true);
    expect(inSeason(session({ daysAgo: 100 }), s)).toBe(false);
  });
});

describe("streaks, head-to-head, rivals", () => {
  it("longest profitable streak", () => {
    const ss = [1000, 500, -1, 200, 300, 400, 0].map((net, i) => session({ net, daysAgo: 10 - i }));
    expect(longestProfitableStreak(ss)).toBe(3);
  });

  it("head-to-head only counts shared verified games", () => {
    const a = [session({ gameId: "g1", net: 500 }), session({ gameId: "g2", net: -200 }), session({ gameId: "g3", net: 900 })];
    const b = [session({ gameId: "g1", net: -100, playerId: "b" }), session({ gameId: "g2", net: 300, playerId: "b" }), session({ gameId: "g3", net: 100, playerId: "b", verified: false })];
    const h = headToHead("a", a, "b", b);
    expect(h).toMatchObject({ sharedGames: 2, a: { netCents: 300, wins: 1 }, b: { netCents: 200, wins: 1 }, leader: undefined });
  });

  it("suggests the most-played friend as rival", () => {
    const me = ["g1", "g2", "g3"].map((g) => session({ gameId: g }));
    expect(suggestRival(me, { x: [session({ gameId: "g1" })], y: [session({ gameId: "g1" }), session({ gameId: "g2" })] })).toBe("y");
    expect(suggestRival(me, {})).toBeUndefined();
  });
});
