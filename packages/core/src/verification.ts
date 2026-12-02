/**
 * Game verification. Only VERIFIED games count toward public scores and
 * leaderboards. A game is verified when:
 *  - at least 3 registered (non-guest) players took part,
 *  - every registered player confirmed their numbers AFTER their last ledger change,
 *  - the ledger balances to the cent and every player has a cash-out,
 *  - duration and amounts pass sanity checks.
 */
import { checkBalance, effectiveEntries, playerTotals, type LedgerEntry } from "./ledger";
import type { Cents } from "./money";

export interface GamePlayer {
  playerId: string;
  isGuest: boolean;
  joinedAt: string;
  leftAt?: string;
}

export interface GameForVerification {
  startedAt: string;
  endedAt?: string;
  defaultBuyInCents: Cents;
  players: GamePlayer[];
  entries: LedgerEntry[];
  /** playerId -> ISO time they tapped Confirm */
  confirmations: Record<string, string>;
}

export interface VerificationRules {
  minRegisteredPlayers: number;
  minDurationMinutes: number;
  maxDurationHours: number;
  /** A single entry above this multiple of the default buy-in is suspicious. */
  maxEntryVsDefaultBuyIn: number;
}

export const DEFAULT_VERIFICATION_RULES: VerificationRules = {
  minRegisteredPlayers: 3,
  minDurationMinutes: 20,
  maxDurationHours: 16,
  maxEntryVsDefaultBuyIn: 25,
};

export type VerificationIssueCode =
  | "not_ended"
  | "too_few_registered_players"
  | "unconfirmed_players"
  | "stale_confirmation"
  | "unbalanced"
  | "missing_cash_out"
  | "duration_too_short"
  | "duration_too_long"
  | "player_time_outside_game"
  | "entry_too_large";

export interface VerificationIssue {
  code: VerificationIssueCode;
  message: string;
  playerIds?: string[];
}

export interface VerificationResult {
  verified: boolean;
  issues: VerificationIssue[];
}

const minutesBetween = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 60000;

export function verifyGame(
  game: GameForVerification,
  rules: VerificationRules = DEFAULT_VERIFICATION_RULES,
): VerificationResult {
  const issues: VerificationIssue[] = [];
  const ids = game.players.map((p) => p.playerId);
  const registered = game.players.filter((p) => !p.isGuest).map((p) => p.playerId);

  if (!game.endedAt) issues.push({ code: "not_ended", message: "The game hasn't ended yet." });

  if (registered.length < rules.minRegisteredPlayers) {
    issues.push({
      code: "too_few_registered_players",
      message: `Needs at least ${rules.minRegisteredPlayers} players with accounts (has ${registered.length}).`,
    });
  }

  const unconfirmed = registered.filter((id) => !game.confirmations[id]);
  if (unconfirmed.length) {
    issues.push({ code: "unconfirmed_players", message: "Some players haven't confirmed yet.", playerIds: unconfirmed });
  }

  // A confirmation only counts if it's newer than that player's latest ledger row.
  const stale = registered.filter((id) => {
    const at = game.confirmations[id];
    if (!at) return false;
    const last = game.entries.filter((e) => e.playerId === id).reduce((m, e) => (e.createdAt > m ? e.createdAt : m), "");
    return last > at;
  });
  if (stale.length) {
    issues.push({
      code: "stale_confirmation",
      message: "Numbers changed after these players confirmed. They need to confirm again.",
      playerIds: stale,
    });
  }

  const balance = checkBalance(playerTotals(game.entries, ids));
  if (!balance.balanced) {
    issues.push({ code: "unbalanced", message: `Cash-outs and buy-ins are off by ${Math.abs(balance.gapCents)} cents.` });
  }
  if (balance.missingCashOuts.length) {
    issues.push({ code: "missing_cash_out", message: "Some players have no cash-out.", playerIds: balance.missingCashOuts });
  }

  if (game.endedAt) {
    const mins = minutesBetween(game.startedAt, game.endedAt);
    if (mins < rules.minDurationMinutes) {
      issues.push({ code: "duration_too_short", message: `Game lasted only ${Math.round(mins)} minutes.` });
    }
    if (mins > rules.maxDurationHours * 60) {
      issues.push({ code: "duration_too_long", message: `Game lasted over ${rules.maxDurationHours} hours.` });
    }
    const outside = game.players
      .filter((p) => p.joinedAt < game.startedAt || (p.leftAt ?? game.endedAt!) > game.endedAt! || (p.leftAt && p.leftAt < p.joinedAt))
      .map((p) => p.playerId);
    if (outside.length) {
      issues.push({ code: "player_time_outside_game", message: "Join/leave times fall outside the game.", playerIds: outside });
    }
  }

  const cap = game.defaultBuyInCents * rules.maxEntryVsDefaultBuyIn;
  const huge = effectiveEntries(game.entries).filter((e) => e.kind !== "adjustment" && cap > 0 && e.amountCents > cap);
  if (huge.length) {
    issues.push({
      code: "entry_too_large",
      message: `An entry is more than ${rules.maxEntryVsDefaultBuyIn}x the default buy-in.`,
      playerIds: [...new Set(huge.map((e) => e.playerId))],
    });
  }

  return { verified: issues.length === 0, issues };
}

/** Hours a player was at the table (late joins / early leaves count per person). */
export function playerHours(p: GamePlayer, gameEndedAt: string): number {
  return Math.max(0, minutesBetween(p.joinedAt, p.leftAt ?? gameEndedAt) / 60);
}
