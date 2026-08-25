import { AssetInfo, AssetMarket, IndicatorResponse, Timeframe } from '../../types';

export interface SymbolMetadata {
  symbol: string;
  name: string;
  market: AssetMarket;
  currency: string;
  basePrice: number;
  decimals: number;
  category: string;
}

export const SUPPORTED_SYMBOLS: SymbolMetadata[] = [
  // IDX (Indonesia Stock Exchange)
  { symbol: 'IDX:BBCA', name: 'Bank Central Asia Tbk', market: 'IDX', currency: 'IDR', basePrice: 10200, decimals: 0, category: 'Banking' },
  { symbol: 'IDX:BBRI', name: 'Bank Rakyat Indonesia Tbk', market: 'IDX', currency: 'IDR', basePrice: 4850, decimals: 0, category: 'Banking' },
  { symbol: 'IDX:BMRI', name: 'Bank Mandiri (Persero) Tbk', market: 'IDX', currency: 'IDR', basePrice: 6500, decimals: 0, category: 'Banking' },
  { symbol: 'IDX:TLKM', name: 'Telkom Indonesia Tbk', market: 'IDX', currency: 'IDR', basePrice: 2890, decimals: 0, category: 'Telecommunication' },
  { symbol: 'IDX:ASII', name: 'Astra International Tbk', market: 'IDX', currency: 'IDR', basePrice: 5125, decimals: 0, category: 'Conglomerate' },
  { symbol: 'IDX:GOTO', name: 'GoTo Gojek Tokopedia Tbk', market: 'IDX', currency: 'IDR', basePrice: 54, decimals: 0, category: 'Technology' },
  { symbol: 'IDX:AMMN', name: 'Amman Mineral Internasional', market: 'IDX', currency: 'IDR', basePrice: 9450, decimals: 0, category: 'Mining & Metals' },
  { symbol: 'IDX:BREN', name: 'Barito Renewables Energy', market: 'IDX', currency: 'IDR', basePrice: 7100, decimals: 0, category: 'Energy' },
  
  // US / NASDAQ / NYSE Stocks
  { symbol: 'NASDAQ:NVDA', name: 'NVIDIA Corporation', market: 'US', currency: 'USD', basePrice: 128.50, decimals: 2, category: 'Semiconductors' },
  { symbol: 'NASDAQ:AAPL', name: 'Apple Inc.', market: 'US', currency: 'USD', basePrice: 224.25, decimals: 2, category: 'Technology' },
  { symbol: 'NASDAQ:MSFT', name: 'Microsoft Corporation', market: 'US', currency: 'USD', basePrice: 418.00, decimals: 2, category: 'Software' },
  { symbol: 'NASDAQ:TSLA', name: 'Tesla, Inc.', market: 'US', currency: 'USD', basePrice: 215.30, decimals: 2, category: 'Automotive / EV' },
  { symbol: 'NASDAQ:AMZN', name: 'Amazon.com Inc.', market: 'US', currency: 'USD', basePrice: 178.60, decimals: 2, category: 'E-Commerce / Cloud' },
  { symbol: 'NASDAQ:GOOGL', name: 'Alphabet Inc.', market: 'US', currency: 'USD', basePrice: 165.40, decimals: 2, category: 'Internet Services' },
  
  // Crypto (Binance)
  { symbol: 'BINANCE:BTCUSDT', name: 'Bitcoin / TetherUS', market: 'CRYPTO', currency: 'USDT', basePrice: 64250.00, decimals: 2, category: 'Layer 1' },
  { symbol: 'BINANCE:ETHUSDT', name: 'Ethereum / TetherUS', market: 'CRYPTO', currency: 'USDT', basePrice: 2750.50, decimals: 2, category: 'Smart Contracts' },
  { symbol: 'BINANCE:SOLUSDT', name: 'Solana / TetherUS', market: 'CRYPTO', currency: 'USDT', basePrice: 145.80, decimals: 2, category: 'Layer 1' },
  { symbol: 'BINANCE:BNBUSDT', name: 'BNB / TetherUS', market: 'CRYPTO', currency: 'USDT', basePrice: 575.20, decimals: 2, category: 'Exchange Token' },
  
  // Commodity / Forex Spot (TradingView & MT5 Spot)
  { symbol: 'XAUUSD', name: 'Gold Spot (XAU/USD)', market: 'COMMODITY', currency: 'USD', basePrice: 4646.00, decimals: 2, category: 'Precious Metals' },
  { symbol: 'TVC:GOLD', name: 'Gold Spot (XAU/USD)', market: 'COMMODITY', currency: 'USD', basePrice: 4646.00, decimals: 2, category: 'Precious Metals' },
  { symbol: 'XAGUSD', name: 'Silver Spot (XAG/USD)', market: 'COMMODITY', currency: 'USD', basePrice: 69.10, decimals: 2, category: 'Precious Metals' },
  { symbol: 'TVC:SILVER', name: 'Silver Spot (XAG/USD)', market: 'COMMODITY', currency: 'USD', basePrice: 69.10, decimals: 2, category: 'Precious Metals' },
  { symbol: 'TVC:USOIL', name: 'Crude Oil WTI', market: 'COMMODITY', currency: 'USD', basePrice: 75.60, decimals: 2, category: 'Energy' }
];

export function findSymbolMetadata(symbolQuery: string): SymbolMetadata {
  const clean = symbolQuery.toUpperCase().trim();
  const matched = SUPPORTED_SYMBOLS.find(s => s.symbol.toUpperCase() === clean || s.symbol.toUpperCase().endsWith(`:${clean}`));
  if (matched) return matched;

  // Fallback heuristic for ad-hoc symbols
  const parts = clean.split(':');
  const sym = parts[1] || parts[0];
  let market: AssetMarket = 'IDX';
  let currency = 'IDR';
  let basePrice = 1000;

  if (clean.startsWith('BINANCE:') || clean.endsWith('USDT')) {
    market = 'CRYPTO';
    currency = 'USDT';
    basePrice = 10;
  } else if (clean.startsWith('NASDAQ:') || clean.startsWith('NYSE:')) {
    market = 'US';
    currency = 'USD';
    basePrice = 150;
  } else if (clean.startsWith('TVC:') || clean.includes('GOLD') || clean.includes('OIL')) {
    market = 'COMMODITY';
    currency = 'USD';
    basePrice = 2500;
  }

  return {
    symbol: clean.includes(':') ? clean : `${market}:${clean}`,
    name: sym,
    market,
    currency,
    basePrice,
    decimals: currency === 'IDR' ? 0 : 2,
    category: 'General'
  };
}

export function generateIndicatorData(symbol: string, timeframe: Timeframe = '1D'): IndicatorResponse {
  const meta = findSymbolMetadata(symbol);
  
  // Seed random variation based on symbol + timeframe
  const seed = (symbol + timeframe).split('').reduce((acc, c) => acc + c.charCodeAt(0), 0);
  const pseudoRand = (offset: number) => {
    const x = Math.sin(seed + offset) * 10000;
    return x - Math.floor(x);
  };

  const priceFluctuation = (pseudoRand(1) - 0.48) * 0.04;
  const currentPrice = meta.basePrice * (1 + priceFluctuation);
  const changePercent = (pseudoRand(2) - 0.45) * 4.5;
  const change24h = (currentPrice * changePercent) / 100;
  const high24h = currentPrice * (1 + Math.abs(pseudoRand(3) * 0.025));
  const low24h = currentPrice * (1 - Math.abs(pseudoRand(4) * 0.025));
  const volume24h = Math.floor(pseudoRand(5) * 5000000 + 500000);

  // Indicators calculations
  const rsi = Math.round((30 + pseudoRand(6) * 45) * 10) / 10;
  const macdLine = (pseudoRand(7) - 0.45) * (meta.basePrice * 0.015);
  const signalLine = (pseudoRand(8) - 0.45) * (meta.basePrice * 0.015);
  const histogram = macdLine - signalLine;

  const ema20 = currentPrice * (1 + (pseudoRand(9) - 0.5) * 0.01);
  const ema50 = currentPrice * (1 - (pseudoRand(10) * 0.02));
  const ema200 = currentPrice * (1 - (pseudoRand(11) * 0.05));

  const bbMiddle = ema20;
  const bbStd = currentPrice * 0.025;
  const bbUpper = bbMiddle + (bbStd * 2);
  const bbLower = bbMiddle - (bbStd * 2);
  const bbBandwidth = ((bbUpper - bbLower) / bbMiddle) * 100;
  const bbPercentB = (currentPrice - bbLower) / (bbUpper - bbLower);

  const stochK = Math.round((20 + pseudoRand(12) * 65) * 10) / 10;
  const stochD = Math.round((stochK + (pseudoRand(13) - 0.5) * 8) * 10) / 10;

  const atr14 = currentPrice * (0.015 + pseudoRand(14) * 0.02);

  const support1 = Math.round(low24h * 0.985);
  const support2 = Math.round(low24h * 0.96);
  const resistance1 = Math.round(high24h * 1.015);
  const resistance2 = Math.round(high24h * 1.04);

  // Bias and recommendation heuristic
  let recommendation: 'STRONG_BUY' | 'BUY' | 'BUY_DIVERGENCE' | 'NEUTRAL' | 'SELL' | 'STRONG_SELL' = 'NEUTRAL';
  let technicalBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL' = 'NEUTRAL';
  let keySignal = 'Consolidating near key Moving Average.';

  if (rsi < 36 && histogram > 0) {
    recommendation = 'BUY_DIVERGENCE';
    technicalBias = 'BULLISH';
    keySignal = 'Bullish Divergence detected: RSI Oversold while MACD Histogram turns positive.';
  } else if (rsi < 40 && currentPrice > ema200) {
    recommendation = 'STRONG_BUY';
    technicalBias = 'BULLISH';
    keySignal = 'High probability pullback bounce near EMA 200 support.';
  } else if (rsi > 70 && histogram < 0) {
    recommendation = 'SELL';
    technicalBias = 'BEARISH';
    keySignal = 'Overbought exhaustion with MACD Bearish Crossover.';
  } else if (ema20 > ema50 && currentPrice > ema20) {
    recommendation = 'BUY';
    technicalBias = 'BULLISH';
    keySignal = 'Golden trend continuation above EMA 20 & EMA 50.';
  }

  const assetInfo: AssetInfo = {
    symbol: meta.symbol,
    name: meta.name,
    market: meta.market,
    currency: meta.currency,
    current_price: Number(currentPrice.toFixed(meta.decimals)),
    change_24h: Number(change24h.toFixed(meta.decimals)),
    change_percent_24h: Number(changePercent.toFixed(2)),
    high_24h: Number(high24h.toFixed(meta.decimals)),
    low_24h: Number(low24h.toFixed(meta.decimals)),
    volume_24h: volume24h,
    last_updated: new Date().toISOString(),
  };

  return {
    symbol: meta.symbol,
    timeframe,
    asset_info: assetInfo,
    indicators: {
      rsi_14: rsi,
      macd: {
        macd_line: Number(macdLine.toFixed(meta.decimals)),
        signal_line: Number(signalLine.toFixed(meta.decimals)),
        histogram: Number(histogram.toFixed(meta.decimals)),
        trend: histogram >= 0 ? 'BULLISH' : 'BEARISH',
      },
      ema: {
        ema_20: Number(ema20.toFixed(meta.decimals)),
        ema_50: Number(ema50.toFixed(meta.decimals)),
        ema_200: Number(ema200.toFixed(meta.decimals)),
        status: ema20 > ema50 && ema50 > ema200 ? 'BULLISH_ALIGNMENT' : (ema20 < ema50 ? 'DEATH_CROSS' : 'GOLDEN_CROSS'),
      },
      bollinger_bands: {
        upper: Number(bbUpper.toFixed(meta.decimals)),
        middle: Number(bbMiddle.toFixed(meta.decimals)),
        lower: Number(bbLower.toFixed(meta.decimals)),
        bandwidth: Number(bbBandwidth.toFixed(2)),
        percent_b: Number(bbPercentB.toFixed(2)),
      },
      stochastic: {
        k: stochK,
        d: stochD,
        condition: stochK < 25 ? 'OVERSOLD' : (stochK > 75 ? 'OVERBOUGHT' : 'NEUTRAL'),
      },
      atr_14: Number(atr14.toFixed(meta.decimals)),
      support_resistance: {
        support_1: support1,
        support_2: support2,
        resistance_1: resistance1,
        resistance_2: resistance2,
      },
    },
    summary: {
      recommendation,
      technical_bias: technicalBias,
      key_signal: keySignal,
    },
    candles: Array.from({ length: 30 }).map((_, idx) => {
      // Space candles according to the active timeframe so simulated charts
      // look correct on intraday timeframes too (1m, 5m, ...).
      const stepMs =
        timeframe === '1m'
          ? 60_000
          : timeframe === '5m'
            ? 300_000
            : timeframe === '15m'
              ? 900_000
              : timeframe === '1h'
                ? 3_600_000
                : timeframe === '4h'
                  ? 14_400_000
                  : 86_400_000;
      const t = Math.floor((Date.now() - (29 - idx) * stepMs) / 1000);
      const c = meta.basePrice * (1 + (pseudoRand(idx + 15) - 0.48) * 0.05);
      const o = c * (1 + (pseudoRand(idx + 16) - 0.5) * 0.02);
      const h = Math.max(o, c) * (1 + Math.abs(pseudoRand(idx + 17) * 0.015));
      const l = Math.min(o, c) * (1 - Math.abs(pseudoRand(idx + 18) * 0.015));
      return {
        time: t,
        open: Number(o.toFixed(meta.decimals)),
        high: Number(h.toFixed(meta.decimals)),
        low: Number(l.toFixed(meta.decimals)),
        close: Number(c.toFixed(meta.decimals)),
        volume: Math.floor(pseudoRand(idx + 19) * 2000000 + 100000),
      };
    }),
    source: 'fallback',
    timestamp: Date.now(),
  };
}
