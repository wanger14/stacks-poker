/**
 * Demo mode: until Supabase is wired (Phase 2+), the app runs on the deterministic
 * demo data from @poker/core. Everything is computed by the same engines the
 * backend will use.
 */
import {
  computeEdgeScore, computeForm, computeStats, computeTiltRisk, demoSessionsFor, generateDemoData, gradeSession,
  buildLeaderboard, longestProfitableStreak, computeStats as stats, type LeaderboardCandidate, type RankMetric,
} from "@poker/core";

export const NOW = new Date();
export const demo = generateDemoData(NOW);
export const mySessions = demoSessionsFor(demo, demo.me);
export const myEdge = computeEdgeScore(mySessions, { now: NOW, payDelaysHours: [2, 6, 20, 30] });
export const myForm = computeForm(mySessions);
export const myStats = computeStats(mySessions.filter((s) => s.verified));
export const myTilt = computeTiltRisk({ now: NOW, history: mySessions, weeklyLossLimitCents: 15000 });
export const lastSession = [...mySessions].sort((a, b) => (a.endedAt < b.endedAt ? 1 : -1))[0];
export const lastGrade = lastSession ? gradeSession(lastSession) : undefined;

export function playerName(id: string): string {
  return demo.players.find((p) => p.id === id)?.name ?? (id.startsWith("guest") ? "Tony (guest)" : id);
}

export function leaderboard(metric: RankMetric, roomId?: string) {
  const cands: LeaderboardCandidate[] = demo.players
    .filter((p) => !roomId || demo.rooms.find((r) => r.id === roomId)!.memberIds.includes(p.id))
    .map((p) => {
      const all = demoSessionsFor(demo, p.id).filter((s) => !roomId || s.roomId === roomId);
      const verified = all.filter((s) => s.verified);
      const edge = computeEdgeScore(all, { now: NOW });
      const form = computeForm(all);
      const st = stats(verified);
      return {
        userId: p.id,
        displayName: p.name,
        optedIn: p.id !== "grace", // Grace opted out, to demo the setting
        verifiedSessions: verified.length,
        verifiedHours: st.hours,
        minimumSampleMet: edge.status === "ready",
        metrics: {
          edge: edge.status === "ready" ? edge.score : undefined,
          form: form.status === "ready" ? form.percent : undefined,
          bbPerHour: st.bbPerHour === undefined ? undefined : Math.round(st.bbPerHour * 10) / 10,
          winRate: Math.round(st.winRate * 100),
          hours: Math.round(st.hours),
          longestStreak: longestProfitableStreak(verified),
          net: st.netCents,
        },
      };
    });
  return buildLeaderboard(cands, { metric, scope: roomId ? "room" : "friends", roomAllowsDollarRankings: roomId === "room-tuesday" });
}
