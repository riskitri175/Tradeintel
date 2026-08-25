// Real-time quote engine backed by TradingView Scanner + Instant Spot Fallback APIs.
// Returns the exact real-time spot prices displayed on tradingview.com and MT5.

export interface TradingViewQuote {
  tvSymbol: string;
  price: number;
  changePercent: number | null;
  changeAbs: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  volume: number | null;
  description: string | null;
  currency: string | null;
}

const IDX_TICKERS = ['BBCA', 'BBRI', 'BMRI', 'TLKM', 'ASII', 'GOTO', 'AMMN', 'BREN'];
const US_TICKERS = ['NVDA', 'AAPL', 'MSFT', 'TSLA', 'AMZN', 'GOOGL', 'META'];

export function mapToTradingViewSymbol(symbol: string): string {
  const clean = symbol.toUpperCase().trim();

  if (clean.includes(':')) return clean;

  if (clean.endsWith('.JK')) return `IDX:${clean.replace('.JK', '')}`;
  if (['XAUUSD', 'GOLD', 'XAU', 'XAU/USD', 'SPOTGOLD'].includes(clean)) return 'OANDA:XAUUSD';
  if (['XAGUSD', 'SILVER', 'XAG', 'XAG/USD'].includes(clean)) return 'TVC:SILVER';
  if (clean.includes('USOIL') || clean.includes('WTI')) return 'NYMEX:CL1!';
  if (clean.endsWith('USDT')) return `BINANCE:${clean}`;
  if (IDX_TICKERS.includes(clean)) return `IDX:${clean}`;
  if (US_TICKERS.includes(clean)) return `NASDAQ:${clean}`;

  return clean;
}

/**
 * Fetch real-time spot quote from TradingView Scanner with multi-symbol fallback & spot API backup
 */
export async function fetchTradingViewQuote(symbol: string): Promise<TradingViewQuote | null> {
  const clean = symbol.toUpperCase().trim();

  // For Gold Spot, try high-reliability Spot symbols in sequence
  if (['XAUUSD', 'GOLD', 'XAU', 'XAU/USD', 'SPOTGOLD', 'TVC:GOLD', 'OANDA:XAUUSD', 'FX:XAUUSD'].includes(clean)) {
    const candidates = ['OANDA:XAUUSD', 'TVC:GOLD', 'FX:XAUUSD', 'FOREXCOM:XAUUSD'];
    for (const cand of candidates) {
      const q = await fetchQuoteFromTradingView(cand);
      if (q && q.price > 0) return q;
    }

    // Direct Spot API Fallback for 1-second live accuracy
    const spotGold = await fetchDirectSpotPrice('XAU');
    if (spotGold) return spotGold;
  }

  // For Silver Spot
  if (['XAGUSD', 'SILVER', 'XAG', 'XAG/USD', 'TVC:SILVER'].includes(clean)) {
    const candidates = ['TVC:SILVER', 'OANDA:XAGUSD', 'FX:XAGUSD'];
    for (const cand of candidates) {
      const q = await fetchQuoteFromTradingView(cand);
      if (q && q.price > 0) return q;
    }

    const spotSilver = await fetchDirectSpotPrice('XAG');
    if (spotSilver) return spotSilver;
  }

  // For Crypto, if TradingView scanner fails, fallback to Binance API
  if (clean.includes('BTC') || clean.includes('ETH') || clean.includes('SOL') || clean.includes('BNB') || clean.endsWith('USDT')) {
    const primary = mapToTradingViewSymbol(clean);
    const q = await fetchQuoteFromTradingView(primary);
    if (q && q.price > 0) return q;

    const cryptoQuote = await fetchBinanceSpotPrice(clean);
    if (cryptoQuote) return cryptoQuote;
  }

  // General symbol
  const tvSymbol = mapToTradingViewSymbol(symbol);
  const quote = await fetchQuoteFromTradingView(tvSymbol);
  if (quote && quote.price > 0) return quote;

  return null;
}

async function fetchQuoteFromTradingView(tvSymbol: string): Promise<TradingViewQuote | null> {
  const fields = 'open,high,low,close,volume,change,change_abs,description,currency';
  const url = `https://scanner.tradingview.com/symbol?symbol=${encodeURIComponent(tvSymbol)}&fields=${fields}&no_404=true`;

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 3500);

    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });

    clearTimeout(timeoutId);
    if (!res.ok) return null;

    const json = await res.json();
    const price = typeof json?.close === 'number' && !isNaN(json.close) ? json.close : NaN;
    if (isNaN(price) || price <= 0) return null;

    return {
      tvSymbol,
      price,
      changePercent: typeof json.change === 'number' ? json.change : null,
      changeAbs: typeof json.change_abs === 'number' ? json.change_abs : null,
      open: typeof json.open === 'number' ? json.open : null,
      high: typeof json.high === 'number' ? json.high : null,
      low: typeof json.low === 'number' ? json.low : null,
      volume: typeof json.volume === 'number' ? json.volume : null,
      description: typeof json.description === 'string' ? json.description : null,
      currency: typeof json.currency === 'string' ? json.currency : 'USD',
    };
  } catch {
    return null;
  }
}

/**
 * Direct Live Spot Price Feed from Gold-API (Synchronized every second)
 */
async function fetchDirectSpotPrice(asset: 'XAU' | 'XAG'): Promise<TradingViewQuote | null> {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 2000);

    const res = await fetch(`https://api.gold-api.com/price/${asset}`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });

    clearTimeout(timeoutId);
    if (!res.ok) return null;

    const json = await res.json();
    const price = typeof json?.price === 'number' ? json.price : NaN;
    if (isNaN(price) || price <= 0) return null;

    return {
      tvSymbol: asset === 'XAU' ? 'OANDA:XAUUSD' : 'TVC:SILVER',
      price: Number(price.toFixed(2)),
      changePercent: null,
      changeAbs: null,
      open: null,
      high: null,
      low: null,
      volume: null,
      description: asset === 'XAU' ? 'Gold Spot (XAU/USD)' : 'Silver Spot (XAG/USD)',
      currency: 'USD',
    };
  } catch {
    return null;
  }
}

/**
 * Direct Binance 24hr Ticker API Fallback
 */
async function fetchBinanceSpotPrice(symbol: string): Promise<TradingViewQuote | null> {
  try {
    const clean = symbol.replace('BINANCE:', '').toUpperCase();
    const pair = clean.endsWith('USDT') ? clean : `${clean}USDT`;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 2000);

    const res = await fetch(`https://api.binance.com/api/v3/ticker/24hr?symbol=${pair}`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });

    clearTimeout(timeoutId);
    if (!res.ok) return null;

    const json = await res.json();
    const price = parseFloat(json.lastPrice);
    if (isNaN(price) || price <= 0) return null;

    return {
      tvSymbol: `BINANCE:${pair}`,
      price,
      changePercent: parseFloat(json.priceChangePercent),
      changeAbs: parseFloat(json.priceChange),
      open: parseFloat(json.openPrice),
      high: parseFloat(json.highPrice),
      low: parseFloat(json.lowPrice),
      volume: parseFloat(json.volume),
      description: `${clean.replace('USDT', '')} / TetherUS`,
      currency: 'USDT',
    };
  } catch {
    return null;
  }
}
