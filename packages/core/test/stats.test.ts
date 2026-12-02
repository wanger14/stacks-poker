import { describe, expect, it } from "vitest";
import { computeStats, cumulativeSeries, filterSessions, monthlyNet, sessionsToCsv, stdev, streaks } from "../src";
import { session } from "./helpers";

describe("stats", () => {
  const ss = [
    session({ net: 2000, hours: 4, daysAgo: 5 }),
    session({ net: -1000, hours: 2, daysAgo: 4, buyIns: 2, boughtInCents: 10000 }),
    session({ net: 3000, hours: 4, daysAgo: 3 }),
    session({ net: 0, hours: 2, daysAgo: 2, verified: false }),
  ];

  it("computes core numbers", () => {
    const s = computeStats(ss);
    expect(s.sessions).toBe(4);
    expect(s.hours).toBe(12);
    expect(s.netCents).toBe(4000);
    expect(s.centsPerHour).toBe(333);
    expect(s.bbPerHour).toBeCloseTo(80 / 12);
    expect(s.winRate).toBe(0.5);
    expect(s.biggestWinCents).toBe(3000);
    expect(s.biggestLossCents).toBe(-1000);
    expect(s.avgRebuys).toBe(0.25);
  });

  it("handles empty input", () => {
    const s = computeStats([]);
    expect(s).toMatchObject({ sessions: 0, netCents: 0, winRate: 0, roi: 0, bbPerHour: undefined, biggestWinCents: 0 });
  });

  it("filters", () => {
    expect(filterSessions(ss, { verifiedOnly: true })).toHaveLength(3);
    expect(filterSessions([...ss, session({ source: "manual" })], { includeManual: false })).toHaveLength(4);
  });

  it("streaks", () => {
    expect(streaks([1, 1, -1, -1, -1, 0, 1])).toEqual({ longestWin: 2, longestLoss: 3, current: 1 });
  });

  it("stdev", () => {
    expect(stdev([1])).toBe(0);
    expect(stdev([2, 4, 4, 4, 5, 5, 7, 9])).toBeCloseTo(2.138, 3);
  });

  it("series and CSV", () => {
    expect(cumulativeSeries(ss).map((p) => p.cumulativeCents)).toEqual([2000, 1000, 4000, 4000]);
    expect(monthlyNet(ss)).toEqual([{ month: "2026-11", netCents: 4000 }]);
    const csv = sessionsToCsv([session({ net: -1050, roomId: 'Bob\'s "room", east' })]);
    expect(csv.split("\n")[1]).toContain('"Bob\'s ""room"", east"');
    expect(csv).toContain(",-10.50,");
  });
});
