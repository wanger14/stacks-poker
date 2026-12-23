import type { Session } from "../src";

let n = 0;
/** Build a session: `hours` long, ending `daysAgo` before NOW. */
export const NOW = new Date("2026-12-01T12:00:00Z");
export function session(p: Partial<Session> & { net?: number; hours?: number; daysAgo?: number } = {}): Session {
  const hours = p.hours ?? 4;
  const end = new Date(NOW.getTime() - (p.daysAgo ?? 1) * 86_400_000);
  const start = new Date(end.getTime() - hours * 3_600_000);
  const boughtIn = p.boughtInCents ?? 5000;
  return {
    id: p.id ?? `s${++n}`,
    playerId: p.playerId ?? "me",
    gameId: p.gameId ?? `g${n}`,
    startedAt: p.startedAt ?? start.toISOString(),
    endedAt: p.endedAt ?? end.toISOString(),
    currency: "CAD",
    boughtInCents: boughtIn,
    cashedOutCents: p.cashedOutCents ?? boughtIn + (p.net ?? 0),
    buyIns: p.buyIns ?? 1,
    bigBlindCents: "bigBlindCents" in p ? p.bigBlindCents : 50,
    verified: p.verified ?? true,
    source: p.source ?? "game",
    plan: p.plan,
    checkIn: p.checkIn,
    confirmDelayHours: p.confirmDelayHours,
    roomId: p.roomId ?? "r1",
  };
}
