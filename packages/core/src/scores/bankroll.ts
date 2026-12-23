/** Bankroll Health: your poker bankroll measured in buy-ins at your usual stakes. */
import { SCORE_CONFIG } from "./config";

export interface BankrollHealth {
  buyIns: number;
  state: "green" | "yellow" | "red";
  label: string;
}

export function bankrollHealth(bankrollCents: number, usualBuyInCents: number, cfg = SCORE_CONFIG.bankroll): BankrollHealth | undefined {
  if (usualBuyInCents <= 0 || bankrollCents < 0) return undefined;
  const buyIns = Math.floor(bankrollCents / usualBuyInCents);
  if (buyIns >= cfg.greenBuyIns) return { buyIns, state: "green", label: "Healthy" };
  if (buyIns >= cfg.yellowBuyIns) return { buyIns, state: "yellow", label: "Getting thin" };
  return { buyIns, state: "red", label: "Thin: consider lower stakes" };
}
