/**
 * Session Grade (A-F): mostly about how you played your plan, a little about
 * the result. Comes with the 2-3 reasons that moved the grade most.
 */
import { hoursOf, netOf, type Session } from "../stats";
import { SCORE_CONFIG } from "./config";

export type Grade = "A" | "B" | "C" | "D" | "F";

export interface SessionGrade {
  grade: Grade;
  points: number;
  reasons: string[];
}

const hrs = (h: number) => `${Math.round(h * 2) / 2} h`;

export function gradeSession(s: Session, opts: { rebuyBaseline?: number; cfg?: typeof SCORE_CONFIG.grade } = {}): SessionGrade {
  const cfg = opts.cfg ?? SCORE_CONFIG.grade;
  const baseline = Math.max(1, opts.rebuyBaseline ?? 1);
  const effects: { delta: number; text: string }[] = [];

  if (s.plan?.maxBuyIns) {
    if (s.buyIns <= s.plan.maxBuyIns) effects.push({ delta: 10, text: `Stuck to your ${s.plan.maxBuyIns}-buy-in limit` });
    else effects.push({ delta: -15, text: `Went ${s.buyIns - s.plan.maxBuyIns} buy-in${s.buyIns - s.plan.maxBuyIns > 1 ? "s" : ""} past your limit` });
  }
  if (s.plan?.plannedEndAt) {
    const overH = (Date.parse(s.endedAt) - Date.parse(s.plan.plannedEndAt)) / 3_600_000;
    if (overH <= 0.25) effects.push({ delta: 10, text: "Finished on time" });
    else if (overH > 0.5) effects.push({ delta: -10, text: `Played ${hrs(overH)} past your plan` });
  }
  const rebuys = s.buyIns - 1;
  if (rebuys >= 3) effects.push({ delta: -10, text: `${rebuys} rebuys in one session` });
  else if (rebuys <= baseline) effects.push({ delta: 5, text: rebuys === 0 ? "No rebuys needed" : "Rebuys within your usual range" });

  const net = netOf(s);
  const buyIn = s.boughtInCents / Math.max(1, s.buyIns);
  if (net > 0) effects.push({ delta: 10, text: "Booked a winning session" });
  else if (buyIn > 0 && -net > 2 * buyIn) effects.push({ delta: -5, text: "Lost more than 2 buy-ins" });

  if (s.confirmDelayHours !== undefined && s.confirmDelayHours <= 12) effects.push({ delta: 5, text: "Confirmed the ledger promptly" });
  if (hoursOf(s) > 5 && !s.plan?.plannedEndAt) effects.push({ delta: -5, text: `Long session (${hrs(hoursOf(s))}) with no planned end time` });

  const points = Math.max(0, Math.min(100, cfg.base + effects.reduce((a, e) => a + e.delta, 0)));
  const c = cfg.cutoffs;
  const grade: Grade = points >= c.A ? "A" : points >= c.B ? "B" : points >= c.C ? "C" : points >= c.D ? "D" : "F";
  const reasons = [...effects].sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)).slice(0, 3).map((e) => e.text);
  return { grade, points, reasons };
}
