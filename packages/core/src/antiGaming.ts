/**
 * Basic anti-gaming checks. Flagged games are held from leaderboards and shown
 * to room admins; nothing is deleted or blocked automatically.
 */
import type { Cents } from "./money";

export interface GameSummaryForFlags {
  gameId: string;
  roomId: string;
  endedAt: string;
  startedAt: string;
  /** Registered players only, with their net result. */
  nets: { playerId: string; netCents: Cents }[];
  verifiedAt?: string;
  /** Latest ledger edit time (if any edit happened after verification, flag it). */
  lastLedgerChangeAt?: string;
}

export type FlagReason = "one_way_flow" | "impossible_duration" | "edited_after_verification";

export interface GameFlag {
  gameId: string;
  roomId: string;
  reason: FlagReason;
  detail: string;
}

export interface FlagRules {
  /** Only small tables are suspicious for one-way flow. */
  maxPlayersForFlowCheck: number;
  /** Look at this many recent games per room. */
  window: number;
  /** Flag when the same winner and loser repeat in at least this many games of the window. */
  minRepeats: number;
  maxHours: number;
  minMinutes: number;
}

export const DEFAULT_FLAG_RULES: FlagRules = {
  maxPlayersForFlowCheck: 4,
  window: 8,
  minRepeats: 4,
  maxHours: 16,
  minMinutes: 10,
};

export function detectFlags(games: readonly GameSummaryForFlags[], rules: FlagRules = DEFAULT_FLAG_RULES): GameFlag[] {
  const flags: GameFlag[] = [];

  for (const g of games) {
    const hours = (Date.parse(g.endedAt) - Date.parse(g.startedAt)) / 3_600_000;
    if (hours > rules.maxHours || hours * 60 < rules.minMinutes) {
      flags.push({ gameId: g.gameId, roomId: g.roomId, reason: "impossible_duration", detail: `${hours.toFixed(1)} h` });
    }
    if (g.verifiedAt && g.lastLedgerChangeAt && g.lastLedgerChangeAt > g.verifiedAt) {
      flags.push({ gameId: g.gameId, roomId: g.roomId, reason: "edited_after_verification", detail: "Ledger changed after verification" });
    }
  }

  // One-way money flow: in small games, the same player keeps losing to the same player.
  const byRoom = new Map<string, GameSummaryForFlags[]>();
  for (const g of games) byRoom.set(g.roomId, [...(byRoom.get(g.roomId) ?? []), g]);

  for (const [roomId, roomGames] of byRoom) {
    const recent = [...roomGames]
      .filter((g) => g.nets.length <= rules.maxPlayersForFlowCheck)
      .sort((a, b) => (a.endedAt < b.endedAt ? 1 : -1))
      .slice(0, rules.window);
    const pairCounts = new Map<string, string[]>();
    for (const g of recent) {
      const sorted = [...g.nets].sort((a, b) => b.netCents - a.netCents);
      const winner = sorted[0];
      const loser = sorted[sorted.length - 1];
      if (!winner || !loser || winner.netCents <= 0 || loser.netCents >= 0) continue;
      const key = `${loser.playerId}->${winner.playerId}`;
      pairCounts.set(key, [...(pairCounts.get(key) ?? []), g.gameId]);
    }
    for (const [pair, gameIds] of pairCounts) {
      if (gameIds.length >= rules.minRepeats) {
        for (const gameId of gameIds) {
          flags.push({ gameId, roomId, reason: "one_way_flow", detail: `${pair} in ${gameIds.length} of last ${recent.length} small games` });
        }
      }
    }
  }
  return flags;
}
