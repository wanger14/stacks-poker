/**
 * Deterministic demo data: you + 12 friends, 3 rooms, ~6 months of games.
 * Includes unverified games, a discrepancy, a guest and late joins.
 * Used by the app's demo mode and the Supabase seed script (same seed = same data).
 */
import type { Cents } from "./money";
import type { Session } from "./stats";

export interface DemoPlayer {
  id: string;
  name: string;
  skill: number; // hidden, drives results
  discipline: number; // 0..1, chance of keeping plans
}
export interface DemoRoom {
  id: string;
  name: string;
  smallBlindCents: number;
  bigBlindCents: number;
  defaultBuyInCents: Cents;
  memberIds: string[];
  dayOfWeek: number;
}
export interface DemoGamePlayer {
  playerId: string;
  isGuest: boolean;
  joinedAt: string;
  leftAt: string;
  boughtInCents: Cents;
  cashedOutCents: Cents;
  buyIns: number;
  plan?: { maxBuyIns: number; plannedEndAt: string };
  confirmDelayHours?: number;
}
export interface DemoGame {
  id: string;
  roomId: string;
  startedAt: string;
  endedAt: string;
  verified: boolean;
  /** Why it isn't verified (for demoing the UI). */
  unverifiedReason?: "unconfirmed" | "discrepancy" | "too_few_registered";
  players: DemoGamePlayer[];
}
export interface DemoData {
  me: string;
  players: DemoPlayer[];
  rooms: DemoRoom[];
  games: DemoGame[];
}

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NAMES = ["You", "Maya", "Leo", "Sam", "Priya", "Jordan", "Aisha", "Ben", "Chloe", "Dev", "Emma", "Felix", "Grace"];

export function generateDemoData(now: Date, seed = 7): DemoData {
  const rand = rng(seed);
  const players: DemoPlayer[] = NAMES.map((name, i) => ({
    id: i === 0 ? "me" : name.toLowerCase(),
    name,
    skill: i === 0 ? 0.6 : (rand() - 0.5) * 2,
    discipline: i === 0 ? 0.75 : 0.4 + rand() * 0.55,
  }));
  const ids = players.map((p) => p.id);
  const rooms: DemoRoom[] = [
    { id: "room-tuesday", name: "Tuesday Night Felt", smallBlindCents: 25, bigBlindCents: 50, defaultBuyInCents: 4000, memberIds: ids.slice(0, 8), dayOfWeek: 2 },
    { id: "room-office", name: "Office Crew", smallBlindCents: 10, bigBlindCents: 25, defaultBuyInCents: 2000, memberIds: ["me", ...ids.slice(5, 11)], dayOfWeek: 5 },
    { id: "room-uni", name: "Uni Friends", smallBlindCents: 50, bigBlindCents: 100, defaultBuyInCents: 10000, memberIds: ["me", "maya", "leo", ...ids.slice(10)], dayOfWeek: 6 },
  ];

  const games: DemoGame[] = [];
  const start = now.getTime() - 182 * 86_400_000;
  let gameNo = 0;
  for (const room of rooms) {
    for (let day = start; day < now.getTime() - 86_400_000; day += 86_400_000) {
      const d = new Date(day);
      if (d.getUTCDay() !== room.dayOfWeek) continue;
      if (rand() < (room.id === "room-tuesday" ? 0.15 : 0.45)) continue; // skipped weeks
      gameNo++;
      const startedAt = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 1, 0); // 7-8pm in Canada
      const lengthH = 3 + Math.floor(rand() * 8) / 2; // 3-6.5h
      const endedAt = startedAt + lengthH * 3_600_000;
      const seats = room.memberIds.filter((id) => id === "me" || rand() < 0.75).slice(0, 9);
      const withGuest = gameNo % 9 === 0;
      const gps: DemoGamePlayer[] = [];
      const unit = 25; // chips are quarters
      for (const pid of [...seats, ...(withGuest ? ["guest-tony"] : [])]) {
        const p = players.find((x) => x.id === pid);
        const late = rand() < 0.15;
        const early = rand() < 0.15;
        const joined = startedAt + (late ? Math.floor(rand() * 4) * 15 * 60_000 : 0);
        const left = endedAt - (early ? Math.floor(rand() * 5) * 15 * 60_000 : 0);
        const maxBuyIns = 2 + (rand() < 0.3 ? 1 : 0);
        const tilty = rand() > (p?.discipline ?? 0.5);
        const buyIns = 1 + (rand() < 0.45 ? 1 : 0) + (tilty && rand() < 0.5 ? 1 + Math.floor(rand() * 2) : 0);
        const hasPlan = pid === "me" ? rand() < 0.8 : rand() < 0.3;
        gps.push({
          playerId: pid,
          isGuest: pid.startsWith("guest"),
          joinedAt: new Date(joined).toISOString(),
          leftAt: new Date(left).toISOString(),
          boughtInCents: buyIns * room.defaultBuyInCents,
          cashedOutCents: 0,
          buyIns,
          plan: hasPlan
            ? { maxBuyIns, plannedEndAt: new Date(left - (tilty ? 3_600_000 : -900_000)).toISOString() }
            : undefined,
          confirmDelayHours: pid.startsWith("guest") ? undefined : Math.round(rand() ** 2 * 48 * 10) / 10,
        });
      }
      // Distribute the pot by skill + luck, in whole chips, so the ledger balances exactly.
      const pot = gps.reduce((a, g) => a + g.boughtInCents, 0);
      const weights = gps.map((g) => {
        const skill = players.find((x) => x.id === g.playerId)?.skill ?? -0.3;
        return Math.max(0.01, Math.exp(skill * 0.35 + (rand() - 0.5) * 2.2)) * g.buyIns ** 0.6;
      });
      const wsum = weights.reduce((a, b) => a + b, 0);
      const units = pot / unit;
      let assigned = 0;
      gps.forEach((g, i) => {
        const u = i === gps.length - 1 ? units - assigned : Math.floor((weights[i]! / wsum) * units);
        assigned += u;
        g.cashedOutCents = u * unit;
      });
      const registered = gps.filter((g) => !g.isGuest).length;
      let unverifiedReason: DemoGame["unverifiedReason"];
      if (registered < 3) unverifiedReason = "too_few_registered";
      else if (gameNo === 5) unverifiedReason = "discrepancy";
      else if (rand() < 0.08 || endedAt > now.getTime() - 2 * 86_400_000) unverifiedReason = "unconfirmed";
      if (unverifiedReason === "discrepancy") gps[0]!.cashedOutCents += 500; // $5 more out than in
      games.push({
        id: `game-${String(gameNo).padStart(3, "0")}`,
        roomId: room.id,
        startedAt: new Date(startedAt).toISOString(),
        endedAt: new Date(endedAt).toISOString(),
        verified: !unverifiedReason,
        unverifiedReason,
        players: gps,
      });
    }
  }
  games.sort((a, b) => (a.startedAt < b.startedAt ? -1 : 1));
  return { me: "me", players, rooms, games };
}

/** One player's sessions from demo games. */
export function demoSessionsFor(data: DemoData, playerId: string): Session[] {
  return data.games.flatMap((g) => {
    const gp = g.players.find((p) => p.playerId === playerId);
    if (!gp) return [];
    const room = data.rooms.find((r) => r.id === g.roomId)!;
    return [
      {
        id: `${g.id}:${playerId}`,
        playerId,
        roomId: g.roomId,
        gameId: g.id,
        startedAt: gp.joinedAt,
        endedAt: gp.leftAt,
        currency: "CAD",
        boughtInCents: gp.boughtInCents,
        cashedOutCents: gp.cashedOutCents,
        buyIns: gp.buyIns,
        bigBlindCents: room.bigBlindCents,
        verified: g.verified,
        source: "game" as const,
        plan: gp.plan,
        confirmDelayHours: gp.confirmDelayHours,
      },
    ];
  });
}
