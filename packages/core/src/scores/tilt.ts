/**
 * Tilt Risk (low / medium / high). Looks for chasing patterns. High risk shows a
 * calm nudge and responsible-play options. It NEVER blocks the ledger.
 */
import { hoursOf, netOf, type CheckIn, type Session } from "../stats";
import { SCORE_CONFIG } from "./config";

export type TiltLevel = "low" | "medium" | "high";

export interface TiltRisk {
  level: TiltLevel;
  points: number;
  factors: string[];
  /** Calm message for the UI. Never "you're due", never "win it back". */
  message: string;
}

export interface TiltInput {
  now: Date;
  /** Sessions already finished, any order. */
  history: readonly Session[];
  /** The current / about-to-start session, if any. */
  current?: { startedAt: string; buyIns: number; checkIn?: CheckIn };
  weeklyLossLimitCents?: number;
}

const MESSAGES: Record<TiltLevel, string> = {
  low: "You look settled. Enjoy the game.",
  medium: "A few signs of a tough stretch. Worth a quick check-in with yourself.",
  high: "This looks like a good moment for a break. You can set a limit or take time off from the Responsible play screen.",
};

export function computeTiltRisk(input: TiltInput, cfg = SCORE_CONFIG.tilt): TiltRisk {
  const factors: { pts: number; text: string }[] = [];
  const cur = input.current;

  if (cur) {
    if (cur.buyIns - 1 >= cfg.rebuysHigh) factors.push({ pts: 2, text: `${cur.buyIns - 1} rebuys this session` });
    const h = (input.now.getTime() - Date.parse(cur.startedAt)) / 3_600_000;
    if (h > cfg.longSessionHours) factors.push({ pts: 2, text: `Playing for over ${cfg.longSessionHours} hours` });
    const ci = cur.checkIn;
    if (ci?.sleepHours !== undefined && ci.sleepHours < cfg.lowSleepHours) factors.push({ pts: 1, text: "Low sleep last night" });
    if (ci?.drinksPlanned !== undefined && ci.drinksPlanned >= cfg.manyDrinks) factors.push({ pts: 1, text: `${ci.drinksPlanned}+ drinks planned` });
    if (ci?.mood !== undefined && ci.mood <= cfg.lowMood) factors.push({ pts: 1, text: "Low mood at check-in" });
  }

  const sorted = [...input.history].sort((a, b) => (a.endedAt < b.endedAt ? 1 : -1));
  const last = sorted[0];
  if (last) {
    const buyIn = last.boughtInCents / Math.max(1, last.buyIns);
    const sinceH = ((cur ? Date.parse(cur.startedAt) : input.now.getTime()) - Date.parse(last.endedAt)) / 3_600_000;
    if (buyIn > 0 && -netOf(last) >= cfg.bigLossBuyIns * buyIn && sinceH >= 0 && sinceH < cfg.soonAfterLossHours) {
      factors.push({ pts: 2, text: "Starting again soon after a big loss" });
    }
    if (!cur && hoursOf(last) > cfg.longSessionHours) factors.push({ pts: 1, text: "Last session ran long" });
  }

  if (input.weeklyLossLimitCents) {
    const weekAgo = input.now.getTime() - 7 * 86_400_000;
    const weekNet = input.history.filter((s) => Date.parse(s.endedAt) >= weekAgo).reduce((a, s) => a + netOf(s), 0);
    if (-weekNet > input.weeklyLossLimitCents) factors.push({ pts: 3, text: "Over your weekly loss limit" });
  }

  const points = factors.reduce((a, f) => a + f.pts, 0);
  const level: TiltLevel = points >= cfg.highAt ? "high" : points >= cfg.mediumAt ? "medium" : "low";
  return { level, points, factors: factors.map((f) => f.text), message: MESSAGES[level] };
}
