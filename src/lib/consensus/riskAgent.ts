// ─────────────────────────────────────────────────────────────────────────────
// Risk Agent (REQ-2.1) — bobot 15%.
// ATR%, volatilitas harian, dan validator Risk:Reward minimum 1:2.
// ─────────────────────────────────────────────────────────────────────────────

import { TechnicalIndicators } from '../../types';

export interface RiskAgentResult {
  score: number;
  factors: string[];
  atrPct: number;
  rrOk: boolean;
  rrRatio: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export interface PlanRiskInput {
  entryLow: number;
  entryHigh: number;
  stopLoss: number;
  tp1: number;
}

export function runRiskAgent(
  ind: TechnicalIndicators,
  price: number,
  changePct24h: number,
  plan?: PlanRiskInput,
  minRR = 2
): RiskAgentResult {
  const px = price > 0 ? price : ind.ema.ema_20;
  const atr = ind.atr_14 > 0 ? ind.atr_14 : px * 0.002;
  const atrPct = (atr / px) * 100;

  let score = 70;
  const factors: string[] = [];

  if (atrPct <= 2) score += 15;
  else if (atrPct <= 4) score += 8;
  else if (atrPct <= 7) score += 0;
  else if (atrPct <= 10) score -= 12;
  else score -= 22;
  factors.push(
    `ATR ${atrPct.toFixed(2)}% dari harga — volatilitas ${atrPct <= 4 ? 'sehat' : atrPct <= 7 ? 'moderat' : 'tinggi'}.`
  );

  const chg = Math.abs(changePct24h);
  if (chg > 9) score -= 15;
  else if (chg > 6) score -= 7;
  else if (chg <= 5) score += 5;
  factors.push(`Pergerakan harian ${changePct24h.toFixed(2)}% ${chg > 6 ? '(ekstrem, hati-hati)' : '(terkendali)'}.`);

  // Validator R:R minimum 1:2
  let rrOk = true;
  let rrRatio = 0;
  if (plan && plan.stopLoss !== plan.entryHigh) {
    const mid = (plan.entryLow + plan.entryHigh) / 2;
    const riskAmt = Math.abs(mid - plan.stopLoss);
    rrRatio = riskAmt > 0 ? Math.abs(plan.tp1 - mid) / riskAmt : 0;
    rrOk = rrRatio >= minRR * 0.9; // toleransi pembulatan 10%
    if (!rrOk) {
      score -= 20;
      factors.push(`Risk:Reward 1:${rrRatio.toFixed(2)} di bawah standar minimal 1:${minRR} — skor risiko dipotong.`);
    } else {
      factors.push(`Risk:Reward 1:${rrRatio.toFixed(2)} memenuhi standar ≥ 1:${minRR}.`);
    }
  }

  return { score: Math.round(clamp(score, 0, 100)), factors, atrPct, rrOk, rrRatio };
}
