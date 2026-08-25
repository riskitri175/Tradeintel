/**
 * Backtest Stats (REQ-4.1)
 * Kalkulasi metrik performa sinyal: Win Rate, Max Drawdown, Profit Factor, Expectancy.
 */

import type { BacktestTrade } from '../../types';

export interface BacktestStats {
  totalTrades: number;
  wins: number;
  losses: number;
  expired: number;
  winRate: number;           // 0–100
  maxDrawdown: number;       // 0–100 (%)
  profitFactor: number;      // gross profit / gross loss
  avgWinPercent: number;
  avgLossPercent: number;
  expectancy: number;        // avg reward per trade / avg risk per trade
  grossProfit: number;
  grossLoss: number;
  equityCurve: number[];
}

export function computeStats(trades: BacktestTrade[]): BacktestStats {
  if (trades.length === 0) {
    return {
      totalTrades: 0, wins: 0, losses: 0, expired: 0,
      winRate: 0, maxDrawdown: 0, profitFactor: 0,
      avgWinPercent: 0, avgLossPercent: 0, expectancy: 0,
      grossProfit: 0, grossLoss: 0, equityCurve: [100],
    };
  }

  const wins = trades.filter((t) => t.outcome === 'WIN');
  const losses = trades.filter((t) => t.outcome === 'LOSS');
  const expired = trades.filter((t) => t.outcome === 'EXPIRED' || t.outcome === 'BREAKEVEN');

  const grossProfit = wins.reduce((s, t) => s + Math.abs(t.pnlPercent), 0);
  const grossLoss = losses.reduce((s, t) => s + Math.abs(t.pnlPercent), 0);

  const avgWinPercent = wins.length > 0 ? grossProfit / wins.length : 0;
  const avgLossPercent = losses.length > 0 ? grossLoss / losses.length : 0;

  const winRate = (wins.length / trades.length) * 100;
  const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? Infinity : 0;

  // Expectancy = (avg_win * win_rate) - (avg_loss * loss_rate) per unit risk
  const wr = wins.length / trades.length;
  const lr = losses.length / trades.length;
  const expectancy = (avgWinPercent * wr) - (avgLossPercent * lr);

  // Equity curve: normalize mulai 100, setiap trade += pnlPercent
  const equityCurve: number[] = [100];
  let equity = 100;
  for (const t of trades) {
    equity += t.pnlPercent * 0.1; // risk 10% per trade agar curve terlihat
    equityCurve.push(Math.round(equity * 100) / 100);
  }

  // Max Drawdown dari equity curve
  let peak = equityCurve[0];
  let maxDd = 0;
  for (const eq of equityCurve) {
    if (eq > peak) peak = eq;
    const dd = ((peak - eq) / peak) * 100;
    if (dd > maxDd) maxDd = dd;
  }

  return {
    totalTrades: trades.length,
    wins: wins.length,
    losses: losses.length,
    expired: expired.length,
    winRate: Math.round(winRate * 10) / 10,
    maxDrawdown: Math.round(maxDd * 10) / 10,
    profitFactor: profitFactor === Infinity ? 99.9 : Math.round(profitFactor * 100) / 100,
    avgWinPercent: Math.round(avgWinPercent * 100) / 100,
    avgLossPercent: Math.round(avgLossPercent * 100) / 100,
    expectancy: Math.round(expectancy * 100) / 100,
    grossProfit: Math.round(grossProfit * 100) / 100,
    grossLoss: Math.round(grossLoss * 100) / 100,
    equityCurve,
  };
}
