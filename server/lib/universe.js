// ─────────────────────────────────────────────────────────────────────────────
// TradeIntel Universe & Bulk Market Scanner (REQ-2.2)
// Universe: IDX 500+ (dinamis), US Top 100, Crypto Top 50, Gold — via TradingView
// Scanner API (1 request = seluruh pasar + kolom teknikal/fundamental).
// ─────────────────────────────────────────────────────────────────────────────

const BULK_CACHE_TTL_MS = 90 * 1000;
const bulkCache = new Map(); // market -> { at, rows }

// Kolom teknikal + fundamental yang dipakai screener (semua dari 1 request)
export const SCAN_COLUMNS = [
  'name', 'close', 'change', 'volume', 'market_cap_basic',
  'price_earnings_ttm', 'dividends_yield_current',
  'RSI', 'MACD.macd', 'MACD.signal', 'EMA20', 'EMA50', 'EMA200',
  'ATR', 'Stoch.K', 'Stoch.D', 'relative_volume_10d_calc', 'Recommend.All',
];

const MARKET_CONFIG = {
  IDX: {
    tvMarket: 'indonesia',
    filter: [{ left: 'type', operation: 'equal', right: 'stock' }],
    // Market-cap desc = large cap likuid dulu; volume share IDX menyesatkan
    // (saham lapis kecil bisa ber-volume saham raksasa).
    sort: { sortBy: 'market_cap_basic', sortOrder: 'desc' },
    range: [0, 900],
    currency: 'IDR',
    decimals: 0,
  },
  US: {
    tvMarket: 'america',
    filter: [{ left: 'type', operation: 'equal', right: 'stock' }],
    sort: { sortBy: 'market_cap_basic', sortOrder: 'desc' },
    range: [0, 100],
    currency: 'USD',
    decimals: 2,
  },
  CRYPTO: {
    tvMarket: 'crypto',
    // Sort volume TV penuh pasangan DEX eksotik — batasi ke exchange mayor,
    // lalu bersihkan varian fiat/stable & dedupe per aset di sisi JS.
    filter: [{ left: 'exchange', operation: 'in_range', right: ['BINANCE', 'COINBASE', 'KRAKEN', 'BITSTAMP', 'OKX', 'BYBIT', 'BITFINEX', 'GEMINI'] }],
    sort: { sortBy: 'volume', sortOrder: 'desc' },
    range: [0, 400],
    currency: 'USDT',
    decimals: 2,
  },
};

function num(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** Mapping simbol extension -> { querySymbol, market } untuk kebutuhan news/plan. */
export function mapToMarketSymbol(symbol) {
  const clean = String(symbol || '').toUpperCase().trim();
  if (clean.startsWith('IDX:') || clean.endsWith('.JK')) {
    return { querySymbol: `${clean.replace('IDX:', '').replace('.JK', '')}.JK`, market: 'IDX', currency: 'IDR' };
  }
  if (clean.startsWith('BINANCE:') || clean.endsWith('USDT') || clean.includes('-USD')) {
    const base = clean.replace('BINANCE:', '').replace('USDT', '').split('-')[0];
    return { querySymbol: `${base}-USD`, market: 'CRYPTO', currency: 'USDT' };
  }
  if (clean.includes('GOLD') || clean.includes('XAU')) {
    return { querySymbol: 'GC=F', market: 'COMMODITY', currency: 'USD' };
  }
  if (clean.startsWith('NASDAQ:') || clean.startsWith('NYSE:') || clean.startsWith('AMEX:')) {
    return { querySymbol: clean.split(':')[1], market: 'US', currency: 'USD' };
  }
  return { querySymbol: clean, market: 'US', currency: 'USD' };
}

/**
 * Bulk snapshot satu pasar penuh dalam SATU request TradingView Scanner.
 * @returns {Promise<Array<object>>} baris ternormalisasi
 */
export async function scanBulk(marketKey) {
  const hit = bulkCache.get(marketKey);
  if (hit && Date.now() - hit.at < BULK_CACHE_TTL_MS) return hit.rows;

  const conf = MARKET_CONFIG[marketKey];
  if (!conf) throw new Error(`Unknown market "${marketKey}"`);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  let rows;
  try {
    const res = await fetch(`https://scanner.tradingview.com/${conf.tvMarket}/scan`, {
      method: 'POST',
      headers: {
        Origin: 'https://www.tradingview.com',
        Referer: 'https://www.tradingview.com/',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        markets: [conf.tvMarket],
        symbols: { tickers: [], query: { types: [] }, groups: [] },
        columns: SCAN_COLUMNS,
        sort: conf.sort,
        range: conf.range,
        filter: conf.filter,
      }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`Scanner status ${res.status}`);
    const j = await res.json();
    const data = Array.isArray(j?.data) ? j.data : [];

    rows = data
      .map((row) => {
        const d = Array.isArray(row.d) ? row.d : [];
        // urutan sesuai SCAN_COLUMNS
        const [
          name, close, change, volume, mktCap,
          per, divYield, rsi, macdLine, macdSignal, ema20, ema50, ema200,
          atr, stochK, stochD, relVolume, recommendAll,
        ] = d;

        if (!num(close)) return null;
        const tvSym = String(row.s || '');
        const parts = tvSym.split(':');
        const code = (parts[parts.length - 1] || tvSym).toUpperCase();

        return {
          symbol: tvSym.toUpperCase(),
          code,
          name: String(name ?? code),
          price: close,
          change_pct: num(change) ?? 0,
          volume: num(volume) ?? 0,
          market_cap: num(mktCap),
          per: num(per),
          dividend_yield: num(divYield),
          rsi_14: num(rsi) ?? 50,
          macd_line: num(macdLine) ?? 0,
          macd_signal_line: num(macdSignal) ?? 0,
          macd_histogram: (num(macdLine) ?? 0) - (num(macdSignal) ?? 0),
          ema_20: num(ema20),
          ema_50: num(ema50),
          ema_200: num(ema200),
          atr_14: num(atr) ?? close * 0.02,
          stoch_k: num(stochK) ?? 50,
          stoch_d: num(stochD) ?? 50,
          relative_volume: num(relVolume) ?? null,
          recommend_all: num(recommendAll),
          currency: conf.currency,
          market: marketKey,
        };
      })
      .filter(Boolean);

    if (rows.length === 0) throw new Error('Scanner returned empty dataset');

    // Buang instrumen turunan (preferred "JPM/PC", warrants, unit) dari semua pasar
    rows = rows.filter((r) => !r.code.includes('/'));

    if (marketKey === 'CRYPTO') {
      // Hanya pair spot USDT/USD — buang varian TRY/BRL/USDC/futures, lalu
      // dedupe per aset dasar (occurrence pertama = volume tertinggi).
      const seenBase = new Set();
      const STABLES = new Set(['USDC', 'FDUSD', 'TUSD', 'DAI', 'USDP', 'BUSD', 'EUR', 'AEUR']);
      // Prioritas exchange agar pair kanonik (BINANCE/COINBASE) menang dedupe
      const EXCHANGE_PRIORITY = { BINANCE: 0, COINBASE: 1, KRAKEN: 2, BITSTAMP: 3, OKX: 4, BYBIT: 5, BITFINEX: 6, GEMINI: 7 };
      rows.sort((a, b) => {
        const pa = EXCHANGE_PRIORITY[a.symbol.split(':')[0]] ?? 99;
        const pb = EXCHANGE_PRIORITY[b.symbol.split(':')[0]] ?? 99;
        return pa - pb;
      });
      rows = rows.filter((r) => {
        if (r.code.includes('_') || r.code.endsWith('.P')) return false;
        const m = r.code.match(/^(.+?)(USDT|USD)$/);
        if (!m) return false;
        const base = m[1];
        if (!/^[A-Z0-9]{2,6}$/.test(base)) return false;
        if (STABLES.has(base)) return false;
        if (seenBase.has(base)) return false;
        seenBase.add(base);
        return true;
      });
      // Kembalikan urutan volume setelah sorting prioritas exchange
      rows.sort((a, b) => b.volume - a.volume);
      rows = rows.slice(0, 50);
      if (rows.length === 0) throw new Error('Scanner returned no major exchange pairs');
    }

    bulkCache.set(marketKey, { at: Date.now(), rows });
    return rows;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fundamental snapshot satu simbol (get_fundamentals) via scanner lookup.
 */
export async function getFundamentals(symbolRaw) {
  const mapped = mapToMarketSymbol(symbolRaw);
  if (mapped.market === 'COMMODITY') {
    return { symbol: symbolRaw.toUpperCase(), note: 'Komoditas tidak memiliki fundamental saham.', per: null, dividend_yield: null, market_cap: null };
  }
  const marketKey = mapped.market;
  const rows = await scanBulk(marketKey);
  const targetCode = mapped.querySymbol.replace('.JK', '').toUpperCase();
  const row = rows.find((r) => r.code === targetCode) ||
    rows.find((r) => r.symbol === symbolRaw.toUpperCase());
  if (!row) throw new Error(`${symbolRaw} tidak ditemukan di universe ${marketKey}`);
  return {
    symbol: row.symbol,
    name: row.name,
    market: row.market,
    price: row.price,
    per: row.per,
    dividend_yield: row.dividend_yield,
    market_cap: row.market_cap,
    relative_volume: row.relative_volume,
    fetched_at: Date.now(),
  };
}
