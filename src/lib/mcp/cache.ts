import { IndicatorResponse } from '../../types';

interface CachedItem<T> {
  data: T;
  timestamp: number;
  ttlMs: number;
}

const DEFAULT_TTL_MS = 60 * 1000; // 60 seconds TTL according to REQ-1.4

export class IndicatorCache {
  private static prefix = 'tradeintel_cache_';

  private static getKey(symbol: string, timeframe: string): string {
    return `${this.prefix}${symbol}_${timeframe}`;
  }

  static async get(symbol: string, timeframe: string): Promise<IndicatorResponse | null> {
    const key = this.getKey(symbol, timeframe);

    try {
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        const result = await chrome.storage.local.get(key);
        const item: CachedItem<IndicatorResponse> = result[key];
        if (!item) return null;

        const isExpired = Date.now() - item.timestamp > item.ttlMs;
        if (isExpired) {
          await chrome.storage.local.remove(key);
          return null;
        }

        return { ...item.data, source: 'cache' };
      } else if (typeof window !== 'undefined' && window.localStorage) {
        const raw = window.localStorage.getItem(key);
        if (!raw) return null;

        const item: CachedItem<IndicatorResponse> = JSON.parse(raw);
        const isExpired = Date.now() - item.timestamp > item.ttlMs;
        if (isExpired) {
          window.localStorage.removeItem(key);
          return null;
        }

        return { ...item.data, source: 'cache' };
      }
    } catch (err) {
      console.warn('[TradeIntel Cache] Failed to read from storage:', err);
    }

    return null;
  }

  static async set(symbol: string, timeframe: string, data: IndicatorResponse, ttlMs: number = DEFAULT_TTL_MS): Promise<void> {
    const key = this.getKey(symbol, timeframe);
    const item: CachedItem<IndicatorResponse> = {
      data,
      timestamp: Date.now(),
      ttlMs,
    };

    try {
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        await chrome.storage.local.set({ [key]: item });
      } else if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(key, JSON.stringify(item));
      }
    } catch (err) {
      console.warn('[TradeIntel Cache] Failed to write to storage:', err);
    }
  }

  static async clear(): Promise<void> {
    try {
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        const all = await chrome.storage.local.get(null);
        const keysToRemove = Object.keys(all).filter((k) => k.startsWith(this.prefix));
        if (keysToRemove.length > 0) {
          await chrome.storage.local.remove(keysToRemove);
        }
      } else if (typeof window !== 'undefined' && window.localStorage) {
        const keys = Object.keys(window.localStorage).filter((k) => k.startsWith(this.prefix));
        keys.forEach((k) => window.localStorage.removeItem(k));
      }
    } catch (err) {
      console.warn('[TradeIntel Cache] Failed to clear storage:', err);
    }
  }
}
