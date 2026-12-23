/**
 * Edge Score (0-100): a rolling 90-day score from verified sessions.
 * Every component returns a 0-100 value plus a plain-English reason so the app
 * can show "Why is my score 72?".
 */
import { bbOf, hoursOf, mean, netOf, stdev, type Session } from "../stats";
import { median } from "../settlement";
import { SCORE_CONFIG } from "./config";

export type EdgeComponentKey = "results" | "consistency" | "discipline" | "activity" | "reliability";

export interface ScoreComponent {
  key: EdgeComponentKey;
  label: string;
  weight: number;
  value: number; // 0-100
  /** weight * value, i.e. points contributed to the total */
  points: number;
  reason: string;
}

export type EdgeScore =
  | { status: "calibrating"; sessions: number; hours: number; needSessions: number; needHours: number; message: string }
  | { status: "ready"; score: number; components: ScoreComponent[]; usesRoi: boolean; sessions: number; hours: number };

export interface EdgeContext {
  now: Date;
  /** Average bb/hr (or ROI if no stakes) of the player's league / room. Default 0. */
  leagueBbPerHour?: number;
  leagueRoi?: number;
  /** Player's own shrunk bb/hr (or ROI) from the PREVIOUS window, for "vs own history". */
  previousWindowValue?: number;
  /** Player's typical rebuys per session across all history (baseline). */
  rebuyBaseline?: number;
  /** Hours from game end until this player paid each debt they owed. */
  payDelaysHours?: number[];
  config?: typeof SCORE_CONFIG.edge;
}

export const clamp = (x: number, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, x));
const r1 = (x: number) => Math.round(x * 10) / 10;

/** Maps any real number to 0-100 with 0 -> 50. */
export const squash = (x: number, scale: number) => 50 + 50 * Math.tanh(x / scale);

/** Simple Bayesian shrinkage toward zero: low-hours results are pulled toward 0. */
export function shrink(observedRate: number, hours: number, priorHours: number): number {
  return hours <= 0 ? 0 : (observedRate * hours) / (hours + priorHours);
}

export function edgeWindow(sessions: readonly Session[], now: Date, days: number): Session[] {
  const from = now.getTime() - days * 86_400_000;
  return sessions.filter((s) => s.verified && Date.parse(s.endedAt) >= from && Date.parse(s.endedAt) <= now.getTime());
}

/** The value fed to results quality: shrunk bb/hr, or shrunk ROI if stakes are missing. */
export function resultsRate(window: readonly Session[], priorHours: number): { value: number; usesRoi: boolean; raw: number } {
  const hours = window.reduce((a, s) => a + hoursOf(s), 0);
  const allStaked = window.length > 0 && window.every((s) => s.bigBlindCents);
  if (allStaked) {
    const raw = hours > 0 ? window.reduce((a, s) => a + (bbOf(s) ?? 0), 0) / hours : 0;
    return { value: shrink(raw, hours, priorHours), usesRoi: false, raw };
  }
  const bought = window.reduce((a, s) => a + s.boughtInCents, 0);
  const raw = bought > 0 ? window.reduce((a, s) => a + netOf(s), 0) / bought : 0;
  return { value: shrink(raw, hours, priorHours), usesRoi: true, raw };
}

export function computeEdgeScore(allSessions: readonly Session[], ctx: EdgeContext): EdgeScore {
  const cfg = ctx.config ?? SCORE_CONFIG.edge;
  const w = edgeWindow(allSessions, ctx.now, cfg.windowDays);
  const hours = w.reduce((a, s) => a + hoursOf(s), 0);

  if (w.length < cfg.minSessions && hours < cfg.minHours) {
    return {
      status: "calibrating",
      sessions: w.length,
      hours: r1(hours),
      needSessions: cfg.minSessions,
      needHours: cfg.minHours,
      message: `Calibrating: ${w.length}/${cfg.minSessions} verified sessions or ${r1(hours)}/${cfg.minHours} hours in the last ${cfg.windowDays} days.`,
    };
  }

  // 1. Results quality
  const rr = resultsRate(w, cfg.results.priorHours);
  const scale = rr.usesRoi ? cfg.results.roiScale : cfg.results.bbPerHourScale;
  const league = (rr.usesRoi ? ctx.leagueRoi : ctx.leagueBbPerHour) ?? 0;
  const vsLeague = squash(rr.value - league, scale);
  const vsSelf = ctx.previousWindowValue === undefined ? 50 : squash(rr.value - ctx.previousWindowValue, scale);
  const results = clamp(cfg.results.leagueShare * vsLeague + (1 - cfg.results.leagueShare) * vsSelf);
  const unit = rr.usesRoi ? `${Math.round(rr.raw * 100)}% ROI` : `${r1(rr.raw)} bb/hr`;
  const resultsReason =
    `You're at ${unit} over ${r1(hours)} h` +
    (hours < cfg.results.priorHours * 2 ? " (pulled toward zero because the sample is still small)" : "") +
    `. ${vsLeague >= 55 ? "Above" : vsLeague <= 45 ? "Below" : "Close to"} your league average` +
    (ctx.previousWindowValue === undefined ? "." : `, and ${vsSelf >= 50 ? "up" : "down"} on your previous 90 days.`);

  // 2. Consistency
  const nets = w.map(netOf);
  const wins = nets.filter((n) => n > 0).length;
  const winRate = wins / w.length;
  // Small samples are pulled toward 50% (Laplace rule), so 1 win from 1 session isn't "100% consistent".
  const shrunkWinRate = (wins + 1) / (w.length + 2);
  const avgBuyIn = mean(w.map((s) => s.boughtInCents / Math.max(1, s.buyIns))) || 1;
  const volBuyIns = stdev(nets) / avgBuyIn;
  const enoughForVol = w.length >= 3;
  const volScore = enoughForVol ? 100 * Math.pow(0.5, volBuyIns / cfg.consistency.volatilityHalfLifeBuyIns) : 50;
  const consistency = clamp(cfg.consistency.winRateShare * shrunkWinRate * 100 + (1 - cfg.consistency.winRateShare) * volScore);
  const consistencyReason =
    `Profitable in ${Math.round(winRate * 100)}% of ${w.length} sessions` +
    (enoughForVol ? `; your results swing by about ${r1(volBuyIns)} buy-ins from night to night.` : ". Swings are measured once you have 3+ sessions.");

  // 3. Discipline
  const baseline = Math.max(1, ctx.rebuyBaseline ?? 1);
  let checks = 0;
  let kept = 0;
  for (const s of w) {
    if (s.plan?.maxBuyIns) {
      checks++;
      if (s.buyIns <= s.plan.maxBuyIns) kept++;
    }
    if (s.plan?.plannedEndAt) {
      checks++;
      if (Date.parse(s.endedAt) <= Date.parse(s.plan.plannedEndAt) + cfg.discipline.planGraceMinutes * 60_000) kept++;
    }
  }
  const rebuyControl = (w.filter((s) => s.buyIns - 1 <= baseline).length / w.length) * 100;
  const planScore = checks ? (kept / checks) * 100 : undefined;
  const discipline = clamp(
    planScore === undefined ? rebuyControl : cfg.discipline.planShare * planScore + (1 - cfg.discipline.planShare) * rebuyControl,
  );
  const disciplineReason =
    (checks
      ? `You kept ${kept} of ${checks} pre-game plans (buy-in limit and end time). `
      : "No pre-game check-ins yet, so this is based on rebuys only. ") +
    `${Math.round(rebuyControl)}% of sessions stayed at or under your usual ${baseline} rebuy${baseline === 1 ? "" : "s"}.`;

  // 4. Activity (capped: grinding isn't rewarded)
  const activity = clamp((Math.min(hours, cfg.activity.capHours) / cfg.activity.capHours) * 100);
  const activityReason =
    hours >= cfg.activity.capHours
      ? `${r1(hours)} h played. Full credit starts at ${cfg.activity.capHours} h; extra hours don't add points.`
      : `${r1(hours)} of ${cfg.activity.capHours} h for full credit in the last ${cfg.windowDays} days.`;

  // 5. Reliability
  const rc = cfg.reliability;
  const lin = (x: number, full: number, zero: number) => clamp(((zero - x) / (zero - full)) * 100);
  const payMed = median(ctx.payDelaysHours ?? []);
  const confMed = median(w.map((s) => s.confirmDelayHours).filter((x): x is number => x !== undefined));
  const parts: number[] = [];
  if (payMed !== undefined) parts.push(lin(payMed, rc.payFullCreditHours, rc.payZeroCreditHours));
  if (confMed !== undefined) parts.push(lin(confMed, rc.confirmFullCreditHours, rc.confirmZeroCreditHours));
  const reliability = parts.length ? mean(parts) : rc.neutral;
  const reliabilityReason = parts.length
    ? [payMed !== undefined && `you usually pay within ${fmtHours(payMed)}`, confMed !== undefined && `confirm ledgers within ${fmtHours(confMed)}`]
        .filter(Boolean)
        .join(" and ")
        .replace(/^./, (c) => c.toUpperCase()) + "."
    : "No settlement history yet, so this starts at a neutral value.";

  const values: Record<EdgeComponentKey, [string, number, string]> = {
    results: ["Results quality", results, resultsReason],
    consistency: ["Consistency", consistency, consistencyReason],
    discipline: ["Discipline", discipline, disciplineReason],
    activity: ["Activity", activity, activityReason],
    reliability: ["Reliability", reliability, reliabilityReason],
  };
  const components = (Object.keys(cfg.weights) as EdgeComponentKey[]).map((key) => {
    const [label, value, reason] = values[key];
    const weight = cfg.weights[key];
    return { key, label, weight, value: Math.round(value), points: r1(weight * value), reason };
  });
  const score = Math.round(components.reduce((a, c) => a + c.weight * values[c.key][1], 0));
  return { status: "ready", score: clamp(score), components, usesRoi: rr.usesRoi, sessions: w.length, hours: r1(hours) };
}

function fmtHours(h: number): string {
  return h < 48 ? `${Math.round(h)} h` : `${Math.round(h / 24)} days`;
}
