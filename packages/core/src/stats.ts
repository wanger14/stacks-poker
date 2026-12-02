/**
 * Personal stats from a player's sessions. A "session" is one player's result
 * in one game (or a manual casino/online entry).
 */
import { sumCents, type Cents, type CurrencyCode } from "./money";

export interface SessionPlan {
  maxBuyIns?: number;
  plannedEndAt?: string;
}

export interface CheckIn {
  sleepHours?: number;
  drinksPlanned?: number;
  mood?: number; // 1-5
  focus?: number; // 1-5
}

export interface Session {
  id: string;
  playerId: string;
  roomId?: string;
  gameId?: string;
  startedAt: string; // this player's join time
  endedAt: string; // this player's leave time
  currency: CurrencyCode;
  boughtInCents: Cents;
  cashedOutCents: Cents; // includes adjustments
  buyIns: number; // 1 + rebuys
  /** Big blind in cents, if stakes are known. */
  bigBlindCents?: number;
  verified: boolean;
  source: "game" | "manual";
  plan?: SessionPlan;
  checkIn?: CheckIn;
  /** Hours from game end until this player confirmed the ledger. */
  confirmDelayHours?: number;
}

export const netOf = (s: Session): Cents => s.cashedOutCents - s.boughtInCents;
export const hoursOf = (s: Session): number => Math.max(0, (Date.parse(s.endedAt) - Date.parse(s.startedAt)) / 3_600_000);
export const bbOf = (s: Session): number | undefined => (s.bigBlindCents ? netOf(s) / s.bigBlindCents : undefined);

export interface StatsFilter {
  roomId?: string;
  from?: string;
  to?: string;
  bigBlindCents?: number;
  verifiedOnly?: boolean;
  includeManual?: boolean;
}

export function filterSessions(sessions: readonly Session[], f: StatsFilter = {}): Session[] {
  return sessions.filter(
    (s) =>
      (!f.roomId || s.roomId === f.roomId) &&
      (!f.from || s.startedAt >= f.from) &&
      (!f.to || s.startedAt <= f.to) &&
      (!f.bigBlindCents || s.bigBlindCents === f.bigBlindCents) &&
      (!f.verifiedOnly || s.verified) &&
      (f.includeManual !== false || s.source !== "manual"),
  );
}

export function mean(xs: readonly number[]): number {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
}

/** Sample standard deviation. */
export function stdev(xs: readonly number[]): number {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1));
}

export interface PersonalStats {
  sessions: number;
  hours: number;
  netCents: Cents;
  boughtInCents: Cents;
  avgSessionHours: number;
  /** cents per hour (rounded) */
  centsPerHour: number;
  /** big blinds per hour, only over sessions with stakes; undefined if none */
  bbPerHour?: number;
  winRate: number; // 0..1
  roi: number; // net / bought in
  avgBuyInCents: Cents;
  avgRebuys: number;
  biggestWinCents: Cents;
  biggestLossCents: Cents;
  longestWinStreak: number;
  longestLossStreak: number;
  currentStreak: number; // +n winning, -n losing
  /** standard deviation of session results, in cents */
  volatilityCents: number;
}

export function streaks(nets: readonly number[]): { longestWin: number; longestLoss: number; current: number } {
  let longestWin = 0;
  let longestLoss = 0;
  let current = 0;
  for (const n of nets) {
    if (n > 0) current = current > 0 ? current + 1 : 1;
    else if (n < 0) current = current < 0 ? current - 1 : -1;
    else current = 0;
    longestWin = Math.max(longestWin, current);
    longestLoss = Math.max(longestLoss, -current);
  }
  return { longestWin, longestLoss, current };
}

export function computeStats(sessionsIn: readonly Session[]): PersonalStats {
  const sessions = [...sessionsIn].sort((a, b) => (a.startedAt < b.startedAt ? -1 : 1));
  const nets = sessions.map(netOf);
  const hours = sessions.reduce((a, s) => a + hoursOf(s), 0);
  const netCents = sumCents(nets);
  const boughtInCents = sumCents(sessions.map((s) => s.boughtInCents));
  const staked = sessions.filter((s) => s.bigBlindCents);
  const stakedHours = staked.reduce((a, s) => a + hoursOf(s), 0);
  const stakedBb = staked.reduce((a, s) => a + (bbOf(s) ?? 0), 0);
  const st = streaks(nets);
  return {
    sessions: sessions.length,
    hours,
    netCents,
    boughtInCents,
    avgSessionHours: sessions.length ? hours / sessions.length : 0,
    centsPerHour: hours > 0 ? Math.round(netCents / hours) : 0,
    bbPerHour: stakedHours > 0 ? stakedBb / stakedHours : undefined,
    winRate: sessions.length ? nets.filter((n) => n > 0).length / sessions.length : 0,
    roi: boughtInCents > 0 ? netCents / boughtInCents : 0,
    avgBuyInCents: sessions.length ? Math.round(boughtInCents / sessions.length) : 0,
    avgRebuys: mean(sessions.map((s) => s.buyIns - 1)),
    biggestWinCents: Math.max(0, ...nets),
    biggestLossCents: Math.min(0, ...nets),
    longestWinStreak: st.longestWin,
    longestLossStreak: st.longestLoss,
    currentStreak: st.current,
    volatilityCents: Math.round(stdev(nets)),
  };
}

/** Cumulative P/L points for a chart. */
export function cumulativeSeries(sessions: readonly Session[]): { at: string; cumulativeCents: Cents }[] {
  let running = 0;
  return [...sessions]
    .sort((a, b) => (a.startedAt < b.startedAt ? -1 : 1))
    .map((s) => ({ at: s.startedAt, cumulativeCents: (running += netOf(s)) }));
}

/** Net per month, keyed "YYYY-MM" (UTC). */
export function monthlyNet(sessions: readonly Session[]): { month: string; netCents: Cents }[] {
  const m = new Map<string, Cents>();
  for (const s of sessions) {
    const key = s.startedAt.slice(0, 7);
    m.set(key, (m.get(key) ?? 0) + netOf(s));
  }
  return [...m.entries()].sort().map(([month, netCents]) => ({ month, netCents }));
}

/** CSV export of sessions (amounts as decimal strings, computed from integer cents). */
export function sessionsToCsv(sessions: readonly Session[]): string {
  const dec = (c: Cents) => `${c < 0 ? "-" : ""}${Math.floor(Math.abs(c) / 100)}.${String(Math.abs(c) % 100).padStart(2, "0")}`;
  const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const header = "date,room,source,verified,currency,hours,bought_in,cashed_out,net,buy_ins,big_blind";
  const rows = sessions.map((s) =>
    [
      s.startedAt,
      s.roomId ?? "",
      s.source,
      String(s.verified),
      s.currency,
      hoursOf(s).toFixed(2),
      dec(s.boughtInCents),
      dec(s.cashedOutCents),
      dec(netOf(s)),
      String(s.buyIns),
      s.bigBlindCents ? dec(s.bigBlindCents) : "",
    ]
      .map(esc)
      .join(","),
  );
  return [header, ...rows].join("\n");
}
