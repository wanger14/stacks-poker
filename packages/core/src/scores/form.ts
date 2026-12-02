/**
 * Form (0-100%): how your last ~5 verified sessions compare with your own
 * earlier baseline. Green / yellow / red, always with a text label too.
 */
import { bbOf, hoursOf, mean, netOf, stdev, type Session } from "../stats";
import { SCORE_CONFIG } from "./config";
import { squash } from "./edge";

export type FormState = "green" | "yellow" | "red";

export type Form =
  | { status: "calibrating"; message: string }
  | { status: "ready"; percent: number; state: FormState; label: string; reason: string };

/** Per-session performance: bb/hr when stakes are known, else ROI. */
function perf(s: Session): number {
  const h = Math.max(0.25, hoursOf(s));
  const bb = bbOf(s);
  if (bb !== undefined) return bb / h;
  return s.boughtInCents > 0 ? netOf(s) / s.boughtInCents : 0;
}

export function computeForm(sessions: readonly Session[], cfg = SCORE_CONFIG.form): Form {
  const sorted = sessions.filter((s) => s.verified).sort((a, b) => (a.endedAt < b.endedAt ? -1 : 1));
  const recent = sorted.slice(-cfg.recentSessions);
  const baseline = sorted.slice(0, -cfg.recentSessions);
  if (recent.length < cfg.minRecent || baseline.length < cfg.minBaseline) {
    return { status: "calibrating", message: `Form needs ${cfg.recentSessions + cfg.minBaseline} verified sessions (you have ${sorted.length}).` };
  }
  const base = baseline.map(perf);
  const spread = stdev(base) || Math.abs(mean(base)) || 1;
  const z = (mean(recent.map(perf)) - mean(base)) / spread;
  const percent = Math.round(squash(z, 1));
  const state: FormState = percent >= cfg.greenAt ? "green" : percent >= cfg.yellowAt ? "yellow" : "red";
  const label = state === "green" ? "In form" : state === "yellow" ? "Steady" : "Off form";
  const reason =
    z > 0.2
      ? `Your last ${recent.length} sessions are running above your usual level.`
      : z < -0.2
        ? `Your last ${recent.length} sessions are running below your usual level. Short-term swings are normal in poker.`
        : `Your last ${recent.length} sessions are close to your usual level.`;
  return { status: "ready", percent, state, label, reason };
}
