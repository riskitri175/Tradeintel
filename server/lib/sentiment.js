// ─────────────────────────────────────────────────────────────────────────────
// TradeIntel Sentiment Agent (REQ-2.1 — bobot 25%)
// RSS berita (Google News) + lexicon scoring lokal ID/EN, tanpa API key.
// Output: skor agregat -1.0 .. +1.0 + headline terpilih untuk reasoning.
// ─────────────────────────────────────────────────────────────────────────────

const CACHE_TTL_MS = 15 * 60 * 1000;
const cache = new Map(); // key -> { data, at }

const POSITIVE_TERMS = [
  // EN
  ['surge', 1], ['soar', 1], ['rally', 1], ['jumps', 1], ['record high', 1],
  ['all-time high', 1], ['beats estimates', 1], ['beat expectations', 1],
  ['upgrade', 1], ['upgraded', 1], ['breakout', 1], ['bullish', 0.8],
  ['strong buy', 1], ['outperform', 0.8], ['profit growth', 0.8],
  ['expansion', 0.5], ['gain', 0.5], ['gains', 0.5], ['rises', 0.6],
  ['rose', 0.5], ['climb', 0.5], ['rebound', 0.7], ['recovers', 0.6],
  ['dividend', 0.4], ['buyback', 0.6], ['bull run', 0.8], ['optimism', 0.5],
  ['uptrend', 0.6], ['accumulation', 0.5], ['inflow', 0.5],
  // ID
  ['melonjak', 1], ['melonjaknaik', 1], ['melesat', 1], ['naik', 0.6],
  ['menguat', 0.6], ['rebound', 0.7], ['laba naik', 0.8], ['untung', 0.5],
  ['positif', 0.5], ['optimalisasi', 0.4], ['akumulasi', 0.5],
  ['dividen', 0.4], ['buyback', 0.6], ['breakout', 0.8], ['bullish', 0.8],
  ['rekor tertinggi', 1], ['tumbuh', 0.5], ['pertumbuhan', 0.5], [' surplus', 0.5],
];

const NEGATIVE_TERMS = [
  // EN
  ['plunge', -1], ['plunges', -1], ['crash', -1], ['sink', -0.8], ['sinks', -0.8],
  ['slump', -0.8], ['tumble', -0.8], ['tumbles', -0.8], ['record low', -1],
  ['misses estimates', -1], ['misses expectations', -0.9], ['downgrade', -1],
  ['downgraded', -1], ['bearish', -0.8], ['sell-off', -0.9], ['selloff', -0.9],
  ['probe', -0.6], ['lawsuit', -0.7], ['fraud', -1], ['default', -1],
  ['bankruptcy', -1], ['layoff', -0.7], ['loss', -0.7], ['losses', -0.7],
  ['falls', -0.6], ['fell', -0.5], ['drops', -0.6], ['decline', -0.6],
  ['warning', -0.6], ['weak', -0.5], ['outflow', -0.5], ['underperform', -0.7],
  // ID
  ['anjlok', -1], ['merosot', -0.8], ['jatuh', -0.6], ['turun', -0.5],
  ['melemah', -0.6], ['rugi', -0.7], ['kerugian', -0.7], ['negatif', -0.5],
  ['sanksi', -0.7], ['denda', -0.6], ['skandal', -0.9], ['gugat', -0.6],
  ['phk', -0.7], ['bearish', -0.8], ['koreksi', -0.5], ['pelemahan', -0.6],
  ['laba turun', -0.8], ['defisit', -0.7], ['spesial monitoring', -0.9],
];

const CRYPTO_NAMES = {
  BTC: 'bitcoin', ETH: 'ethereum', SOL: 'solana', BNB: 'bnb',
  XRP: 'xrp ripple', DOGE: 'dogecoin', ADA: 'cardano', AVAX: 'avalanche',
  DOT: 'polkadot', LINK: 'chainlink', TON: 'toncoin', TRX: 'tron',
};

function decodeEntities(s) {
  return String(s || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripSourceSuffix(title) {
  // Google News format: "Judul berita - Nama Media"
  const idx = title.lastIndexOf(' - ');
  return idx > 24 ? title.slice(0, idx).trim() : title;
}

export function scoreHeadlineText(text) {
  const t = ` ${String(text).toLowerCase()} `;
  let sum = 0;
  for (const [term, w] of POSITIVE_TERMS) {
    if (t.includes(term)) sum += w;
  }
  for (const [term, w] of NEGATIVE_TERMS) {
    if (t.includes(term)) sum += w;
  }
  return Math.max(-1, Math.min(1, sum / 2));
}

function recencyWeight(pubMs, nowMs) {
  const ageH = Math.max(0, (nowMs - pubMs) / 3600000);
  if (ageH <= 6) return 1.0;
  if (ageH <= 24) return 0.8;
  if (ageH <= 72) return 0.55;
  if (ageH <= 168) return 0.3;
  return 0.15;
}

function buildNewsQuery(symbolCode, market) {
  if (market === 'IDX') return `${symbolCode} saham`;
  if (market === 'COMMODITY') return 'gold price XAUUSD';
  if (market === 'CRYPTO') {
    const base = symbolCode.replace('BINANCE:', '').replace('USDT', '').replace('-USD', '');
    const name = CRYPTO_NAMES[base] || base;
    return `${name} crypto`;
  }
  return symbolCode;
}

async function fetchRss(url, timeoutMs = 3500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', Accept: 'application/rss+xml, application/xml, text/xml' },
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`RSS status ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

function parseRssItems(xml, maxItems = 12) {
  const items = [];
  const itemRe = /<item>([\s\S]*?)<\/item>/g;
  let m;
  while ((m = itemRe.exec(xml)) && items.length < maxItems) {
    const block = m[1];
    const title = stripSourceSuffix(decodeEntities((block.match(/<title>([\s\S]*?)<\/title>/) || [])[1]));
    const pubDate = decodeEntities((block.match(/<pubDate>([\s\S]*?)<\/pubDate>/) || [])[1]);
    const source = decodeEntities((block.match(/<source[^>]*>([\s\S]*?)<\/source>/) || [])[1]) || 'Google News';
    const link = decodeEntities((block.match(/<link>([\s\S]*?)<\/link>/) || [])[1]);
    if (title) {
      items.push({ title, source, link, published: pubDate ? new Date(pubDate).toISOString() : '' });
    }
  }
  return items;
}

/**
 * Analisis sentimen satu simbol.
 * @returns {{ symbol: string, score: number, label: string, headline_count: number,
 *   positive_count: number, negative_count: number,
 *   headlines: Array<{title: string, source: string, published: string, score: number}>,
 *   note?: string, fetched_at: number }}
 */
export async function getSentiment(symbolRaw) {
  const { mapToMarketSymbol } = await import('./universe.js');
  const mapped = mapToMarketSymbol(symbolRaw);
  const market = mapped.market;
  const code = symbolRaw.toUpperCase().split(':').pop().replace('.JK', '');

  const cacheKey = `${market}:${code}`;
  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
    return { ...hit.data, cached: true };
  }

  const query = encodeURIComponent(buildNewsQuery(code, market));
  const isIdx = market === 'IDX';
  const url = `https://news.google.com/rss/search?q=${query}` +
    (isIdx
      ? '&hl=id&gl=ID&ceid=ID:id'
      : '&hl=en-US&gl=US&ceid=US:en');

  let headlines = [];
  let note;
  try {
    const xml = await fetchRss(url);
    headlines = parseRssItems(xml);
    if (headlines.length === 0) note = 'Tidak ada berita terbaru — sentimen netral.';
  } catch (err) {
    note = `Sumber berita tidak terjangkau (${err.message}) — sentimen netral.`;
  }

  const nowMs = Date.now();
  let wSum = 0;
  let sSum = 0;
  let positiveCount = 0;
  let negativeCount = 0;
  const scored = [];
  for (const h of headlines) {
    const s = scoreHeadlineText(h.title);
    const pubMs = h.published ? new Date(h.published).getTime() : nowMs - 48 * 3600000;
    const w = recencyWeight(Number.isFinite(pubMs) ? pubMs : nowMs, nowMs);
    wSum += w;
    sSum += s * w;
    if (s > 0.15) positiveCount++;
    else if (s < -0.15) negativeCount++;
    scored.push({ ...h, score: Number(s.toFixed(2)) });
  }
  scored.sort((a, b) => Math.abs(b.score) - Math.abs(a.score));

  const rawScore = wSum > 0 ? sSum / wSum : 0;
  const score = Number(rawScore.toFixed(2));
  const label =
    headlineLabel(score);

  const result = {
    symbol: symbolRaw.toUpperCase(),
    score,
    label,
    headline_count: headlines.length,
    positive_count: positiveCount,
    negative_count: negativeCount,
    headlines: scored.slice(0, 6),
    ...(note ? { note } : {}),
    fetched_at: nowMs,
  };
  cache.set(cacheKey, { at: nowMs, data: result });
  return result;
}

function headlineLabel(score) {
  if (score >= 0.4) return 'VERY_POSITIVE';
  if (score >= 0.15) return 'POSITIVE';
  if (score <= -0.4) return 'VERY_NEGATIVE';
  if (score <= -0.15) return 'NEGATIVE';
  return 'NEUTRAL';
}
