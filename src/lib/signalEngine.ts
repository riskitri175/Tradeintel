// Signal Engine — stabil, berbasis candle yang SUDAH TUTUP.
// Prinsip: sinyal tidak boleh bolak-balik karena tick. Evaluasi hanya terjadi
// saat ada candle closed BARU (dedup via lastClosedTime), butuh streak 3-candle
// + skor konteks historis >= 65 untuk menjadi CONFIRMED, dan membawa plan
// yang DIBEKUKAN saat konfirmasi (tidak ikut harga live).

import { CandleData, SignalAction, Timeframe, AssetInfo } from '../types';
import { buildTradePlan } from './tradePlan';
import { computeRealIndicators } from './mcp/realtimeEngine';

export type SignalStatus = 'NONE' | 'CANDIDATE' | 'CONFIRMED' | 'INVALIDATED';
export type SignalDir = 'LONG' | 'SHORT';

export interface FrozenPlan {
  side: SignalDir | 'WATCH';
  entryLow: number;
  entryHigh: number;
  tp1: number;
  tp2: number;
  stopLoss: number;
  riskReward: number;
}

export interface ContextFactor {
  id: string;
  label: string;
  detail: string;
  met: boolean;
  earned: number;
}

export interface ContextScore {
  total: number;
  factors: ContextFactor[];
  regime: string;
}

export interface ConfirmedSignal {
  action: SignalAction;
  side: SignalDir;
  bias: 'BULLISH' | 'BEARISH';
  plan: FrozenPlan;
  score: number;
  reasons: string[];
  confirmedAtMs: number;
  confirmedAtBarTime: number; // epoch candle tutup saat konfirmasi
  validityCandles: number;    // time-stop pilihan user
}

export interface SignalState {
  symbolCode: string;
  timeframe: Timeframe;
  status: SignalStatus;
  candidate: {
    dir: SignalDir;
    streak: number;
    firstSeenBarTime: number;
    lastEvalBarTime: number;
  } | null;
  confirmed: ConfirmedSignal | null;
  invalidated: { atMs: number; reason: string } | null;
  lastClosedTime: number;
  context: ContextScore | null;
}

export interface AdaptiveParams {
  streak: number;
  minScore: number;
  minCandles: number;
  minHold: number;
  maxHold: number;
  cancelScore: number;
}

/** Threshold otomatis menyesuaikan timeframe — makin kecil TF, makin longgar. */
export function adaptiveParams(tf: Timeframe): AdaptiveParams {
  const is1m = tf === '1m';
  const is5m = tf === '5m';
  const isScalp = is1m || is5m;
  const is15m = tf === '15m';
  return {
    streak: is1m ? 1 : isScalp ? 2 : is15m ? 2 : 3,
    minScore: isScalp ? 55 : is15m ? 60 : 65,
    minCandles: is1m ? 20 : isScalp ? 25 : is15m ? 25 : 30,
    minHold: is1m ? 1 : isScalp ? 2 : 3,
    maxHold: is1m ? 6 : isScalp ? 8 : 12,
    cancelScore: isScalp ? 35 : 40,
  };
}

export function emptySignalState(symbolCode: string, timeframe: Timeframe): SignalState {
  return {
    symbolCode,
    timeframe,
    status: 'NONE',
    candidate: null,
    confirmed: null,
    invalidated: null,
    lastClosedTime: 0,
    context: null,
  };
}

// ── Raw direction dengan HISTERESIS (ambang diperketat agar tidak kedip) ──
// Kondisi LONG dan SHORT dibuat simetris (cermin 50±18 / 50±13) supaya
// peluang kemunculan sinyal SELL setara dengan BUY.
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

function labelFor(dir: SignalDir, rsi: number, hist: number): SignalAction {
  if (dir === 'LONG') return rsi < 35 && hist > 0 ? 'BUY_DIVERGENCE' : rsi < 40 ? 'STRONG_BUY' : 'BUY';
  return rsi > 70 && hist < 0 ? 'SELL' : rsi > 65 ? 'STRONG_SELL' : 'SELL';
}

// ── Struktur swing dari pivot high/low (lookback k=2) ──
function swingStructure(closed: CandleData[]): 'UP' | 'DOWN' | 'RANGE' {
  const seg = closed.slice(-40);
  if (seg.length < 12) return 'RANGE';
  const highs: number[] = [];
  const lows: number[] = [];
  for (let i = 2; i < seg.length - 2; i++) {
    if (
      seg[i].high >= seg[i - 1].high && seg[i].high >= seg[i - 2].high &&
      seg[i].high >= seg[i + 1].high && seg[i].high >= seg[i + 2].high
    ) highs.push(seg[i].high);
    if (
      seg[i].low <= seg[i - 1].low && seg[i].low <= seg[i - 2].low &&
      seg[i].low <= seg[i + 1].low && seg[i].low <= seg[i + 2].low
    ) lows.push(seg[i].low);
  }
  if (highs.length < 2 || lows.length < 2) return 'RANGE';
  const hh = highs[highs.length - 1] > highs[highs.length - 2];
  const hl = lows[lows.length - 1] > lows[lows.length - 2];
  if (hh && hl) return 'UP';
  if (!hh && !hl) return 'DOWN';
  return 'RANGE';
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

// ── Skor konteks historis (0-100), dihitung PER ARAH ──
function analyzeContext(
  closed: CandleData[],
  ind: ReturnType<typeof computeRealIndicators>,
  dir: SignalDir
): ContextScore {
  const px = closed[closed.length - 1].close;
  const closes = closed.map((c) => c.close);
  const ema200Arr = emaSeries(closes, Math.min(200, closes.length));
  const slopeUp = ema200Arr.length > 11 && ema200Arr[ema200Arr.length - 1] >= ema200Arr[ema200Arr.length - 11];

  // Momentum: histogram sekarang vs sebelumnya (expanding / fading)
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

  // Volume rata-rata 20 bar
  const vols = closed.slice(-21, -1).map((c) => c.volume || 0);
  const volAvg = vols.reduce((a, b) => a + b, 0) / Math.max(1, vols.length);
  const volLast = closed[closed.length - 1].volume || 0;
  const hasVolume = volAvg > 0;

  // Volatilitas regime
  const ranges = closed.slice(-28).map((c) => c.high - c.low);
  const recentRange = ranges.slice(-14).reduce((a, b) => a + b, 0) / 14;
  const priorRange = ranges.slice(0, 14).reduce((a, b) => a + b, 0) / 14 || recentRange;
  const volaRatio = priorRange > 0 ? recentRange / priorRange : 1;

  const structure = swingStructure(closed);
  const trendOk = dir === 'LONG' ? px > ind.ema.ema_200 : px < ind.ema.ema_200;

  const factors: ContextFactor[] = [];

  // 1. Regime tren besar (25)
  const trendEarn = trendOk ? (dir === 'LONG' ? (slopeUp ? 25 : 18) : slopeUp ? 25 : 18) : 0;
  factors.push({
    id: 'trend',
    label: `Tren besar ${trendOk ? (dir === 'LONG' ? 'di atas' : 'di bawah') : 'melawan'} EMA200${slopeUp ? ' · kemiringan searah' : ''}`,
    detail: 'Harga searah tren utama (EMA200). Melawan tren = sinyal counter-trend, risiko jauh lebih tinggi.',
    met: trendOk,
    earned: trendEarn,
  });

  // 2. Struktur swing (20)
  const structEarn = structure === (dir === 'LONG' ? 'UP' : 'DOWN') ? 20 : structure === 'RANGE' ? 8 : 0;
  factors.push({
    id: 'structure',
    label: `Struktur pasar ${structure === 'UP' ? 'naik (HH+HL)' : structure === 'DOWN' ? 'turun (LH+LL)' : 'sideways/range'}`,
    detail: 'Dari pivot histori ±40 candle: Higher-High+Higher-Low = naik, Lower-High+Lower-Low = turun.',
    met: structEarn >= 20,
    earned: structEarn,
  });

  // 3. Momentum MACD (20)
  let momEarn = alignedMom ? (expanding ? 20 : 12) : 0;
  let momNote = '';
  if (closed.length >= 25 && dir === 'LONG') {
    const win = closed.slice(-25);
    let maxI = 0;
    win.forEach((c, i) => {
      if (c.high > win[maxI].high) maxI = i;
    });
    // Momentum memudar saat harga di area tinggi window = waspada
    if (maxI > win.length / 2 && histNow < histPrev && ind.rsi_14 > 55) {
      momEarn = 0;
      momNote = ' · waspada: momentum memudar di area tinggi';
    }
  }
  factors.push({
    id: 'momentum',
    label: `MACD ${alignedMom ? (expanding ? 'menguat searah' : 'searah tapi memudar') : 'berlawanan'}${momNote}`,
    detail: 'Histogram MACD searah sinyal & menguat menandakan momentum mendukung.',
    met: momEarn >= 12,
    earned: momEarn,
  });

  // 4. Streak konfirmasi (15) — ditambahkan oleh evaluator (butuh streak aktual)

  // 5. Volume (10)
  const volRatio = hasVolume && volAvg > 0 ? volLast / volAvg : -1;
  const volEarn = !hasVolume ? 6 : volRatio >= 1 ? 10 : volRatio >= 0.7 ? 6 : 0;
  factors.push({
    id: 'volume',
    label: hasVolume ? `Volume candle konfirmasi ${(volRatio * 100).toFixed(0)}% dari rata-rata` : 'Volume tidak tersedia (netral)',
    detail: 'Volume di atas rata-rata = partisipasi pasar mendukung gerakan.',
    met: volEarn >= 10,
    earned: volEarn,
  });

  const base = factors.reduce((a, f) => a + f.earned, 0);
  return { total: base, factors, regime: regimeLabel(trendOk, structure, dir, volaRatio) };
}

function regimeLabel(trendOk: boolean, structure: 'UP' | 'DOWN' | 'RANGE', _dir: SignalDir, volaRatio: number): string {
  let label =
    trendOk && structure !== 'RANGE'
      ? 'Tren sehat & konsisten'
      : trendOk
        ? 'Searah tren utama'
        : structure === 'RANGE'
          ? 'Sideways — hati-hati sinyal breakout palsu'
          : 'COUNTER-TREND — risiko tinggi';
  if (volaRatio > 1.6) label += ' · Volatilitas menguat (kurangi leverage)';
  return label;
}

// ── Evaluator utama ──
export interface EvaluateInput {
  state: SignalState;
  candles: CandleData[];
  assetInfoPrice: number;
  decimals: number;
  holdCandles: number;
  timeframe: Timeframe;
}

export function evaluateSignal(input: EvaluateInput): { state: SignalState; changed: boolean } {
  const prev = input.state;
  const params = adaptiveParams(input.timeframe);
  const closed = input.candles.slice(0, -1); // candle berjalan DIABAIKAN
  if (closed.length < params.minCandles) return { state: prev, changed: false };

  const lastClosed = closed[closed.length - 1];
  const lastClosedTime = Number(lastClosed.time);
  if (lastClosedTime <= prev.lastClosedTime) return { state: prev, changed: false }; // dedup

  const closes = closed.map((c) => c.close);
  const px = lastClosed.close;
  const ind = computeRealIndicators(
    {
      open: closed.map((c) => c.open),
      high: closed.map((c) => c.high),
      low: closed.map((c) => c.low),
      close: closes,
      volume: closed.map((c) => c.volume || 0),
    },
    px,
    input.decimals
  );
  const atr = ind.atr_14 > 0 ? ind.atr_14 : px * 0.002;
  const dir = rawDirection({ rsi: ind.rsi_14, hist: ind.macd.histogram, ema20: ind.ema.ema_20, ema50: ind.ema.ema_50, ema200: ind.ema.ema_200, px, atr });

  const state: SignalState = { ...prev, lastClosedTime, context: prev.context };
  let changed = true;

  // 1. Cek invalidasi sinyal CONFIRMED aktif (SL tersentuh atau kedaluwarsa)
  if (state.status === 'CONFIRMED' && state.confirmed) {
    const cs = state.confirmed;
    const barsLived = Math.max(0, closed.filter((c) => Number(c.time) > cs.confirmedAtBarTime).length);
    const slTouched =
      cs.side === 'LONG'
        ? lastClosed.low <= cs.plan.stopLoss
        : lastClosed.high >= cs.plan.stopLoss;
    if (slTouched) {
      state.status = 'INVALIDATED';
      state.invalidated = { atMs: Date.now(), reason: `Stoploss ${cs.plan.stopLoss} tersentuh` };
      state.candidate = null;
    } else if (barsLived >= cs.validityCandles) {
      state.status = 'INVALIDATED';
      state.invalidated = { atMs: Date.now(), reason: `Masa berlaku habis (${cs.validityCandles} candle)` };
    }
  }

  // 2. Proses candidate baru
  if (dir && !(state.status === 'CONFIRMED' && state.confirmed?.side === dir)) {
    const ctx = analyzeContext(closed, ind, dir);
    const streakFactor: ContextFactor = {
      id: 'streak',
      label: 'Konfirmasi 3 candle berturut-turut',
      detail: 'Arah yang sama pada minimal 3 candle tutup berturut-turut mencegah sinyal bolak-balik.',
      met: false,
      earned: 0,
    };
    const withStreakCtx: ContextScore = { ...ctx, factors: [...ctx.factors, streakFactor] };

    let streak = 1;
    if (state.candidate && state.candidate.dir === dir && lastClosedTime > state.candidate.lastEvalBarTime) {
      streak = Math.min(state.candidate.streak + 1, params.streak);
    }

    // Skor total termasuk komponen streak (15)
    streakFactor.met = streak >= params.streak;
    streakFactor.earned = Math.round((Math.min(streak, params.streak) / params.streak) * 15);
    withStreakCtx.total = ctx.total + streakFactor.earned;
    state.context = withStreakCtx;

    if (streak >= 2 && withStreakCtx.total < params.cancelScore) {
      state.candidate = null; // konteks terlalu lemah — batalkan lebih awal
    } else {
      state.candidate = {
        dir,
        streak,
        firstSeenBarTime: state.candidate?.firstSeenBarTime ?? lastClosedTime,
        lastEvalBarTime: lastClosedTime,
      };
    }

    // Promosi ke CONFIRMED
    if (streak >= params.streak && withStreakCtx.total >= params.minScore) {
      const action = labelFor(dir, ind.rsi_14, ind.macd.histogram);
      const bias = dir === 'LONG' ? 'BULLISH' : 'BEARISH';
      // Plan DIBEKUKAN pada harga candle tutup saat konfirmasi — bukan harga live
      const assetLike: AssetInfo = {
        symbol: state.symbolCode,
        name: state.symbolCode,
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
      const plan = buildTradePlan(action, bias as any, ind, assetLike, state.timeframe);
      state.confirmed = {
        action,
        side: dir,
        bias,
        plan: {
          side: plan.side === 'WATCH' ? dir : plan.side,
          entryLow: plan.entryLow,
          entryHigh: plan.entryHigh,
          tp1: plan.tp1,
          tp2: plan.tp2,
          stopLoss: plan.stopLoss,
          riskReward: plan.riskReward,
        },
        score: withStreakCtx.total,
        reasons: withStreakCtx.factors.filter((f) => f.met && f.id !== 'streak').slice(0, 4).map((f) => f.label),
        confirmedAtMs: Date.now(),
        confirmedAtBarTime: lastClosedTime,
        validityCandles: Math.max(params.minHold, Math.min(params.maxHold, input.holdCandles)),
      };
      state.status = 'CONFIRMED';
      state.invalidated = null;
      state.candidate = null;
    } else if (state.status !== 'CONFIRMED') {
      state.status = state.candidate ? 'CANDIDATE' : state.status === 'INVALIDATED' ? 'INVALIDATED' : 'NONE';
      if (state.status === 'CANDIDATE') state.invalidated = null;
    }
  } else if (!dir) {
    if (state.status === 'CANDIDATE' || state.status === 'NONE') {
      state.candidate = null;
      state.status = state.confirmed ? state.status : 'NONE';
    }
  }

  return { state, changed };
}

// ── Log Sinyal + pelacakan hasil otomatis ──
export type Outcome = 'OPEN' | 'TP1_HIT' | 'TP2_HIT' | 'SL_HIT' | 'EXPIRED';

export interface LogEntry {
  id: string;
  symbolCode: string;
  timeframe: Timeframe;
  side: SignalDir;
  action: SignalAction;
  score: number;
  entry: number;
  tp1: number;
  tp2: number;
  sl: number;
  confirmedAtMs: number;
  barTime: number;
  validityCandles: number;
  outcome: Outcome;
  outcomeAtMs?: number;
  tp1HitAtMs?: number;
}

const LOG_KEY = 'tradeintel_signal_log';
const LOG_CAP = 50;

async function storageGet(key: string): Promise<any> {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const res = await chrome.storage.local.get(key);
      return res[key];
    }
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : undefined;
  } catch {
    return undefined;
  }
}

async function storageSet(key: string, value: any): Promise<void> {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await chrome.storage.local.set({ [key]: value });
    } else {
      window.localStorage.setItem(key, JSON.stringify(value));
    }
  } catch {}
}

export async function loadSignalLog(): Promise<LogEntry[]> {
  const list = await storageGet(LOG_KEY);
  return Array.isArray(list) ? list.slice(-LOG_CAP) : [];
}

export async function saveSignalLog(entries: LogEntry[]): Promise<void> {
  await storageSet(LOG_KEY, entries.slice(-LOG_CAP));
}

export function logFromConfirmed(code: string, tf: Timeframe, cs: ConfirmedSignal): LogEntry {
  return {
    id: `${code}-${tf}-${cs.confirmedAtBarTime}`,
    symbolCode: code,
    timeframe: tf,
    side: cs.side,
    action: cs.action,
    score: cs.score,
    entry: (cs.plan.entryLow + cs.plan.entryHigh) / 2,
    tp1: cs.plan.tp1,
    tp2: cs.plan.tp2,
    sl: cs.plan.stopLoss,
    confirmedAtMs: cs.confirmedAtMs,
    barTime: cs.confirmedAtBarTime,
    validityCandles: cs.validityCandles,
    outcome: 'OPEN',
  };
}

/** Perbarui outcome entri OPEN milik satu simbol/TF memakai candle tutup terbaru. */
export function reconcileOutcomes(
  entries: LogEntry[],
  code: string,
  tf: Timeframe,
  closed: CandleData[],
  nowMs: number,
  tfSeconds: number
): { entries: LogEntry[]; dirty: boolean } {
  let dirty = false;
  const relevant = entries.filter((e) => e.symbolCode === code && e.timeframe === tf && e.outcome === 'OPEN');
  if (relevant.length === 0) return { entries, dirty };

  const last = closed[closed.length - 1];
  const next = entries.map((e) => ({ ...e }));
  for (const e of next) {
    if (e.symbolCode !== code || e.timeframe !== tf || e.outcome !== 'OPEN') continue;
    const isLong = e.side === 'LONG';

    // SL prioritas konservatif
    const slHit = isLong ? last.low <= e.sl : last.high >= e.sl;
    const tp1Hit = isLong ? last.high >= e.tp1 : last.low <= e.tp1;
    const tp2Hit = isLong ? last.high >= e.tp2 : last.low <= e.tp2;

    if (slHit && !(e.tp1HitAtMs && e.outcome === 'OPEN')) {
      e.outcome = 'SL_HIT';
      e.outcomeAtMs = nowMs;
      dirty = true;
      continue;
    }
    if (!e.tp1HitAtMs && tp1Hit) {
      e.tp1HitAtMs = nowMs;
      dirty = true;
    }
    if (tp2Hit) {
      e.outcome = 'TP2_HIT';
      e.outcomeAtMs = nowMs;
      dirty = true;
      continue;
    }
    if (Number(last.time) >= e.barTime + e.validityCandles * tfSeconds) {
      e.outcome = e.tp1HitAtMs ? 'TP1_HIT' : 'EXPIRED';
      e.outcomeAtMs = nowMs;
      dirty = true;
    }
  }
  return { entries: next, dirty };
}
