import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { Flame } from 'lucide-react';

export type TickerScope = 'idx' | 'world' | 'crypto';

export interface TickerSettings {
  enabled: boolean;
  scopes: TickerScope[];
}

export const TICKER_STORAGE_KEY = 'tradeintel_ticker';

export const DEFAULT_TICKER_SETTINGS: TickerSettings = {
  enabled: true,
  scopes: ['idx', 'world'],
};

interface TrendingItem {
  symbol: string;
  code: string;
  price: number;
  changePct: number;
  scope: TickerScope;
}

const SCANNER_CONFIG: Record<TickerScope, { market: string; filter: any[] }> = {
  idx: {
    market: 'indonesia',
    filter: [{ left: 'type', operation: 'equal', right: 'stock' }],
  },
  world: {
    market: 'america',
    filter: [{ left: 'type', operation: 'equal', right: 'stock' }],
  },
  crypto: {
    market: 'crypto',
    filter: [],
  },
};

const PER_SCOPE_COUNT = 12;
const REFRESH_INTERVAL_MS = 60000;
const LOCAL_SERVER = 'http://localhost:8000';

interface RawTrendingItem {
  symbol: string;
  code: string;
  price: number;
  changePct: number;
  scope: TickerScope;
}

async function fetchFromLocalServer(scope: TickerScope): Promise<RawTrendingItem[]> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 4000);
  try {
    const res = await fetch(`${LOCAL_SERVER}/trending?scope=${scope}&limit=${PER_SCOPE_COUNT}`, {
      signal: controller.signal,
    });
    if (!res.ok) return [];
    const json = await res.json();
    const rows: any[] = Array.isArray(json?.results) ? json.results : [];
    return rows
      .map((r) => ({ ...r, scope }))
      .filter((r: any) => r.symbol && Number.isFinite(r.price));
  } catch {
    return [];
  } finally {
    clearTimeout(timeoutId);
  }
}

async function fetchFromTradingViewDirect(scope: TickerScope): Promise<RawTrendingItem[]> {
  const conf = SCANNER_CONFIG[scope];
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 6000);

  try {
    const res = await fetch(`https://scanner.tradingview.com/${conf.market}/scan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        markets: [conf.market],
        symbols: { tickers: [], query: { types: [] }, groups: [] },
        columns: ['name', 'close', 'change'],
        sort: { sortBy: 'volume', sortOrder: 'desc' },
        range: [0, PER_SCOPE_COUNT],
        filter: conf.filter,
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      console.warn(`[TradeIntel Trending] Scanner ${conf.market} status ${res.status}`);
      return [];
    }

    const json = await res.json();
    const rows: any[] = Array.isArray(json?.data) ? json.data : [];

    return rows
      .map((row) => {
        const d = Array.isArray(row.d) ? row.d : [];
        const price = typeof d[1] === 'number' ? d[1] : NaN;
        const changePct = typeof d[2] === 'number' ? d[2] : NaN;
        return {
          symbol: String(row.s || ''),
          code: String(d[0] || row.s || '').toUpperCase(),
          price,
          changePct,
          scope,
        };
      })
      .filter((it) => it.symbol && Number.isFinite(it.price));
  } catch (err: any) {
    console.warn(`[TradeIntel Trending] Direct scan ${scope} failed: ${err?.message}`);
    return [];
  } finally {
    clearTimeout(timeoutId);
  }
}

async function fetchTrendingForScope(scope: TickerScope): Promise<RawTrendingItem[]> {
  // Preferred: local MCP server proxy (immune to any browser-side quirks)
  const viaServer = await fetchFromLocalServer(scope);
  if (viaServer.length > 0) return viaServer;
  // Fallback: direct browser request to TradingView scanner
  return fetchFromTradingViewDirect(scope);
}

// Round-robin merge so multiple selected scopes are interleaved evenly
function interleave(groups: TrendingItem[][]): TrendingItem[] {
  const out: TrendingItem[] = [];
  const maxLen = Math.max(0, ...groups.map((g) => g.length));
  for (let i = 0; i < maxLen; i++) {
    for (const g of groups) {
      if (i < g.length) out.push(g[i]);
    }
  }
  return out;
}

async function loadSettings(): Promise<TickerSettings> {
  // ALWAYS return a fresh clone — returning a shared/default object reference
  // makes React bail out of re-rendering and live-fetch effects never fire.
  let saved: any = null;
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const result = await chrome.storage.local.get(TICKER_STORAGE_KEY);
      saved = result[TICKER_STORAGE_KEY];
    } else {
      const raw = window.localStorage.getItem(TICKER_STORAGE_KEY);
      if (raw) saved = JSON.parse(raw);
    }
  } catch {}

  const scopes: TickerScope[] =
    Array.isArray(saved?.scopes) && saved.scopes.length > 0
      ? saved.scopes.filter((s: any) => ['idx', 'world', 'crypto'].includes(s))
      : [...DEFAULT_TICKER_SETTINGS.scopes];

  return {
    enabled: saved ? saved.enabled !== false : DEFAULT_TICKER_SETTINGS.enabled,
    scopes,
  };
}

interface TrendingTickerProps {
  onPick?: (symbol: string) => void;
  /** 'sticky' = pita bawah layar (default); 'inline' = kotak ringkas di baris tab */
  variant?: 'sticky' | 'inline';
}

export const TrendingTicker: React.FC<TrendingTickerProps> = ({ onPick, variant = 'sticky' }) => {
  const [settings, setSettings] = useState<TickerSettings>(DEFAULT_TICKER_SETTINGS);
  // Bumped once settings finish loading — the fetch effect keys off this so a
  // default-equal settings object can never skip the initial fetch.
  const [hydratedAt, setHydratedAt] = useState<number>(0);
  const [items, setItems] = useState<TrendingItem[]>([]);
  const hasFetchedRef = useRef(false);

  // Load + live-follow the settings from the options page
  useEffect(() => {
    loadSettings().then((s) => {
      setSettings(s);
      setHydratedAt(Date.now());
    });

    const listener: Parameters<typeof chrome.storage.onChanged.addListener>[0] = (changes, area) => {
      if (area === 'local' && changes[TICKER_STORAGE_KEY]) {
        loadSettings().then(setSettings);
      }
    };
    if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
      chrome.storage.onChanged.addListener(listener);
    }
    return () => {
      if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
        chrome.storage.onChanged.removeListener(listener);
      }
    };
  }, []);

  const refresh = useCallback(async (scopes: TickerScope[]) => {
    if (scopes.length === 0) {
      setItems([]);
      return;
    }
    let groups = await Promise.all(scopes.map((s) => fetchTrendingForScope(s)));
    const total = groups.reduce((n, g) => n + g.length, 0);
    if (total === 0) {
      // First attempt can race server startup or a transient block — retry once
      await new Promise((r) => setTimeout(r, 4000));
      groups = await Promise.all(scopes.map((s) => fetchTrendingForScope(s)));
    }
    hasFetchedRef.current = true;
    setItems(interleave(groups));
  }, []);

  useEffect(() => {
    if (hydratedAt === 0 || !settings.enabled) return;
    refresh(settings.scopes);
    const id = setInterval(() => refresh(settings.scopes), REFRESH_INTERVAL_MS);
    return () => clearInterval(id);
  }, [hydratedAt, settings.enabled, settings.scopes, refresh]);

  // Duplicate the list so the -50% translate loops seamlessly
  const loopItems = useMemo(() => (items.length > 0 ? [...items, ...items] : []), [items]);

  const formatPrice = (v: number) =>
    v.toLocaleString('en-US', {
      minimumFractionDigits: v >= 10000 ? 0 : 2,
      maximumFractionDigits: v >= 10000 ? 0 : 2,
    });

  if (!settings.enabled) return null;

  // Marquee bersama untuk kedua varian
  const marquee = loopItems.length > 0 ? (
    <div className="ticker-track" style={{ ['--ticker-duration' as any]: `${Math.max(30, loopItems.length * 2)}s` }}>
      {loopItems.map((it, idx) => {
        const up = it.changePct >= 0;
        return (
          <button
            key={`${it.symbol}-${idx}`}
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onPick?.(it.symbol)}
            title={`${it.code} — klik untuk buka di tab${up ? ' ▲' : ' ▼'} ${it.changePct.toFixed(2)}%`}
            className="inline-flex items-center gap-1.5 px-3 border-r border-trade-border/60 hover:bg-trade-surface/80 transition-colors"
          >
            <span className="font-mono text-[11px] font-bold text-slate-200">{it.code}</span>
            <span className="font-mono text-[11px] text-slate-400">{formatPrice(it.price)}</span>
            <span
              className={`font-mono text-[10px] font-semibold ${
                up ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {up ? '▲' : '▼'} {up ? '+' : ''}
              {Number.isFinite(it.changePct) ? it.changePct.toFixed(2) : '0.00'}%
            </span>
          </button>
        );
      })}
    </div>
  ) : (
    <div className="h-[22px] flex items-center px-3 text-[10px] font-mono text-slate-500 whitespace-nowrap">
      {hasFetchedRef.current ? 'Data trending tidak tersedia.' : 'Memuat data trending...'}
    </div>
  );

  // Varian inline: kotak ringkas sebaris dengan tab di header
  if (variant === 'inline') {
    return (
      <div className="hidden md:flex items-stretch h-8 shrink-0 rounded-lg border border-trade-border bg-trade-card/60 overflow-hidden">
        <div className="shrink-0 flex items-center gap-1 px-2 bg-gradient-to-r from-trade-accent/20 to-transparent border-r border-trade-border text-[10px] font-mono font-bold text-trade-gold uppercase tracking-wider whitespace-nowrap">
          <Flame className="w-3 h-3" />
          Populer
        </div>
        <div className="ticker-viewport relative w-52 lg:w-80 py-1.5">{marquee}</div>
      </div>
    );
  }

  return (
    <div className="sticky bottom-0 z-30 -mx-3 sm:-mx-6 lg:-mx-8">
      <div className="bg-trade-bg/95 backdrop-blur-md border-t border-trade-border">
        <div className="flex items-stretch">
          {/* Label */}
          <div className="shrink-0 flex items-center gap-1.5 px-3 bg-gradient-to-r from-trade-accent/20 to-transparent border-r border-trade-border text-[10px] font-mono font-bold text-trade-gold uppercase tracking-wider">
            <Flame className="w-3.5 h-3.5" />
            Trending
          </div>

          {/* Marquee */}
          <div className="ticker-viewport relative flex-1 py-1.5">
            {loopItems.length > 0 ? (
              <div className="ticker-track" style={{ ['--ticker-duration' as any]: `${Math.max(30, loopItems.length * 2)}s` }}>
                {loopItems.map((it, idx) => {
                  const up = it.changePct >= 0;
                  return (
                    <button
                      key={`${it.symbol}-${idx}`}
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => onPick?.(it.symbol)}
                      title={`${it.code} — klik untuk buka di tab${up ? ' ▲' : ' ▼'} ${it.changePct.toFixed(2)}%`}
                      className="inline-flex items-center gap-1.5 px-3 border-r border-trade-border/60 hover:bg-trade-surface/80 transition-colors"
                    >
                      <span className="font-mono text-[11px] font-bold text-slate-200">{it.code}</span>
                      <span className="font-mono text-[11px] text-slate-400">{formatPrice(it.price)}</span>
                      <span
                        className={`font-mono text-[10px] font-semibold ${
                          up ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {up ? '▲' : '▼'} {up ? '+' : ''}
                        {Number.isFinite(it.changePct) ? it.changePct.toFixed(2) : '0.00'}%
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="h-[22px] flex items-center px-3 text-[10px] font-mono text-slate-500">
                {hasFetchedRef.current ? 'Data trending tidak tersedia — cek koneksi atau pengaturan scope.' : 'Memuat data trending...'}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
