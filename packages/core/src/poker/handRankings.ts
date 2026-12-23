/**
 * Hand rankings reference for the Learn tab (original wording).
 * Odds are the exact probability of being dealt each hand in 5 random cards
 * (2,598,960 possible hands), rounded.
 */
export interface HandRankingInfo {
  name: string;
  example: string[];
  description: string;
  /** Probability of being dealt it in 5 cards, as a percentage. */
  fiveCardOddsPercent: number;
  /** Roughly "1 in N" */
  oneIn: number;
}

export const HAND_RANKINGS: HandRankingInfo[] = [
  { name: "Royal flush", example: ["As", "Ks", "Qs", "Js", "Ts"], description: "Ten through ace, all one suit. The best hand there is.", fiveCardOddsPercent: 0.000154, oneIn: 649740 },
  { name: "Straight flush", example: ["9h", "8h", "7h", "6h", "5h"], description: "Five cards in a row, all one suit.", fiveCardOddsPercent: 0.00139, oneIn: 72193 },
  { name: "Four of a kind", example: ["Qc", "Qd", "Qh", "Qs", "7d"], description: "All four cards of one rank, plus any fifth card.", fiveCardOddsPercent: 0.024, oneIn: 4165 },
  { name: "Full house", example: ["Kc", "Kd", "Ks", "4h", "4c"], description: "Three of one rank together with a pair of another.", fiveCardOddsPercent: 0.1441, oneIn: 694 },
  { name: "Flush", example: ["Ad", "Jd", "8d", "5d", "2d"], description: "Any five cards of the same suit, not in a row.", fiveCardOddsPercent: 0.1965, oneIn: 509 },
  { name: "Straight", example: ["Tc", "9d", "8s", "7h", "6c"], description: "Five cards in a row in mixed suits. Ace can be high (T-J-Q-K-A) or low (A-2-3-4-5).", fiveCardOddsPercent: 0.3925, oneIn: 255 },
  { name: "Three of a kind", example: ["7c", "7d", "7s", "Kh", "2d"], description: "Three cards of the same rank and two unrelated cards.", fiveCardOddsPercent: 2.1128, oneIn: 47 },
  { name: "Two pair", example: ["Jh", "Js", "5c", "5d", "Ah"], description: "Two different pairs and one other card.", fiveCardOddsPercent: 4.7539, oneIn: 21 },
  { name: "One pair", example: ["9c", "9s", "Ad", "6h", "3c"], description: "Two cards of the same rank and three unrelated cards.", fiveCardOddsPercent: 42.2569, oneIn: 2.4 },
  { name: "High card", example: ["Ac", "Qd", "8h", "5s", "3c"], description: "None of the above. Your highest card plays, then the next highest breaks ties.", fiveCardOddsPercent: 50.1177, oneIn: 2 },
];
