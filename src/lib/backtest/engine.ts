/**
 * Backtest Replay Engine (REQ-4.1)
 * Mensimulasikan signal engine secara historis di atas data candle.
 * Menghasilkan daftar trade + statistik (win rate, drawdown, profit factor).
 */

import type { CandleData, AssetInfo } from '../../types';
import type { BacktestConfig, BacktestTrade } from '../../types';
import { computeRealIndicators } from '../mcp/realtimeEngine';
import { buildTradePlan } from '../tradePlan';
import { computeStats, type BacktestStats } from './stats';
import { adaptiveParams } from '../signalEngine';

type SignalDir = 'LONG' | 'SHORT';

function rawDirection(ind: {
  rsi: number; hist: number; ema20: number; ema50: number; ema200: number; px: number; atr: number;
}): SignalDir | null {
  const buf = 0.15 * ind.atr;
  const long =
    (ind.rsi < 32 && ind.hist > 0) ||
    (ind.rsi < 37 && ind.px - ind.ema200 >= buf) ||
    (ind.ema20 > ind.ema50 && ind.px - ind.ema20 >= buf);
  const short =
    (ind.rsi > 68 && ind.hist < 0) ||
    (ind.rsi > 63 && ind.ema200 - ind.px >= buf) ||
    (ind.ema20 < ind.ema50 && ind.ema20 - ind.px >= buf);
  if (long && !short) return 'LONG';
  if (short && !long) return 'SHORT';
  return null;
}

function labelFor(dir: SignalDir, rsi: number, hist: number): 'BUY' | 'STRONG_BUY' | 'BUY_DIVERGENCE' | 'SELL' | 'STRONG_SELL' {
  if (dir === 'LONG') return rsi < 35 && hist > 0 ? 'BUY_DIVERGENCE' : rsi < 40 ? 'STRONG_BUY' : 'BUY';
  return rsi > 70 && hist < 0 ? 'SELL' : rsi > 65 ? 'STRONG_SELL' : 'SELL';
}

function emaSeries(values: number[], period: number): number[] {
  if (values.length === 0) return [];
  const k = 2 / (period + 1);
  const out: number[] = [];
  let ema = values.slice(0, Math.min(period, values.length)).reduce((a, b) => a + b, 0) / Math.min(period, values.length);
  out.push(ema);
  for (let i = 1; i < values.length; i++) {
    ema = values[i] * k + ema * (1 - k);
    out.push(ema);
  }
  return out;
}

function swingStructure(closed: CandleData[]): 'UP' | 'DOWN' | 'RANGE' {
  const seg = closed.slice(-40);
  if (seg.length < 12) return 'RANGE';
  const highs: number[] = [];
  const lows: number[] = [];
  for (let i = 2; i < seg.length - 2; i++) {
    if (seg[i].high >= seg[i - 1].high && seg[i].high >= seg[i - 2].high &&
      seg[i].high >= seg[i + 1].high && seg[i].high >= seg[i + 2].high) highs.push(seg[i].high);
    if (seg[i].low <= seg[i - 1].low && seg[i].low <= seg[i - 2].low &&
      seg[i].low <= seg[i + 1].low && seg[i].low <= seg[i + 2].low) lows.push(seg[i].low);
  }
  if (highs.length < 2 || lows.length < 2) return 'RANGE';
  const hh = highs[highs.length - 1] > highs[highs.length - 2];
  const hl = lows[lows.length - 1] > lows[lows.length - 2];
  if (hh && hl) return 'UP';
  if (!hh && !hl) return 'DOWN';
  return 'RANGE';
}

function computeContextScore(
  closed: CandleData[], ind: ReturnType<typeof computeRealIndicators>, dir: SignalDir,
): { total: number; factors: { id: string; earned: number; met: boolean }[] } {
  const px = closed[closed.length - 1].close;
  const closes = closed.map((c) => c.close);
  const ema200Arr = emaSeries(closes, Math.min(200, closes.length));
  const slopeUp = ema200Arr.length > 11 && ema200Arr[ema200Arr.length - 1] >= ema200Arr[ema200Arr.length - 11];
  const trendOk = dir === 'LONG' ? px > ind.ema.ema_200 : px < ind.ema.ema_200;
  const structure = swingStructure(closed);
  const macdHistSeries = (() => {
    const e12 = emaSeries(closes, 12);
    const e26 = emaSeries(closes, 26);
    const macdLine = e12.map((v, i) => v - (e26[i] ?? 0));
    const sig = emaSeries(macdLine, 9);
    return macdLine.map((v, i) => v - (sig[i] ?? 0));
  })();
  const histNow = macdHistSeries[macdHistSeries.length - 1] ?? 0;
  const histPrev = macdHistSeries[macdHistSeries.length - 4] ?? histNow;
  const alignedMom = dir === 'LONG' ? histNow > 0 : histNow < 0;
  const expanding = Math.abs(histNow) >= Math.abs(histPrev);
  const vols = closed.slice(-21, -1).map((c) => c.volume || 0);
  const volAvg = vols.reduce((a, b) => a + b, 0) / Math.max(1, vols.length);
  const volLast = closed[closed.length - 1].volume || 0;
  const hasVolume = volAvg > 0;

  const factors: { id: string; earned: number; met: boolean }[] = [];
  // 1. Trend (25)
  const trendEarn = trendOk ? (dir === 'LONG' ? (slopeUp ? 25 : 18) : slopeUp ? 25 : 18) : 0;
  factors.push({ id: 'trend', earned: trendEarn, met: trendOk });
  // 2. Structure (20)
  const structEarn = structure === (dir === 'LONG' ? 'UP' : 'DOWN') ? 20 : structure === 'RANGE' ? 8 : 0;
  factors.push({ id: 'structure', earned: structEarn, met: structEarn >= 20 });
  // 3. Momentum (20)
  let momEarn = alignedMom ? (expanding ? 20 : 12) : 0;
  if (closed.length >= 25 && dir === 'LONG') {
    const win = closed.slice(-25);
    let maxI = 0;
    win.forEach((c, i) => { if (c.high > win[maxI].high) maxI = i; });
    if (maxI > win.length / 2 && histNow < histPrev && ind.rsi_14 > 55) momEarn = 0;
  }
  factors.push({ id: 'momentum', earned: momEarn, met: momEarn >= 12 });
  // 4. Volume (10)
  const volRatio = hasVolume && volAvg > 0 ? volLast / volAvg : -1;
  const volEarn = !hasVolume ? 6 : volRatio >= 1 ? 10 : volRatio >= 0.7 ? 6 : 0;
  factors.push({ id: 'volume', earned: volEarn, met: volEarn >= 10 });

  const base = factors.reduce((a, f) => a + f.earned, 0);
  return { total: base, factors };
}

// ── TF → detik ──────────────────────────────────────────────────────────────

// ── Backtest State ──────────────────────────────────────────────────────────

interface BtCandidate {
  dir: SignalDir;
  streak: number;
  firstSeenBarTime: number;
  lastEvalBarTime: number;
}

interface BtOpen {
  trade: BacktestTrade;
  validityBars: number;
  barsSinceEntry: number;
}

// ── Public API ──────────────────────────────────────────────────────────────

export interface BacktestOutput {
  stats: BacktestStats;
  trades: BacktestTrade[];
  config: BacktestConfig;
  generatedAtMs: number;
}

/**
 * Jalankan backtest replay pada array candle ASCENDING.
 * Minimum 50 candle, ideal ≥ 100.
 */
export function runBacktest(
  candles: CandleData[],
  config: BacktestConfig,
  decimals: number = 2,
): BacktestOutput {
  const MIN_LOOKBACK = 50;
  if (candles.length < MIN_LOOKBACK) {
    return {
      stats: computeStats([]),
      trades: [],
      config,
      generatedAtMs: Date.now(),
    };
  }

  // Pastikan sorted ASCENDING
  const sorted = [...candles].sort((a, b) => Number(a.time) - Number(b.time));

  const openTrades: BtOpen[] = [];
  const closedTrades: BacktestTrade[] = [];
  let candidate: BtCandidate | null = null;
  let lastConfirmedTime = 0;
  const bp = adaptiveParams(config.timeframe);
  const holdBars = bp.maxHold;
  const symbolCode = config.symbol.toUpperCase().split(':').pop() ?? config.symbol;

  for (let i = MIN_LOOKBACK; i < sorted.length; i++) {
    const lookback = sorted.slice(0, i + 1);
    const last = lookback[lookback.length - 1];
    const lastTime = Number(last.time);
    const closes = lookback.map((c) => c.close);
    const px = last.close;

    // ── 1. Cek open trades ──
    const stillOpen: BtOpen[] = [];
    for (const ot of openTrades) {
      const tr = { ...ot.trade };
      const isLong = tr.side === 'LONG';
      tr.exitBarTime = lastTime;
      ot.barsSinceEntry++;

      const slHit = isLong ? last.low <= tr.sl : last.high >= tr.sl;
      const tp2Hit = isLong ? last.high >= tr.tp2 : last.low <= tr.tp2;
      const expired = ot.barsSinceEntry >= ot.validityBars;

      if (tp2Hit) {
        tr.exit = tr.tp2;
        tr.outcome = 'WIN';
        tr.pnlPercent = isLong
          ? ((tr.tp2 - tr.entry) / tr.entry) * 100
          : ((tr.entry - tr.tp2) / tr.entry) * 100;
        closedTrades.push(tr);
      } else if (slHit) {
        tr.exit = tr.sl;
        tr.outcome = 'LOSS';
        tr.pnlPercent = isLong
          ? ((tr.sl - tr.entry) / tr.entry) * 100
          : ((tr.entry - tr.sl) / tr.entry) * 100;
        closedTrades.push(tr);
      } else if (expired) {
        tr.exit = px;
        const rawPnl = isLong
          ? ((px - tr.entry) / tr.entry) * 100
          : ((tr.entry - px) / tr.entry) * 100;
        tr.pnlPercent = Math.round(rawPnl * 100) / 100;
        tr.outcome = Math.abs(rawPnl) < 0.1 ? 'BREAKEVEN' : rawPnl > 0 ? 'WIN' : 'LOSS';
        closedTrades.push(tr);
      } else {
        stillOpen.push(ot);
      }
    }
    openTrades.length = 0;
    openTrades.push(...stillOpen);

    // ── 2. Signal evaluation ──
    const ind = computeRealIndicators(
      {
        open: lookback.map((c) => c.open),
        high: lookback.map((c) => c.high),
        low: lookback.map((c) => c.low),
        close: closes,
        volume: lookback.map((c) => c.volume || 0),
      },
      px,
      decimals,
    );
    const atr = ind.atr_14 > 0 ? ind.atr_14 : px * 0.002;
    const dir = rawDirection({ rsi: ind.rsi_14, hist: ind.macd.histogram, ema20: ind.ema.ema_20, ema50: ind.ema.ema_50, ema200: ind.ema.ema_200, px, atr });

    if (dir && lastTime > lastConfirmedTime) {
      const ctx = computeContextScore(lookback, ind, dir);

      let streak = 1;
      if (candidate && candidate.dir === dir && lastTime > candidate.lastEvalBarTime) {
        streak = Math.min(candidate.streak + 1, bp.streak);
      }

      const streakEarn = Math.round((Math.min(streak, bp.streak) / bp.streak) * 15);
      const totalScore = ctx.total + streakEarn;

      if (streak >= 2 && totalScore < bp.cancelScore) {
        candidate = null;
      } else {
        const saved = (candidate as BtCandidate | null);
        candidate = {
          dir,
          streak,
          firstSeenBarTime: saved ? saved.firstSeenBarTime : lastTime,
          lastEvalBarTime: lastTime,
        };
      }

      // ── Confirm → buka trade ──
      if (streak >= bp.streak && totalScore >= bp.minScore) {
        const action = labelFor(dir, ind.rsi_14, ind.macd.histogram);
        const bias = dir === 'LONG' ? 'BULLISH' : 'BEARISH';
        const assetLike: AssetInfo = {
          symbol: symbolCode,
          name: symbolCode,
          market: 'US',
          currency: 'USD',
          current_price: px,
          change_24h: 0,
          change_percent_24h: 0,
          high_24h: px,
          low_24h: px,
          volume_24h: 0,
          last_updated: new Date().toISOString(),
        };
        const plan = buildTradePlan(action, bias as any, ind, assetLike, config.timeframe);

        const entry = (plan.entryLow + plan.entryHigh) / 2;
        const tp1 = plan.tp1;
        const tp2 = plan.tp2;
        const sl = plan.stopLoss;

        // Skip jika entry terlalu dekat SL (< 0.1% dari entry)
        if (Math.abs(entry - sl) / entry < 0.001) { candidate = null; continue; }

        // Filter side
        const tradeSide = config.side === 'ALL' || !config.side ? dir : config.side === dir ? dir : null;
        if (!tradeSide) { candidate = null; continue; }

        openTrades.push({
          trade: {
            id: `bt-${symbolCode}-${lastTime}`,
            side: tradeSide,
            action,
            entry,
            entryBarTime: lastTime,
            tp1,
            tp2,
            sl,
            outcome: 'WIN',
            pnlPercent: 0,
          },
          validityBars: holdBars,
          barsSinceEntry: 0,
        });
        lastConfirmedTime = lastTime;
        candidate = null;
      }
    } else if (!dir) {
      if (!candidate) { /* stay NONE */ }
    }
  }

  // Tutup trade yang masih terbuka di akhir data
  const lastPrice = sorted[sorted.length - 1].close;
  for (const ot of openTrades) {
    const tr = { ...ot.trade };
    const isLong = tr.side === 'LONG';
    tr.exit = lastPrice;
    tr.exitBarTime = Number(sorted[sorted.length - 1].time);
    const rawPnl = isLong
      ? ((lastPrice - tr.entry) / tr.entry) * 100
      : ((tr.entry - lastPrice) / tr.entry) * 100;
    tr.pnlPercent = Math.round(rawPnl * 100) / 100;
    tr.outcome = Math.abs(rawPnl) < 0.1 ? 'BREAKEVEN' : rawPnl > 0 ? 'WIN' : 'LOSS';
    closedTrades.push(tr);
  }

  // Sort by entry time
  closedTrades.sort((a, b) => a.entryBarTime - b.entryBarTime);

  return {
    stats: computeStats(closedTrades),
    trades: closedTrades,
    config,
    generatedAtMs: Date.now(),
  };
}
