// ─────────────────────────────────────────────────────────────────────────────
// Watchlist & Alert storage (REQ-3.3) — chrome.storage.local dengan fallback
// localStorage untuk lingkungan dev (vite browser).
// ─────────────────────────────────────────────────────────────────────────────

import type { Timeframe } from '../types';

export interface WatchlistRules {
  /** Zona entry dari plan sinyal/konsensus — notif saat harga berada di dalam. */
  entryZone?: [number, number];
  /** Breakout ke atas level resistance/TP — notif saat harga ≥ level. */
  breakoutAbove?: number;
  /** Peringatan SL tersentuh — notif saat harga ≤ level. */
  stopLossBelow?: number;
}

export interface WatchlistItem {
  symbol: string; // format extension: IDX:BBCA / BINANCE:BTCUSDT / OANDA:XAUUSD
  addedAt: number;
  source: 'manual' | 'signal' | 'consensus';
  timeframe?: Timeframe;
  rules?: WatchlistRules;
  note?: string;
}

const WATCHLIST_KEY = 'tradeintel_watchlist';
const ALERT_LOG_KEY = 'tradeintel_alert_log';
const DEFAULT_COOLDOWN_MS = 6 * 60 * 60 * 1000; // anti-spam 6 jam per rule

async function storageGet<T>(key: string): Promise<T | undefined> {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const res = await chrome.storage.local.get(key);
      return res[key] as T | undefined;
    }
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : undefined;
    }
  } catch {}
  return undefined;
}

async function storageSet(key: string, value: unknown): Promise<void> {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await chrome.storage.local.set({ [key]: value });
    } else if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, JSON.stringify(value));
    }
  } catch {}
}

function normSymbol(symbol: string): string {
  return symbol.toUpperCase().trim();
}

export async function loadWatchlist(): Promise<WatchlistItem[]> {
  const list = await storageGet<WatchlistItem[]>(WATCHLIST_KEY);
  return Array.isArray(list) ? list : [];
}

export async function saveWatchlist(list: WatchlistItem[]): Promise<void> {
  await storageSet(WATCHLIST_KEY, list);
}

export function buildRulesFromLevels(
  entryZone?: [number, number],
  breakoutAbove?: number,
  stopLossBelow?: number
): WatchlistRules {
  const rules: WatchlistRules = {};
  if (entryZone && Number.isFinite(entryZone[0]) && Number.isFinite(entryZone[1])) {
    rules.entryZone = [Math.min(entryZone[0], entryZone[1]), Math.max(entryZone[0], entryZone[1])];
  }
  if (typeof breakoutAbove === 'number' && Number.isFinite(breakoutAbove)) rules.breakoutAbove = breakoutAbove;
  if (typeof stopLossBelow === 'number' && Number.isFinite(stopLossBelow)) rules.stopLossBelow = stopLossBelow;
  return rules;
}

/** Tambah simbol (dedupe by symbol). Returns false jika sudah ada. */
export async function addToWatchlist(item: WatchlistItem): Promise<boolean> {
  const list = await loadWatchlist();
  const sym = normSymbol(item.symbol);
  if (list.some((w) => w.symbol === sym)) return false;
  list.push({ ...item, symbol: sym });
  await saveWatchlist(list);
  return true;
}

export async function removeFromWatchlist(symbol: string): Promise<boolean> {
  const list = await loadWatchlist();
  const sym = normSymbol(symbol);
  const next = list.filter((w) => w.symbol !== sym);
  if (next.length === list.length) return false;
  await saveWatchlist(next);
  return true;
}

export async function isInWatchlist(symbol: string): Promise<boolean> {
  const list = await loadWatchlist();
  return list.some((w) => w.symbol === normSymbol(symbol));
}

export async function getWatchItem(symbol: string): Promise<WatchlistItem | null> {
  const list = await loadWatchlist();
  return list.find((w) => w.symbol === normSymbol(symbol)) ?? null;
}

export async function updateWatchRules(symbol: string, rules: WatchlistRules): Promise<void> {
  const list = await loadWatchlist();
  const idx = list.findIndex((w) => w.symbol === normSymbol(symbol));
  if (idx === -1) return;
  list[idx] = { ...list[idx], rules };
  await saveWatchlist(list);
}

// ── Dedup log notifikasi ────────────────────────────────────────────────────

type AlertLogMap = Record<string, number>; // key `${symbol}:${rule}` -> lastFiredMs

async function loadAlertLog(): Promise<AlertLogMap> {
  const map = await storageGet<AlertLogMap>(ALERT_LOG_KEY);
  return map && typeof map === 'object' ? map : {};
}

/**
 * Cek apakah rule boleh menembak lagi. Jika ya, catat waktu tembak sekarang.
 * Bersihkan entri lebih tua dari 7 hari agar storage tidak membengkak.
 */
export async function claimAlertSlot(
  symbol: string,
  rule: string,
  cooldownMs: number = DEFAULT_COOLDOWN_MS
): Promise<boolean> {
  const log = await loadAlertLog();
  const key = `${normSymbol(symbol)}:${rule}`;
  const now = Date.now();

  for (const k of Object.keys(log)) {
    if (now - log[k] > 7 * 24 * 60 * 60 * 1000) delete log[k];
  }

  const last = log[key] ?? 0;
  if (now - last < cooldownMs) return false;

  log[key] = now;
  await storageSet(ALERT_LOG_KEY, log);
  return true;
}
