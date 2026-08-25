/**
 * NLP Query Parser (REQ-4.2)
 * Menerjemahkan query bahasa alami (ID/EN) menjadi NlpFilter
 * yang bisa dieksekusi oleh scan_market / ScreenerView.
 *
 * Tanpa dependency LLM — keyword-based + regex pattern matching.
 * Bisa di-upgrade ke LLM-powered nanti (ganti parseNLQuery → call LLM).
 */

import type { ScanMarket, NlpFilter } from '../types';

// ── Market Detection ────────────────────────────────────────────────────────

const MARKET_KEYWORDS: Record<ScanMarket, string[]> = {
  IDX: ['idx', 'ihsg', 'jakarta', 'saham indonesia', 'emiten', 'jkse', 'befi'],
  US: ['us', 'america', 'american', 'nasdaq', 'nyse', 'wall street', 'saham amerika'],
  CRYPTO: ['crypto', 'kripto', 'bitcoin', 'btc', 'eth', 'ethereum', 'binance', 'coinbase', 'defi', 'token'],
  GOLD: ['gold', 'emas', 'xau', 'xauusd', 'precious metal', 'logam mulia'],
};

function detectMarket(text: string): ScanMarket | undefined {
  const lower = text.toLowerCase();
  for (const [market, keywords] of Object.entries(MARKET_KEYWORDS)) {
    for (const kw of keywords) {
      if (lower.includes(kw)) return market as ScanMarket;
    }
  }
  return undefined;
}

// ── Sector Detection ────────────────────────────────────────────────────────

const SECTOR_KEYWORDS: Record<string, string[]> = {
  banking: ['bank', 'banking', 'perbankan', 'financial', 'keuangan'],
  tech: ['tech', 'teknologi', 'technology', 'digital', 'software', 'saas'],
  energy: ['energy', 'energi', 'oil', 'minyak', 'gas', 'coal', 'batu bara'],
  mining: ['mining', 'tambang', 'mineral', 'nickel', 'nikel'],
  consumer: ['consumer', 'ritel', 'retail', 'fmcg', 'makanan', 'food'],
  property: ['property', 'properti', 'real estate', 'realestate'],
  telco: ['telco', 'telekomunikasi', 'telecom', 'seluler'],
  healthcare: ['health', 'farmasi', 'pharma', 'medical', 'kesehatan'],
  auto: ['auto', 'otomotif', 'automotive', 'motor', 'mobil'],
  plantations: ['plantation', 'perkebunan', 'sawit', 'palm', 'agriculture'],
};

function detectSectors(text: string): string[] | undefined {
  const lower = text.toLowerCase();
  const found: string[] = [];
  for (const [sector, keywords] of Object.entries(SECTOR_KEYWORDS)) {
    for (const kw of keywords) {
      if (lower.includes(kw)) { found.push(sector); break; }
    }
  }
  return found.length > 0 ? found : undefined;
}

// ── Indicator Extraction ────────────────────────────────────────────────────

interface IndicatorPattern {
  field: string;
  pattern: RegExp;
  op: '<' | '>' | '<=' | '>=' | '==' | 'between';
  extractValue: (m: RegExpMatchArray) => number;
  extractValue2?: (m: RegExpMatchArray) => number;
}

const INDICATOR_PATTERNS: IndicatorPattern[] = [
  // RSI
  {
    field: 'rsi_14',
    pattern: /rsi\s*(?:14)?\s*(?:adalah|is|di|was|currently)?\s*(?:bawah|below|kurang dari|less than|under|<)\s*(\d+(?:\.\d+)?)/i,
    op: '<',
    extractValue: (m) => parseFloat(m[1]),
  },
  {
    field: 'rsi_14',
    pattern: /rsi\s*(?:14)?\s*(?:adalah|is|di|was|currently)?\s*(?:atas|above|lebih dari|more than|over|>)\s*(\d+(?:\.\d+)?)/i,
    op: '>',
    extractValue: (m) => parseFloat(m[1]),
  },
  {
    field: 'rsi_14',
    pattern: /rsi\s*(?:14)?\s*(?:adalah|is)\s*(?:di antara|between|antara)\s*(\d+(?:\.\d+)?)\s*(?:dan|and|-)\s*(\d+(?:\.\d+)?)/i,
    op: 'between',
    extractValue: (m) => parseFloat(m[1]),
    extractValue2: (m) => parseFloat(m[2]),
  },
  // Oversold/Overbought shorthand
  {
    field: 'rsi_14',
    pattern: /(?:oversold|jenuh jual|rsi rendah)/i,
    op: '<',
    extractValue: () => 30,
  },
  {
    field: 'rsi_14',
    pattern: /(?:overbought|jenuh beli|rsi tinggi)/i,
    op: '>',
    extractValue: () => 70,
  },
  // MACD
  {
    field: 'macd_histogram',
    pattern: /macd\s*(?:adalah|is|histogram)?\s*(?:positif|positive|bullish|naik|above zero)/i,
    op: '>',
    extractValue: () => 0,
  },
  {
    field: 'macd_histogram',
    pattern: /macd\s*(?:adalah|is|histogram)?\s*(?:negatif|negative|bearish|turun|below zero)/i,
    op: '<',
    extractValue: () => 0,
  },
  // PER
  {
    field: 'per',
    pattern: /per\s*(?:trailing)?\s*(?:adalah|is|di|below|under|bawah|kurang dari|<)\s*(\d+(?:\.\d+)?)/i,
    op: '<',
    extractValue: (m) => parseFloat(m[1]),
  },
  {
    field: 'per',
    pattern: /per\s*(?:trailing)?\s*(?:adalah|is|di|above|over|atas|lebih dari|>)\s*(\d+(?:\.\d+)?)/i,
    op: '>',
    extractValue: (m) => parseFloat(m[1]),
  },
  // Dividend Yield
  {
    field: 'dividend_yield',
    pattern: /(?:dividen|dividend)\s*(?:yield)?\s*(?:adalah|is|di|above|over|atas|lebih dari|>)\s*(\d+(?:\.\d+)?)\s*%?/i,
    op: '>',
    extractValue: (m) => parseFloat(m[1]),
  },
  // Volume
  {
    field: 'relative_volume',
    pattern: /volume\s*(?:adalah|is)?\s*(?:above|over|lebih dari|di atas|>)\s*(?:rata.?rata|average|avg)?\s*(\d+(?:\.\d+)?)?/i,
    op: '>',
    extractValue: (m) => parseFloat(m[1] || '1'),
  },
  {
    field: 'relative_volume',
    pattern: /volume\s*(?:tinggi|high|besar|large)/i,
    op: '>',
    extractValue: () => 1.5,
  },
];

function extractIndicators(text: string): NlpFilter['indicators'] {
  const indicators: NlpFilter['indicators'] = [];
  for (const pat of INDICATOR_PATTERNS) {
    const match = text.match(pat.pattern);
    if (match) {
      const entry: NlpFilter['indicators'][number] = {
        field: pat.field,
        op: pat.op,
        value: pat.extractValue(match),
      };
      if (pat.extractValue2) entry.value2 = pat.extractValue2(match);
      // Dedupe: skip if same field+op already exists
      const exists = indicators.some((i) => i.field === entry.field && i.op === entry.op);
      if (!exists) indicators.push(entry);
    }
  }
  return indicators;
}

// ── Sort Detection ──────────────────────────────────────────────────────────

function detectSort(text: string): { sortBy?: string; sortDir?: 'asc' | 'desc' } {
  const lower = text.toLowerCase();
  const dir: 'asc' | 'desc' = /(?:ascending|termurah|terendah|asc)/i.test(lower) ? 'asc' : 'desc';

  if (/(?:sorted? by|urutkan|sort by|rank by)\s+(rsi|macd|per|dividen|dividend|volume|harga|price|harga)/i.test(lower)) {
    const field = lower.includes('rsi') ? 'rsi_14'
      : lower.includes('macd') ? 'macd_histogram'
        : lower.includes('per') ? 'per'
          : lower.includes('dividen') || lower.includes('dividend') ? 'dividend_yield'
            : lower.includes('volume') ? 'relative_volume'
              : 'price';
    return { sortBy: field, sortDir: dir };
  }
  return {};
}

// ── Limit Detection ─────────────────────────────────────────────────────────

function detectLimit(text: string): number | undefined {
  const match = text.match(/(?:top|atas|teratas|limit|hasilkan|tampilkan|show|display)\s*(\d+)/i);
  return match ? parseInt(match[1], 10) : undefined;
}

// ── Main Parser ─────────────────────────────────────────────────────────────

export function parseNLQuery(query: string): NlpFilter {
  const market = detectMarket(query);
  const sectors = detectSectors(query);
  const indicators = extractIndicators(query);
  const { sortBy, sortDir } = detectSort(query);
  const limit = detectLimit(query);

  return {
    market,
    indicators,
    sectors,
    sortBy,
    sortDir,
    limit,
  };
}

/**
 * Generate deskripsi singkat dari filter untuk ditampilkan di UI.
 */
export function describeFilter(filter: NlpFilter): string {
  const parts: string[] = [];
  if (filter.market) parts.push(`Market: ${filter.market}`);
  if (filter.sectors?.length) parts.push(`Sektor: ${filter.sectors.join(', ')}`);
  for (const ind of filter.indicators) {
    const label = ind.field === 'rsi_14' ? 'RSI'
      : ind.field === 'macd_histogram' ? 'MACD'
        : ind.field === 'per' ? 'PER'
          : ind.field === 'dividend_yield' ? 'Div Yield'
            : ind.field === 'relative_volume' ? 'Volume'
              : ind.field;
    const opLabel = ind.op === 'between' ? `${ind.value}–${ind.value2}` : `${ind.op} ${ind.value}`;
    parts.push(`${label} ${opLabel}`);
  }
  if (filter.sortBy) parts.push(`Sort: ${filter.sortBy} ${filter.sortDir === 'asc' ? '↑' : '↓'}`);
  if (filter.limit) parts.push(`Top ${filter.limit}`);
  return parts.join(' · ') || 'Semua (tidak ada filter)';
}

/**
 * Terapkan NlpFilter ke array ScanRow — filter + sort + limit.
 * Digunakan di sisi client untuk further filtering setelah scan_market.
 */
export function applyNlpFilter<T extends Record<string, any>>(
  rows: T[],
  filter: NlpFilter,
): T[] {
  let result = [...rows];

  // Filter indicators
  for (const ind of filter.indicators) {
    result = result.filter((row) => {
      const val = row[ind.field];
      if (val === null || val === undefined || val === '') return false;
      const n = Number(val);
      if (!Number.isFinite(n)) return false;
      switch (ind.op) {
        case '<': return n < ind.value;
        case '>': return n > ind.value;
        case '<=': return n <= ind.value;
        case '>=': return n >= ind.value;
        case '==': return Math.abs(n - ind.value) < 0.001;
        case 'between': return n >= ind.value && n <= (ind.value2 ?? ind.value);
        default: return true;
      }
    });
  }

  // Sort
  if (filter.sortBy && result.length > 0) {
    const field = filter.sortBy;
    const dir = filter.sortDir === 'asc' ? 1 : -1;
    result.sort((a, b) => {
      const va = Number(a[field]) || 0;
      const vb = Number(b[field]) || 0;
      return (va - vb) * dir;
    });
  }

  // Limit
  if (filter.limit && filter.limit > 0) {
    result = result.slice(0, filter.limit);
  }

  return result;
}
