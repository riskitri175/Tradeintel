import { AssetInfo, SignalAction, TechnicalIndicators, Timeframe } from '../types';

export interface TradePlan {
  side: 'LONG' | 'SHORT' | 'WATCH';
  entryLow: number;
  entryHigh: number;
  tp1: number;
  tp2: number;
  stopLoss: number;
  riskReward: number;
  timingLabel: string;
  timingHint: string;
}

const TF_MINUTES: Record<Timeframe, number> = {
  '1m': 1,
  '5m': 5,
  '15m': 15,
  '1h': 60,
  '4h': 240,
  '1D': 1440,
};

function humanDuration(minutes: number): string {
  if (minutes < 1) return '<1 menit';
  if (minutes < 90) return `${Math.round(minutes)} menit`;
  if (minutes < 48 * 60) return `${(minutes / 60).toFixed(1)} jam`;
  return `${(minutes / 1440).toFixed(1)} hari`;
}

export function formatPlanPrice(v: number): string {
  if (!Number.isFinite(v)) return '-';
  if (Math.abs(v) >= 10000) return Math.round(v).toLocaleString('en-US');
  if (Math.abs(v) >= 100) return v.toFixed(2);
  return v.toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
}

export function buildTradePlan(
  recommendation: SignalAction,
  technicalBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL',
  indicators: TechnicalIndicators,
  assetInfo: AssetInfo,
  timeframe: Timeframe
): TradePlan {
  const sr = indicators.support_resistance;
  const px =
    assetInfo.current_price > 0 ? assetInfo.current_price : (sr.support_1 + sr.resistance_1) / 2;

  // Guard: ATR minimal 0.2% dari harga agar level tetap sehat
  const atr = indicators.atr_14 > 0 ? indicators.atr_14 : px * 0.002;

  let side: TradePlan['side'] = 'WATCH';
  if (recommendation.includes('BUY')) side = 'LONG';
  else if (recommendation.includes('SELL')) side = 'SHORT';
  else if (technicalBias === 'BULLISH') side = 'LONG';
  else if (technicalBias === 'BEARISH') side = 'SHORT';

  const tfMin = TF_MINUTES[timeframe] ?? 15;
  const plan: Partial<TradePlan> = {};

  if (side === 'SHORT') {
    const entryLow = px;
    const entryHigh = Math.min(sr.resistance_1, px + 0.5 * atr);
    const mid = (entryLow + entryHigh) / 2;
    const sl = Math.max(sr.resistance_1 + 0.4 * atr, mid + 1.2 * atr);
    const risk = Math.max(sl - mid, atr * 0.5);
    const tp1 = Math.min(sr.support_1, mid - 1.5 * risk);
    const tp2 = Math.min(sr.support_2, mid - 2.5 * risk);

    Object.assign(plan, {
      entryLow: Math.min(entryLow, entryHigh),
      entryHigh: Math.max(entryLow, entryHigh),
      tp1,
      tp2,
      stopLoss: sl,
      riskReward: Math.abs((mid - tp1) / risk),
    });
  } else {
    if (side === 'WATCH') {
      // Plan kondisional: akumulasi bertahap di area support
      const entryLow = sr.support_1 - 0.8 * atr;
      const entryHigh = sr.support_1 + 0.3 * atr;
      const mid = (entryLow + entryHigh) / 2;
      const sl = Math.min(sr.support_1 - 1.2 * atr, entryLow - 0.8 * atr);
      const risk = Math.max(mid - sl, atr * 0.5);
      const tp1 = Math.max(sr.resistance_1, mid + 1.5 * risk);
      const tp2 = Math.max(sr.resistance_2, mid + 2.5 * risk);

      Object.assign(plan, {
        entryLow,
        entryHigh,
        tp1,
        tp2,
        stopLoss: sl,
        riskReward: Math.abs((tp1 - mid) / risk),
      });
    } else {
      // LONG: entry sehat = pullback wajar di atas support
      const entryHigh = px;
      const entryLow = Math.max(sr.support_1, px - 0.5 * atr);
      const mid = (entryLow + entryHigh) / 2;
      const sl = Math.min(sr.support_1 - 0.4 * atr, mid - 1.2 * atr);
      const risk = Math.max(mid - sl, atr * 0.5);
      const tp1 = Math.max(sr.resistance_1, mid + 1.5 * risk);
      const tp2 = Math.max(sr.resistance_2, mid + 2.5 * risk);

      Object.assign(plan, {
        entryLow: Math.min(entryLow, entryHigh),
        entryHigh: Math.max(entryLow, entryHigh),
        tp1,
        tp2,
        stopLoss: sl,
        riskReward: Math.abs((tp1 - mid) / risk),
      });
    }
  }

  // Estimasi waktu mulai entry
  let timingLabel = 'MENUNGGU KONFIRMASI';
  let timingHint = '';
  const p = plan as TradePlan;
  const inZone = px >= p.entryLow && px <= p.entryHigh;

  if (side === 'WATCH') {
    timingHint = `Buy limit hanya jika harga turun ke zona support ${formatPlanPrice(p.entryLow)}\u2013${formatPlanPrice(p.entryHigh)}. Skip jika break di bawah ${formatPlanPrice(p.stopLoss)}.`;
  } else if (inZone) {
    timingLabel = 'ENTRY SEKARANG';
    timingHint = `Harga sudah berada di dalam zona entry (${formatPlanPrice(px)}).`;
  } else {
    const dist = side === 'LONG' ? p.entryLow - px : px - p.entryHigh;
    if (dist <= 0) {
      timingLabel = 'ENTRY SEKARANG';
      timingHint = `Harga sudah melampaui zona entry (${formatPlanPrice(px)}).`;
    } else {
      const bars = Math.max(1, Math.min(60, Math.ceil(dist / (0.25 * atr))));
      const mins = bars * tfMin;
      timingLabel = 'TUNGGU PULLBACK';
      timingHint = `Perkiraan ${bars} candle TF ${timeframe} (~${humanDuration(mins)}) sebelum harga masuk zona entry.`;
    }
  }

  return {
    side,
    entryLow: p.entryLow,
    entryHigh: p.entryHigh,
    tp1: p.tp1,
    tp2: p.tp2,
    stopLoss: p.stopLoss,
    riskReward: Math.round((p.riskReward ?? 0) * 10) / 10,
    timingLabel,
    timingHint,
  };
}
