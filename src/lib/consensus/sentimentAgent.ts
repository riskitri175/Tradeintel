// ─────────────────────────────────────────────────────────────────────────────
// Sentiment Agent (REQ-2.1) — bobot 25%.
// Client wrapper untuk MCP tool `get_sentiment` (RSS + lexicon di server lokal).
// ─────────────────────────────────────────────────────────────────────────────

import { SentimentResult } from '../../types';
import { mcpBridge } from '../mcp/mcpClient';

const memoryCache = new Map<string, { data: SentimentResult; at: number }>();
const CLIENT_TTL_MS = 10 * 60 * 1000;

export async function fetchSentiment(symbol: string): Promise<SentimentResult> {
  const key = symbol.toUpperCase();
  const hit = memoryCache.get(key);
  if (hit && Date.now() - hit.at < CLIENT_TTL_MS) return hit.data;

  try {
    const res = await mcpBridge.callTool<SentimentResult>('get_sentiment', { symbol: key });
    memoryCache.set(key, { at: Date.now(), data: res });
    return res;
  } catch {
    const neutral: SentimentResult = {
      symbol: key,
      score: 0,
      label: 'NEUTRAL',
      headline_count: 0,
      positive_count: 0,
      negative_count: 0,
      headlines: [],
      note: 'Sentimen tidak tersedia (server offline) — dinetralkan.',
      fetched_at: Date.now(),
    };
    return neutral;
  }
}

export function sentimentLabelId(label: SentimentResult['label']): string {
  switch (label) {
    case 'VERY_POSITIVE':
      return 'Sangat Positif';
    case 'POSITIVE':
      return 'Positif';
    case 'VERY_NEGATIVE':
      return 'Sangat Negatif';
    case 'NEGATIVE':
      return 'Negatif';
    default:
      return 'Netral';
  }
}
