/** Working name. Change it here (and in app.json) once you pick the real name. */
export const APP_NAME = "Stacks";

/**
 * Bank list for "Open my bank app". We do NOT hardcode URL schemes: none of these
 * banks publicly document one, so the button opens the share sheet / app store
 * listing until a scheme is verified on a real device (see docs/PLAN.md, Phase 5).
 */
export const BANKS = [
  "RBC", "TD", "Scotiabank", "BMO", "CIBC", "National Bank", "Desjardins",
  "Tangerine", "Simplii", "EQ Bank", "Wealthsimple", "KOHO", "Other",
] as const;
