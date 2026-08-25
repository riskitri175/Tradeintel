// ─────────────────────────────────────────────────────────────────────────────
// TradeIntel Scanner Scoring & Consensus (REQ-2.1 / REQ-2.2 — server side)
// Multi-Agent weighted consensus: Technical 60% + Sentiment 25% + Risk 15%.
// Versi bulk untuk scan_market + versi deep untuk analyze_consensus.
// ─────────────────────────────────────────────────────────────────────────────

import { scanBulk } from './universe.js';
import { getSentiment } from './sentiment.js';

export const WEIGHTS = { technical: 0.6, sentiment: 0.25, risk: 0.15 };

const SCAN_RESULT_TTL_MS = 120 * 1000;
const scanResultCache = new Map(); // key -> { at, payload }

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

/** Skor teknikal dua arah dari snapshot scanner (0-110 sebelum clamp). */
function directionalScores(row) {
  const rsi = row.rsi_14;
  const hist = row.macd_histogram;
  const px = row.price;
  const e20 = row.ema_20 ?? px;
  const e50 = row.ema_50 ?? px;
  const e200 = row.ema_200 ?? px;

  let bull = 30;
  let bear = 30;

  // RSI mean-reversion / momentum zone
  if (rsi < 30) bull += 22;
  else if (rsi < 40) bull += 14;
  else if (rsi <= 55) bull += 6;
  else if (rsi <= 70) bear += 6;
  else if (rsi > 75) bear += 16;
  else bear += 10;

  // MACD momentum
  if (hist > 0) bull += 16;
  else bear += 16;
  if (row.macd_line >= row.macd_signal_line) bull += 8;
  else bear += 8;

  // Trend alignment EMA stack
  if (px >= e200) bull += 14;
  else bear += 14;
  if (e20 >= e50) bull += 8;
  else bear += 8;
  if (e50 >= e200) bull += 6;
  else bear += 6;

  // Stochastic
  if (row.stoch_k < 25) bull += 6;
  else if (row.stoch_k > 80) bear += 6;

  return { bull, bear };
}

function technicalAgent(row) {
  const { bull, bear } = directionalScores(row);
  const dir = bull >= bear ? 'LONG' : 'SHORT';
  const score = Math.round(clamp(Math.max(bull, bear), 0, 100));
  const factors = [];
  factors.push(
    row.rsi_14 < 40
      ? `RSI ${row.rsi_14.toFixed(1)} di zona jenuh jual`
      : row.rsi_14 > 65
        ? `RSI ${row.rsi_14.toFixed(1)} jenuh beli`
        : `RSI ${row.rsi_14.toFixed(1)} netral`
  );
  factors.push(`MACD histogram ${row.macd_histogram >= 0 ? 'positif' : 'negatif'} (${dir === 'LONG' ? 'momentum naik' : 'momentum turun'})`);
  factors.push(
    row.price >= (row.ema_200 ?? row.price)
      ? 'Harga di atas EMA200 — tren besar naik'
      : 'Harga di bawah EMA200 — tren besar turun'
  );
  if (row.ema_20 != null && row.ema_50 != null) {
    factors.push(row.ema_20 >= row.ema_50 ? 'EMA20 ≥ EMA50 — struktur jangka pendek bullish' : 'EMA20 < EMA50 — struktur jangka pendek bearish');
  }
  return { score, dir, factors };
}

function riskAgent(row, dir) {
  const px = row.price || 1;
  const atrPct = ((row.atr_14 ?? px * 0.02) / px) * 100;
  let score = 70;
  const factors = [];

  if (atrPct <= 2) score += 15;
  else if (atrPct <= 4) score += 8;
  else if (atrPct <= 7) score += 0;
  else if (atrPct <= 10) score -= 12;
  else score -= 22;
  factors.push(`ATR ${atrPct.toFixed(2)}% dari harga — volatilitas ${atrPct <= 4 ? 'sehat' : atrPct <= 7 ? 'moderat' : 'tinggi'}`);

  const chg = Math.abs(row.change_pct);
  if (chg > 9) score -= 15;
  else if (chg > 6) score -= 7;
  else if (chg <= 5) score += 5;
  factors.push(`Pergerakan harian ${row.change_pct.toFixed(2)}%`);

  if (dir === 'LONG' && row.change_pct < -5 && (row.relative_volume ?? 1) > 3) {
    score -= 10;
    factors.push('Waspadai falling knife — volume tinggi saat harga anjlok');
  }
  if (row.relative_volume != null && row.relative_volume >= 1 && row.relative_volume <= 6) {
    score += 5;
    factors.push(`Relative volume ${row.relative_volume.toFixed(2)}× — likuiditas mendukung`);
  }

  return { score: Math.round(clamp(score, 0, 100)), factors, atrPct };
}

function sentimentToScore(sentiment) {
  // -1..+1 -> 0..100
  return Math.round(((sentiment.score + 1) / 2) * 100);
}

function actionFor(consensus, dir, rsi, hist) {
  if (consensus >= 78) return dir === 'LONG' ? 'STRONG_BUY' : 'STRONG_SELL';
  if (consensus >= 63) {
    if (dir === 'LONG' && rsi < 35 && hist > 0) return 'BUY_DIVERGENCE';
    return dir === 'LONG' ? 'BUY' : 'SELL';
  }
  if (consensus <= 22) return dir === 'LONG' ? 'STRONG_SELL' : 'STRONG_BUY';
  if (consensus <= 37) return dir === 'LONG' ? 'SELL' : 'BUY';
  return 'NEUTRAL';
}

/** Parameter trade aproksimasi berbasis ATR untuk baris screener. */
function tradeParamsFromRow(row, side) {
  const px = row.price;
  const atr = row.atr_14 && row.atr_14 > 0 ? row.atr_14 : px * 0.02;
  const entryLow = side === 'LONG' ? px - 0.4 * atr : px + 0.15 * atr;
  const entryHigh = side === 'LONG' ? px + 0.15 * atr : px - 0.4 * atr;
  const mid = (entryLow + entryHigh) / 2;
  const stopLoss = side === 'LONG' ? mid - 1.3 * atr : mid + 1.3 * atr;
  const risk = Math.abs(mid - stopLoss);
  const tp1 = side === 'LONG' ? mid + 2.0 * risk : mid - 2.0 * risk;
  const tp2 = side === 'LONG' ? mid + 3.2 * risk : mid - 3.2 * risk;
  const r = (v) => Number(v.toFixed(Math.abs(px) >= 1000 ? 0 : 2));
  return {
    entry_zone: [r(entryLow), r(entryHigh)],
    take_profit_1: r(tp1),
    take_profit_2: r(tp2),
    stop_loss: r(stopLoss),
    risk_reward_ratio: 2.0,
  };
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let idx = 0;
  async function worker() {
    while (idx < items.length) {
      const i = idx++;
      out[i] = await fn(items[i], i).catch(() => null);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

const PRESETS = {
  ALL: () => true,
  BULLISH_REVERSAL: (r) =>
    r.rsi_14 <= 45 &&
    r.macd_line >= r.macd_signal_line &&
    (r.ema_200 == null || r.price >= r.ema_200 * 0.95),
  VOLUME_BREAKOUT: (r) =>
    (r.relative_volume ?? 0) >= 1.8 &&
    r.change_pct > 1.5 &&
    r.rsi_14 <= 78 &&
    r.macd_line >= r.macd_signal_line,
  VALUE_MOMENTUM: (r) =>
    r.per != null && r.per > 0 && r.per <= 15 &&
    (r.dividend_yield ?? 0) >= 2 &&
    r.ema_20 != null && r.ema_50 != null && r.ema_20 >= r.ema_50,
};

/**
 * scan_market penuh untuk satu pasar.
 */
export async function buildScanResults({ market, preset = 'ALL', limit = 24, deepLimit = 24, withSentiment = true }) {
  const started = Date.now();
  const cacheKey = `${market}|${preset}|${limit}`;
  const hit = scanResultCache.get(cacheKey);
  if (hit && Date.now() - hit.at < SCAN_RESULT_TTL_MS) {
    return { ...hit.payload, cached: true, elapsed_ms: Date.now() - started };
  }

  const universeSize = market === 'GOLD' ? 1 : undefined;
  const rows = await scanBulk(market);
  const filterFn = PRESETS[preset] || PRESETS.ALL;
  const filtered = rows.filter(filterFn);

  // Pra-skor ringan (sentimen netral dulu) untuk menyaring kandidat terbaik
  const preScored = filtered
    .map((row) => {
      const tech = technicalAgent(row);
      const risk = riskAgent(row, tech.dir);
      const consensusNoSent = Math.round(
        WEIGHTS.technical * tech.score + WEIGHTS.sentiment * 50 + WEIGHTS.risk * risk.score
      );
      return { row, tech, risk, consensusNoSent };
    })
    .sort((a, b) => b.consensusNoSent - a.consensusNoSent);

  const candidates = preScored.slice(0, Math.max(limit, deepLimit));

  // Sentimen hanya untuk finalis agar tetap cepat
  let results = candidates.map(({ row, tech, risk }) => assembleRow(row, tech, risk, neutralSentiment(row)));
  if (withSentiment && candidates.length > 0) {
    const sentiments = await mapLimit(candidates.slice(0, deepLimit), 8, ({ row }) => getSentiment(row.symbol));
    results = candidates.map(({ row, tech, risk }, i) =>
      assembleRow(row, tech, risk, sentiments[i] || neutralSentiment(row))
    );
    results.sort((a, b) => b.confidence_score - a.confidence_score);
  }
  results = results.slice(0, limit);

  const payload = {
    market,
    preset,
    timeframe: '1D',
    universe_size: universeSize ?? rows.length,
    scanned: filtered.length,
    returned: results.length,
    results,
    cached: false,
    elapsed_ms: Date.now() - started,
    timestamp: Date.now(),
  };
  scanResultCache.set(cacheKey, { at: Date.now(), payload });
  return payload;
}

function neutralSentiment(row) {
  return { symbol: row.symbol, score: 0, label: 'NEUTRAL', headline_count: 0, positive_count: 0, negative_count: 0, headlines: [], note: 'Sentimen tidak dimuat.' };
}

function assembleRow(row, tech, risk, sentiment) {
  const sentScore = sentimentToScore(sentiment);
  const consensus = Math.round(
    WEIGHTS.technical * tech.score + WEIGHTS.sentiment * sentScore + WEIGHTS.risk * risk.score
  );
  const action = actionFor(consensus, tech.dir, row.rsi_14, row.macd_histogram);
  const side = action.includes('BUY') ? 'LONG' : action.includes('SELL') ? 'SHORT' : tech.dir;

  const reasoning = [...tech.factors.slice(0, 2)];
  reasoning.push(
    sentiment.headline_count > 0
      ? `Sentimen berita ${sentiment.label.replace('_', ' ').toLowerCase()} (${sentiment.positive_count} positif / ${sentiment.negative_count} negatif)`
      : 'Sentimen berita netral'
  );
  reasoning.push(...risk.factors.slice(0, 1));

  return {
    symbol: row.symbol,
    code: row.code,
    name: row.name,
    currency: row.currency,
    price: row.price,
    change_pct: Number(row.change_pct?.toFixed?.(2) ?? 0),
    rsi_14: row.rsi_14,
    macd_histogram: Number((row.macd_histogram ?? 0).toFixed(4)),
    relative_volume: row.relative_volume,
    per: row.per,
    dividend_yield: row.dividend_yield,
    action,
    side,
    confidence_score: consensus,
    breakdown: {
      technical_score: tech.score,
      sentiment_score: sentScore,
      risk_score: risk.score,
    },
    trade_parameters: tradeParamsFromRow(row, side),
    reasoning_bullet_points: reasoning.slice(0, 4),
  };
}

/**
 * Deep consensus satu simbol dari data indikator penuh (analyze_consensus).
 * @param fullData hasil fetchRealMarketData (indicators, asset_info, summary)
 * @param sentiment hasil getSentiment
 */
export function buildDeepConsensus(fullData, sentiment) {
  const ind = fullData.indicators;
  const ai = fullData.asset_info;
  const px = ai.current_price;
  const row = {
    price: px,
    change_pct: ai.change_percent_24h,
    rsi_14: ind.rsi_14,
    macd_line: ind.macd.macd_line,
    macd_signal_line: ind.macd.signal_line,
    macd_histogram: ind.macd.histogram,
    ema_20: ind.ema.ema_20,
    ema_50: ind.ema.ema_50,
    ema_200: ind.ema.ema_200,
    atr_14: ind.atr_14,
    stoch_k: ind.stochastic.k,
    stoch_d: ind.stochastic.d,
    relative_volume: null,
  };

  const tech = technicalAgent(row);
  const risk = riskAgent(row, tech.dir);
  const sentScore = sentimentToScore(sentiment);
  const consensus = Math.round(
    WEIGHTS.technical * tech.score + WEIGHTS.sentiment * sentScore + WEIGHTS.risk * risk.score
  );
  const action = actionFor(consensus, tech.dir, ind.rsi_14, ind.macd.histogram);
  const side = action.includes('BUY') ? 'LONG' : action.includes('SELL') ? 'SHORT' : 'WATCH';

  // Trade plan presisi memakai support/resistance aktual (port dari tradePlan.ts)
  const sr = ind.support_resistance;
  const atr = ind.atr_14 > 0 ? ind.atr_14 : px * 0.002;
  const dec = Math.abs(px) >= 1000 ? 0 : 2;
  const r = (v) => Number(v.toFixed(dec));
  let params;
  if (side === 'SHORT') {
    const entryLow = px;
    const entryHigh = Math.min(sr.resistance_1, px + 0.5 * atr);
    const mid = (entryLow + entryHigh) / 2;
    const sl = Math.max(sr.resistance_1 + 0.4 * atr, mid + 1.2 * atr);
    const riskAmt = Math.max(sl - mid, atr * 0.5);
    const tp1 = Math.min(sr.support_1, mid - 1.5 * riskAmt);
    const tp2 = Math.min(sr.support_2, mid - 2.5 * riskAmt);
    params = {
      entry_zone: [r(Math.min(entryLow, entryHigh)), r(Math.max(entryLow, entryHigh))],
      take_profit_1: r(tp1),
      take_profit_2: r(tp2),
      stop_loss: r(sl),
      risk_reward_ratio: Number((Math.abs((mid - tp1) / riskAmt)).toFixed(2)),
    };
  } else if (side === 'WATCH') {
    const entryLow = sr.support_1 - 0.8 * atr;
    const entryHigh = sr.support_1 + 0.3 * atr;
    const mid = (entryLow + entryHigh) / 2;
    const sl = Math.min(sr.support_1 - 1.2 * atr, entryLow - 0.8 * atr);
    const riskAmt = Math.max(mid - sl, atr * 0.5);
    const tp1 = Math.max(sr.resistance_1, mid + 1.5 * riskAmt);
    const tp2 = Math.max(sr.resistance_2, mid + 2.5 * riskAmt);
    params = {
      entry_zone: [r(entryLow), r(entryHigh)],
      take_profit_1: r(tp1),
      take_profit_2: r(tp2),
      stop_loss: r(sl),
      risk_reward_ratio: Number((Math.abs((tp1 - mid) / riskAmt)).toFixed(2)),
    };
  } else {
    const entryHigh = px;
    const entryLow = Math.max(sr.support_1, px - 0.5 * atr);
    const mid = (entryLow + entryHigh) / 2;
    const sl = Math.min(sr.support_1 - 0.4 * atr, mid - 1.2 * atr);
    const riskAmt = Math.max(mid - sl, atr * 0.5);
    const tp1 = Math.max(sr.resistance_1, mid + 1.5 * riskAmt);
    const tp2 = Math.max(sr.resistance_2, mid + 2.5 * riskAmt);
    params = {
      entry_zone: [r(Math.min(entryLow, entryHigh)), r(Math.max(entryLow, entryHigh))],
      take_profit_1: r(tp1),
      take_profit_2: r(tp2),
      stop_loss: r(sl),
      risk_reward_ratio: Number((Math.abs((tp1 - mid) / riskAmt)).toFixed(2)),
    };
  }

  const reasoning = [...tech.factors];
  reasoning.push(
    sentiment.headline_count > 0
      ? `Sentimen berita ${sentiment.label.replace(/_/g, ' ').toLowerCase()} — skor ${(sentiment.score >= 0 ? '+' : '') + sentiment.score} (${sentiment.headline_count} headline)`
      : 'Tidak ada berita signifikan — sentimen netral'
  );
  reasoning.push(...risk.factors.slice(0, 2));

  return {
    asset_info: ai,
    timeframe: fullData.timeframe,
    indicators_summary: {
      rsi_14: ind.rsi_14,
      macd_trend: ind.macd.trend,
      ema_status: ind.ema.status,
      stochastic_condition: ind.stochastic.condition,
      atr_14: ind.atr_14,
    },
    ai_consensus: {
      action,
      confidence_score: consensus,
      breakdown: {
        technical_score: tech.score,
        sentiment_score: sentScore,
        risk_score: risk.score,
      },
      trade_parameters: params,
      reasoning_bullet_points: reasoning.slice(0, 5),
    },
    timestamp: Date.now(),
    cached: false,
  };
}
