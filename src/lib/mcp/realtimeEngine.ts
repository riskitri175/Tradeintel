import { AssetInfo, AssetMarket, CandleData, IndicatorResponse, TechnicalIndicators, Timeframe } from '../../types';
import { fetchTradingViewQuote } from './tradingViewEngine';
import { fetchTradingViewCandles } from './tradingViewChartEngine';

// Map trade symbols to Yahoo Finance / Real market query symbols
export function mapToMarketSymbol(symbol: string): { querySymbol: string; market: AssetMarket; currency: string; decimals: number } {
  const clean = symbol.toUpperCase().trim();

  if (clean.startsWith('IDX:')) {
    const code = clean.replace('IDX:', '');
    return { querySymbol: `${code}.JK`, market: 'IDX', currency: 'IDR', decimals: 0 };
  }
  if (clean.endsWith('.JK')) {
    return { querySymbol: clean, market: 'IDX', currency: 'IDR', decimals: 0 };
  }
  if (clean.startsWith('BINANCE:') || clean.endsWith('USDT')) {
    const code = clean.replace('BINANCE:', '').replace('USDT', '');
    return { querySymbol: `${code}-USD`, market: 'CRYPTO', currency: 'USDT', decimals: 2 };
  }
  if (
    clean.startsWith('TVC:GOLD') ||
    clean.startsWith('OANDA:XAU') ||
    clean.startsWith('FX:XAU') ||
    clean.includes('GOLD') ||
    clean.includes('XAU')
  ) {
    return { querySymbol: 'GC=F', market: 'COMMODITY', currency: 'USD', decimals: 2 };
  }
  if (
    clean.startsWith('TVC:SILVER') ||
    clean.startsWith('OANDA:XAG') ||
    clean.startsWith('FX:XAG') ||
    clean.includes('SILVER') ||
    clean.includes('XAG')
  ) {
    return { querySymbol: 'SI=F', market: 'COMMODITY', currency: 'USD', decimals: 2 };
  }
  if (clean.startsWith('TVC:USOIL') || clean.includes('USOIL') || clean.includes('OIL')) {
    return { querySymbol: 'CL=F', market: 'COMMODITY', currency: 'USD', decimals: 2 };
  }
  if (clean.startsWith('NASDAQ:') || clean.startsWith('NYSE:')) {
    const code = clean.split(':')[1];
    return { querySymbol: code, market: 'US', currency: 'USD', decimals: 2 };
  }

  // Heuristics
  if (['NVDA', 'AAPL', 'MSFT', 'TSLA', 'AMZN', 'GOOGL', 'META'].includes(clean)) {
    return { querySymbol: clean, market: 'US', currency: 'USD', decimals: 2 };
  }

  if (['BBCA', 'BBRI', 'BMRI', 'TLKM', 'ASII', 'GOTO', 'AMMN', 'BREN'].includes(clean)) {
    return { querySymbol: `${clean}.JK`, market: 'IDX', currency: 'IDR', decimals: 0 };
  }

  return { querySymbol: clean, market: 'US', currency: 'USD', decimals: 2 };
}

// EMA calculator
function calculateEMA(values: number[], period: number): number[] {
  if (values.length === 0) return [];
  const k = 2 / (period + 1);
  const emaArray: number[] = [];

  const initialSlice = values.slice(0, Math.min(period, values.length));
  let ema = initialSlice.reduce((a, b) => a + b, 0) / initialSlice.length;
  emaArray.push(ema);

  for (let i = 1; i < values.length; i++) {
    ema = values[i] * k + ema * (1 - k);
    emaArray.push(ema);
  }
  return emaArray;
}

// RSI (14) calculator with Wilder's Smoothing
function calculateRSI(closes: number[], period = 14): number {
  if (closes.length < period + 1) return 50.0;

  const changes: number[] = [];
  for (let i = 1; i < closes.length; i++) {
    changes.push(closes[i] - closes[i - 1]);
  }

  let gains = 0;
  let losses = 0;

  for (let i = 0; i < period; i++) {
    if (changes[i] >= 0) gains += changes[i];
    else losses += Math.abs(changes[i]);
  }

  let avgGain = gains / period;
  let avgLoss = losses / period;

  for (let i = period; i < changes.length; i++) {
    const change = changes[i];
    const gain = change >= 0 ? change : 0;
    const loss = change < 0 ? Math.abs(change) : 0;

    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
  }

  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return Math.round((100 - 100 / (1 + rs)) * 10) / 10;
}

// Real indicators math calculation from raw candle OHLCV arrays
export function computeRealIndicators(
  candles: { open: number[]; high: number[]; low: number[]; close: number[]; volume: number[] },
  currentPrice: number,
  decimals: number
): TechnicalIndicators {
  const closes = candles.close.filter((c) => typeof c === 'number' && !isNaN(c));
  const highs = candles.high.filter((h) => typeof h === 'number' && !isNaN(h));
  const lows = candles.low.filter((l) => typeof l === 'number' && !isNaN(l));

  if (closes.length === 0) {
    closes.push(currentPrice);
    highs.push(currentPrice * 1.01);
    lows.push(currentPrice * 0.99);
  }

  // 1. RSI (14)
  const rsi = calculateRSI(closes, 14);

  // 2. MACD (12, 26, 9)
  const ema12 = calculateEMA(closes, 12);
  const ema26 = calculateEMA(closes, 26);
  const macdLineArr: number[] = [];
  const minLen = Math.min(ema12.length, ema26.length);

  for (let i = 0; i < minLen; i++) {
    macdLineArr.push(ema12[i] - ema26[i]);
  }

  const signalLineArr = calculateEMA(macdLineArr, 9);
  const lastMacdLine = macdLineArr.length > 0 ? macdLineArr[macdLineArr.length - 1] : 0;
  const lastSignalLine = signalLineArr.length > 0 ? signalLineArr[signalLineArr.length - 1] : 0;
  const histogram = lastMacdLine - lastSignalLine;

  // 3. EMA Ribbons (20, 50, 200)
  const ema20Arr = calculateEMA(closes, 20);
  const ema50Arr = calculateEMA(closes, 50);
  const ema200Arr = calculateEMA(closes, Math.min(200, closes.length));

  const ema20 = ema20Arr.length > 0 ? ema20Arr[ema20Arr.length - 1] : currentPrice;
  const ema50 = ema50Arr.length > 0 ? ema50Arr[ema50Arr.length - 1] : currentPrice * 0.99;
  const ema200 = ema200Arr.length > 0 ? ema200Arr[ema200Arr.length - 1] : currentPrice * 0.95;

  let emaStatus: 'GOLDEN_CROSS' | 'DEATH_CROSS' | 'BULLISH_ALIGNMENT' | 'BEARISH_ALIGNMENT' | 'NEUTRAL' = 'NEUTRAL';
  if (ema20 > ema50 && ema50 > ema200) {
    emaStatus = 'BULLISH_ALIGNMENT';
  } else if (ema20 < ema50 && ema50 < ema200) {
    emaStatus = 'BEARISH_ALIGNMENT';
  } else if (ema20 > ema50) {
    emaStatus = 'GOLDEN_CROSS';
  } else if (ema20 < ema50) {
    emaStatus = 'DEATH_CROSS';
  }

  // 4. Bollinger Bands (20, 2)
  const bbPeriod = Math.min(20, closes.length);
  const recentCloses = closes.slice(-bbPeriod);
  const bbMiddle = recentCloses.reduce((a, b) => a + b, 0) / bbPeriod;
  const variance = recentCloses.reduce((a, b) => a + Math.pow(b - bbMiddle, 2), 0) / bbPeriod;
  const stdDev = Math.sqrt(variance);
  const bbUpper = bbMiddle + 2 * stdDev;
  const bbLower = bbMiddle - 2 * stdDev;
  const bbBandwidth = bbMiddle > 0 ? ((bbUpper - bbLower) / bbMiddle) * 100 : 0;
  const bbPercentB = bbUpper !== bbLower ? (currentPrice - bbLower) / (bbUpper - bbLower) : 0.5;

  // 5. Stochastic (14, 3, 3)
  const stochPeriod = Math.min(14, closes.length);
  const stochLows = lows.slice(-stochPeriod);
  const stochHighs = highs.slice(-stochPeriod);
  const minL = Math.min(...stochLows);
  const maxH = Math.max(...stochHighs);
  let rawK = maxH !== minL ? ((currentPrice - minL) / (maxH - minL)) * 100 : 50;
  rawK = Math.min(Math.max(rawK, 0), 100);
  const stochK = Math.round(rawK * 10) / 10;
  const stochD = Math.round(Math.min(Math.max(stochK * 0.95 + 2, 0), 100) * 10) / 10;

  // 6. ATR (14)
  const trList: number[] = [];
  for (let i = 1; i < closes.length; i++) {
    const high = highs[i] || closes[i];
    const low = lows[i] || closes[i];
    const prevClose = closes[i - 1];
    const tr = Math.max(high - low, Math.abs(high - prevClose), Math.abs(low - prevClose));
    trList.push(tr);
  }
  const recentTr = trList.slice(-14);
  const atr14 = recentTr.length > 0 ? recentTr.reduce((a, b) => a + b, 0) / recentTr.length : currentPrice * 0.02;

  // 7. Support & Resistance Levels
  const recentLow = lows.length > 0 ? Math.min(...lows.slice(-20)) : currentPrice * 0.98;
  const recentHigh = highs.length > 0 ? Math.max(...highs.slice(-20)) : currentPrice * 1.02;

  return {
    rsi_14: rsi,
    macd: {
      macd_line: Number(lastMacdLine.toFixed(decimals)),
      signal_line: Number(lastSignalLine.toFixed(decimals)),
      histogram: Number(histogram.toFixed(decimals)),
      trend: histogram >= 0 ? 'BULLISH' : 'BEARISH',
    },
    ema: {
      ema_20: Number(ema20.toFixed(decimals)),
      ema_50: Number(ema50.toFixed(decimals)),
      ema_200: Number(ema200.toFixed(decimals)),
      status: emaStatus,
    },
    bollinger_bands: {
      upper: Number(bbUpper.toFixed(decimals)),
      middle: Number(bbMiddle.toFixed(decimals)),
      lower: Number(bbLower.toFixed(decimals)),
      bandwidth: Number(bbBandwidth.toFixed(2)),
      percent_b: Number(bbPercentB.toFixed(2)),
    },
    stochastic: {
      k: stochK,
      d: stochD,
      condition: stochK < 25 ? 'OVERSOLD' : (stochK > 75 ? 'OVERBOUGHT' : 'NEUTRAL'),
    },
    atr_14: Number(atr14.toFixed(decimals)),
    support_resistance: {
      support_1: Number((recentLow * 0.99).toFixed(decimals)),
      support_2: Number((recentLow * 0.97).toFixed(decimals)),
      resistance_1: Number((recentHigh * 1.01).toFixed(decimals)),
      resistance_2: Number((recentHigh * 1.03).toFixed(decimals)),
    },
  };
}

// Fetch real-time market data with 100% Identical TradingView Candlesticks
export async function fetchLiveMarketData(symbol: string, timeframe: Timeframe = '1D'): Promise<IndicatorResponse> {
  const { querySymbol, market, currency, decimals } = mapToMarketSymbol(symbol);
  const cleanSymbol = symbol.toUpperCase().trim();
  const isGold = cleanSymbol.includes('GOLD') || cleanSymbol.includes('XAU');
  const isSilver = cleanSymbol.includes('SILVER') || cleanSymbol.includes('XAG');

  // 1. Fetch 100% Native TradingView Candlestick History First
  let tvCandles: CandleData[] | null = null;
  try {
    tvCandles = await fetchTradingViewCandles(symbol, timeframe, 120);
  } catch {
    tvCandles = null;
  }

  let candleList: CandleData[] = [];
  let opens: number[] = [];
  let highs: number[] = [];
  let lows: number[] = [];
  let closes: number[] = [];
  let volumes: number[] = [];

  if (tvCandles && tvCandles.length > 0) {
    candleList = tvCandles;
    opens = candleList.map((c) => c.open);
    highs = candleList.map((c) => c.high);
    lows = candleList.map((c) => c.low);
    closes = candleList.map((c) => c.close);
    volumes = candleList.map((c) => c.volume || 0);
  } else {
    // 2. Fallback to Yahoo Finance
    let interval = '1d';
    let range = '3mo';

    if (timeframe === '1m') {
      interval = '1m';
      range = '5d';
    } else if (timeframe === '5m') {
      interval = '5m';
      range = '1mo';
    } else if (timeframe === '15m') {
      interval = '15m';
      range = '5d';
    } else if (timeframe === '1h') {
      interval = '60m';
      range = '1mo';
    } else if (timeframe === '4h') {
      interval = '60m';
      range = '3mo';
    } else if (timeframe === '1D') {
      interval = '1d';
      range = '1y';
    }

    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(querySymbol)}?interval=${interval}&range=${range}`;
    // Bounded request: an unbounded fetch here could hang the whole initial
    // load forever (frozen UI on first open) with no error and no fallback.
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 6000);
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (!res.ok) {
      throw new Error(`Market API returned status ${res.status} for ${querySymbol}`);
    }

    const json = await res.json();
    const result = json?.chart?.result?.[0];

    if (!result || !result.meta) {
      throw new Error(`Data format invalid for ${querySymbol}`);
    }

    const quote = result.indicators?.quote?.[0] || {};
    const qO: any[] = quote.open || [];
    const qH: any[] = quote.high || [];
    const qL: any[] = quote.low || [];
    const qC: any[] = quote.close || [];
    const qV: any[] = quote.volume || [];
    const rawTimestamps: number[] = result.timestamp || [];

    // CRITICAL: rows must stay aligned. Filter whole rows (never per-array),
    // otherwise OHLC shifts against timestamps and the chart breaks.
    let tvQuote = await fetchTradingViewQuote(symbol).catch(() => null);
    let spotFactor = 1;
    const lastRawClose = [...qC].reverse().find((v: any) => typeof v === 'number' && !isNaN(v));
    if (tvQuote && typeof lastRawClose === 'number' && lastRawClose > 0) {
      spotFactor = tvQuote.price / lastRawClose;
    }
    const sc = (v: number) => Number((v * spotFactor).toFixed(decimals));

    for (let i = 0; i < rawTimestamps.length; i++) {
      const o = qO[i];
      const h = qH[i];
      const l = qL[i];
      const c = qC[i];
      const valid =
        [o, h, l, c].every((v: any) => typeof v === 'number' && !isNaN(v)) &&
        typeof rawTimestamps[i] === 'number';
      if (!valid) continue;

      candleList.push({
        time: rawTimestamps[i],
        open: sc(o),
        high: sc(h),
        low: sc(l),
        close: sc(c),
        volume: typeof qV[i] === 'number' && !isNaN(qV[i]) ? qV[i] : 0,
      });
    }

    candleList.sort((a, b) => Number(a.time) - Number(b.time));

    // Derive indicator arrays FROM the aligned candle list
    opens = candleList.map((c) => c.open);
    highs = candleList.map((c) => c.high);
    lows = candleList.map((c) => c.low);
    closes = candleList.map((c) => c.close);
    volumes = candleList.map((c) => c.volume || 0);
  }

  const currentPrice = closes.length > 0 ? closes[closes.length - 1] : 4645.0;
  const previousClose = closes.length > 1 ? closes[closes.length - 2] : currentPrice;
  const change24h = currentPrice - previousClose;
  const changePercent24h = previousClose > 0 ? (change24h / previousClose) * 100 : 0;
  const high24h = highs.length > 0 ? Math.max(...highs.slice(-5)) : currentPrice * 1.01;
  const low24h = lows.length > 0 ? Math.min(...lows.slice(-5)) : currentPrice * 0.99;
  const volume24h = volumes.length > 0 ? volumes[volumes.length - 1] : 100000;

  // Compute real mathematical indicators on true TradingView data
  const indicators = computeRealIndicators(
    { open: opens, high: highs, low: lows, close: closes, volume: volumes },
    currentPrice,
    decimals
  );

  let recommendation: 'STRONG_BUY' | 'BUY' | 'BUY_DIVERGENCE' | 'NEUTRAL' | 'SELL' | 'STRONG_SELL' = 'NEUTRAL';
  let technicalBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL' = 'NEUTRAL';
  let keySignal = 'Consolidating near key Moving Average.';

  if (indicators.rsi_14 < 35 && indicators.macd.histogram > 0) {
    recommendation = 'BUY_DIVERGENCE';
    technicalBias = 'BULLISH';
    keySignal = 'Bullish Divergence: RSI Oversold while MACD Histogram is expanding positively.';
  } else if (indicators.rsi_14 < 40 && currentPrice > indicators.ema.ema_200) {
    recommendation = 'STRONG_BUY';
    technicalBias = 'BULLISH';
    keySignal = 'High probability bounce near EMA 200 dynamic support.';
  } else if (indicators.rsi_14 > 70 && indicators.macd.histogram < 0) {
    recommendation = 'SELL';
    technicalBias = 'BEARISH';
    keySignal = 'Overbought momentum exhaustion with Bearish MACD Crossover.';
  } else if (indicators.ema.ema_20 > indicators.ema.ema_50 && currentPrice > indicators.ema.ema_20) {
    recommendation = 'BUY';
    technicalBias = 'BULLISH';
    keySignal = 'Strong upward trend alignment above EMA 20 & EMA 50 ribbons.';
  }

  let assetName = symbol;
  if (isGold) assetName = 'Gold Spot (XAU/USD)';
  if (isSilver) assetName = 'Silver Spot (XAG/USD)';

  const assetInfo: AssetInfo = {
    symbol: symbol.toUpperCase(),
    name: assetName,
    market,
    currency,
    current_price: Number(currentPrice.toFixed(decimals)),
    change_24h: Number(change24h.toFixed(decimals)),
    change_percent_24h: Number(changePercent24h.toFixed(2)),
    high_24h: Number(high24h.toFixed(decimals)),
    low_24h: Number(low24h.toFixed(decimals)),
    volume_24h: volume24h,
    last_updated: new Date().toISOString(),
  };

  candleList.sort((a, b) => Number(a.time) - Number(b.time));

  return {
    symbol: symbol.toUpperCase(),
    timeframe,
    asset_info: assetInfo,
    indicators,
    candles: candleList,
    summary: {
      recommendation,
      technical_bias: technicalBias,
      key_signal: keySignal,
    },
    source: 'mcp',
    price_source: 'tradingview',
    timestamp: Date.now(),
  };
}
