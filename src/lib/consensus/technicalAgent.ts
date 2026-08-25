// ─────────────────────────────────────────────────────────────────────────────
// Technical Agent (REQ-2.1) — bobot 60%.
// Evaluasi RSI, MACD, EMA alignment, Stochastic → skor dua arah 0-100.
// Port dari scannerScore.js agar konsisten dengan hasil scan_market.
// ─────────────────────────────────────────────────────────────────────────────

import { SignalDir } from '../signalEngine';
import { TechnicalIndicators } from '../../types';

export interface AgentResult {
  score: number;
  dir: SignalDir;
  factors: string[];
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function runTechnicalAgent(
  ind: TechnicalIndicators,
  price: number,
  _changePct: number
): AgentResult {
  const rsi = ind.rsi_14;
  const hist = ind.macd.histogram;
  const px = price > 0 ? price : ind.ema.ema_50;
  const e20 = ind.ema.ema_20 || px;
  const e50 = ind.ema.ema_50 || px;
  const e200 = ind.ema.ema_200 || px;

  let bull = 30;
  let bear = 30;
  const bullFactors: string[] = [];
  const bearFactors: string[] = [];

  // RSI zone
  if (rsi < 30) {
    bull += 22;
    bullFactors.push(`RSI ${rsi.toFixed(1)} jenuh jual berat — potensi rebound.`);
  } else if (rsi < 40) {
    bull += 14;
    bullFactors.push(`RSI ${rsi.toFixed(1)} di zona akumulasi (<40).`);
  } else if (rsi <= 55) {
    bull += 6;
    bullFactors.push(`RSI ${rsi.toFixed(1)} netral cenderung sehat.`);
  } else if (rsi <= 70) {
    bear += 6;
    bearFactors.push(`RSI ${rsi.toFixed(1)} mulai memanas (>55).`);
  } else if (rsi > 75) {
    bear += 16;
    bearFactors.push(`RSI ${rsi.toFixed(1)} jenuh beli berat — potensi koreksi.`);
  } else {
    bear += 10;
    bearFactors.push(`RSI ${rsi.toFixed(1)} overbought.`);
  }

  // MACD momentum
  if (hist > 0) {
    bull += 16;
    bullFactors.push('MACD histogram positif — momentum bullish.');
  } else {
    bear += 16;
    bearFactors.push('MACD histogram negatif — momentum bearish.');
  }
  if (ind.macd.macd_line >= ind.macd.signal_line) {
    bull += 8;
    bullFactors.push('Garis MACD di atas signal line.');
  } else {
    bear += 8;
    bearFactors.push('Garis MACD di bawah signal line.');
  }

  // EMA trend stack
  if (px >= e200) {
    bull += 14;
    bullFactors.push('Harga bertahan di atas EMA200 — tren utama naik.');
  } else {
    bear += 14;
    bearFactors.push('Harga tertekan di bawah EMA200 — tren utama turun.');
  }
  if (e20 >= e50) {
    bull += 8;
    bullFactors.push('EMA20 ≥ EMA50 — struktur pendek bullish.');
  } else {
    bear += 8;
    bearFactors.push('EMA20 < EMA50 — struktur pendek bearish.');
  }
  if (e50 >= e200) {
    bull += 6;
    bullFactors.push('EMA50 ≥ EMA200 (golden cross structure).');
  } else {
    bear += 6;
    bearFactors.push('EMA50 < EMA200 (death cross structure).');
  }

  // Stochastic
  if (ind.stochastic.k < 25) {
    bull += 6;
    bullFactors.push('Stochastic oversold.');
  } else if (ind.stochastic.k > 80) {
    bear += 6;
    bearFactors.push('Stochastic overbought.');
  }

  const dir: SignalDir = bull >= bear ? 'LONG' : 'SHORT';
  return {
    score: Math.round(clamp(Math.max(bull, bear), 0, 100)),
    dir,
    factors: (dir === 'LONG' ? [...bullFactors.slice(0, 3), ...bearFactors.slice(0, 0)] : bearFactors).slice(0, 4),
  };
}
