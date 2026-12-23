/**
 * Leaderboards, seasons, tiers, head-to-head.
 * Eligibility: verified sessions only, minimum sample met, user opted in.
 * Default rankings are normalized (not dollars). Dollar rankings exist only
 * inside a room that turned them on.
 */
import { netOf, hoursOf, type Session } from "./stats";
import { SCORE_CONFIG } from "./scores/config";
import type { Cents } from "./money";

export type RankMetric =
  | "edge"
  | "form"
  | "bbPerHour"
  | "winRate"
  | "hours"
  | "longestStreak"
  | "mostImproved"
  | "reliability"
  | "net";

export interface LeaderboardCandidate {
  userId: string;
  displayName: string;
  optedIn: boolean;
  verifiedSessions: number;
  verifiedHours: number;
  /** false while the Edge Score is calibrating */
  minimumSampleMet: boolean;
  /** Held from boards while a flag is open. */
  flagged?: boolean;
  metrics: Partial<Record<RankMetric, number>>;
}

export interface LeaderboardRow {
  rank: number;
  userId: string;
  displayName: string;
  value: number;
  tier?: TierName;
}

export interface LeaderboardOptions {
  metric: RankMetric;
  scope: "room" | "friends";
  /** Room setting. Dollar boards are never allowed outside a room. */
  roomAllowsDollarRankings?: boolean;
}

export class RankingError extends Error {
  override name = "RankingError";
}

export function isEligible(c: LeaderboardCandidate): boolean {
  return c.optedIn && c.minimumSampleMet && !c.flagged && c.verifiedSessions > 0;
}

/** Standard competition ranking: ties share a rank (1, 1, 3). */
export function buildLeaderboard(candidates: readonly LeaderboardCandidate[], opts: LeaderboardOptions): LeaderboardRow[] {
  if (opts.metric === "net" && !(opts.scope === "room" && opts.roomAllowsDollarRankings)) {
    throw new RankingError("Dollar rankings are only available inside a room that has turned them on");
  }
  const rows = candidates
    .filter(isEligible)
    .filter((c) => c.metrics[opts.metric] !== undefined)
    .map((c) => ({ userId: c.userId, displayName: c.displayName, value: c.metrics[opts.metric]!, edge: c.metrics.edge }))
    .sort((a, b) => b.value - a.value || a.displayName.localeCompare(b.displayName));

  let prevValue: number | undefined;
  let prevRank = 0;
  return rows.map((r, i) => {
    const rank = r.value === prevValue ? prevRank : i + 1;
    prevValue = r.value;
    prevRank = rank;
    return { rank, userId: r.userId, displayName: r.displayName, value: r.value, tier: r.edge === undefined ? undefined : tierFor(r.edge) };
  });
}

// ---- Tiers & seasons -------------------------------------------------------

export type TierName = (typeof SCORE_CONFIG.tiers)[number]["name"];

export function tierFor(edgeScore: number): TierName {
  return SCORE_CONFIG.tiers.find((t) => edgeScore >= t.min)!.name;
}

export interface Season {
  id: string; // "2026-Q4"
  startsAt: string; // ISO, inclusive (UTC)
  endsAt: string; // ISO, exclusive (UTC)
}

/** Quarterly seasons (UTC). */
export function seasonFor(date: Date): Season {
  const y = date.getUTCFullYear();
  const q = Math.floor(date.getUTCMonth() / 3);
  return {
    id: `${y}-Q${q + 1}`,
    startsAt: new Date(Date.UTC(y, q * 3, 1)).toISOString(),
    endsAt: new Date(Date.UTC(y, q * 3 + 3, 1)).toISOString(),
  };
}

export function inSeason(s: Session, season: Season): boolean {
  return s.endedAt >= season.startsAt && s.endedAt < season.endsAt;
}

// ---- Longest profitable streak & head-to-head ------------------------------

export function longestProfitableStreak(sessions: readonly Session[]): number {
  let best = 0;
  let cur = 0;
  for (const s of [...sessions].sort((a, b) => (a.endedAt < b.endedAt ? -1 : 1))) {
    cur = netOf(s) > 0 ? cur + 1 : 0;
    best = Math.max(best, cur);
  }
  return best;
}

export interface HeadToHead {
  sharedGames: number;
  sharedHours: number;
  a: { userId: string; netCents: Cents; wins: number };
  b: { userId: string; netCents: Cents; wins: number };
  /** Who finished ahead more often in shared games. */
  leader?: string;
}

/** Me vs one friend, only in verified games we both played. */
export function headToHead(aId: string, aSessions: readonly Session[], bId: string, bSessions: readonly Session[]): HeadToHead {
  const bByGame = new Map(bSessions.filter((s) => s.verified && s.gameId).map((s) => [s.gameId!, s]));
  let aNet = 0;
  let bNet = 0;
  let aWins = 0;
  let bWins = 0;
  let shared = 0;
  let hours = 0;
  for (const sa of aSessions) {
    const sb = sa.verified && sa.gameId ? bByGame.get(sa.gameId) : undefined;
    if (!sb) continue;
    shared++;
    hours += Math.min(hoursOf(sa), hoursOf(sb));
    aNet += netOf(sa);
    bNet += netOf(sb);
    if (netOf(sa) > netOf(sb)) aWins++;
    else if (netOf(sb) > netOf(sa)) bWins++;
  }
  return {
    sharedGames: shared,
    sharedHours: hours,
    a: { userId: aId, netCents: aNet, wins: aWins },
    b: { userId: bId, netCents: bNet, wins: bWins },
    leader: aWins > bWins ? aId : bWins > aWins ? bId : undefined,
  };
}

/** Rivalry suggestion: the friend you've shared the most verified games with. */
export function suggestRival(mySessions: readonly Session[], friends: Record<string, readonly Session[]>): string | undefined {
  const myGames = new Set(mySessions.filter((s) => s.verified && s.gameId).map((s) => s.gameId));
  let best: string | undefined;
  let bestCount = 0;
  for (const [friendId, sessions] of Object.entries(friends).sort(([a], [b]) => (a < b ? -1 : 1))) {
    const count = sessions.filter((s) => s.verified && s.gameId && myGames.has(s.gameId)).length;
    if (count > bestCount) {
      best = friendId;
      bestCount = count;
    }
  }
  return best;
}
