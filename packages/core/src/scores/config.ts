/**
 * ALL score weights and thresholds live here. Tune these after the beta has a
 * few weeks of real games. Weights must sum to 1.
 */
export const SCORE_CONFIG = {
  edge: {
    windowDays: 90,
    minSessions: 5,
    minHours: 10,
    weights: {
      results: 0.35,
      consistency: 0.2,
      discipline: 0.25,
      activity: 0.1,
      reliability: 0.1,
    },
    results: {
      /** Shrinkage: we pretend you've also played this many hours at 0 bb/hr. */
      priorHours: 20,
      /** bb/hr above league average that maps to roughly 88/100. */
      bbPerHourScale: 10,
      /** Same idea for ROI when stakes are unknown (0.5 = +50% ROI). */
      roiScale: 0.5,
      /** Share of the results score that compares you with your league (rest = your own history). */
      leagueShare: 0.7,
    },
    consistency: {
      winRateShare: 0.5,
      /** Volatility measured in buy-ins; this many buy-ins of std dev halves the volatility score. */
      volatilityHalfLifeBuyIns: 1.4,
    },
    discipline: {
      planShare: 0.7,
      /** Grace period on planned end time. */
      planGraceMinutes: 15,
    },
    activity: {
      /** Hours in the window that earn full activity credit. More hours earn nothing extra. */
      capHours: 30,
    },
    reliability: {
      payFullCreditHours: 24,
      payZeroCreditHours: 14 * 24,
      confirmFullCreditHours: 12,
      confirmZeroCreditHours: 7 * 24,
      /** Used when there's no settlement history yet. */
      neutral: 75,
    },
  },
  form: {
    recentSessions: 5,
    minRecent: 3,
    minBaseline: 3,
    greenAt: 67,
    yellowAt: 34,
  },
  grade: {
    base: 65,
    cutoffs: { A: 90, B: 80, C: 70, D: 60 },
  },
  tilt: {
    rebuysHigh: 3,
    longSessionHours: 5,
    /** "Soon after a big loss": hours between sessions. */
    soonAfterLossHours: 12,
    /** A big loss, in buy-ins. */
    bigLossBuyIns: 2,
    lowSleepHours: 6,
    manyDrinks: 3,
    lowMood: 2,
    mediumAt: 2,
    highAt: 4,
  },
  bankroll: {
    greenBuyIns: 20,
    yellowBuyIns: 10,
  },
  tiers: [
    { name: "Diamond", min: 85 },
    { name: "Platinum", min: 75 },
    { name: "Gold", min: 65 },
    { name: "Silver", min: 50 },
    { name: "Bronze", min: 0 },
  ],
} as const;

export type ScoreConfig = typeof SCORE_CONFIG;
