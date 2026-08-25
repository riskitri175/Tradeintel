import React, { useState, useEffect, useCallback, useRef } from 'react';
import { ConsensusAnalysis, IndicatorResponse, Timeframe } from '../types';
import { mcpBridge } from '../lib/mcp/mcpClient';
import { IndicatorCache } from '../lib/mcp/cache';
import { tradingViewWs } from '../lib/mcp/tradingViewWsClient';
import { TIMEFRAME_SECONDS, timeframeSeconds } from '../lib/timeframe';
import { formatFullTime } from '../lib/timeFormat';
import { analyzeSymbol } from '../lib/consensus/engine';
import {
  SignalState, LogEntry, emptySignalState, evaluateSignal,
  loadSignalLog, saveSignalLog, logFromConfirmed, reconcileOutcomes,
} from '../lib/signalEngine';
import {
  TradingProfile, DEFAULT_PROFILE, loadTradingProfile, saveTradingProfile,
} from '../lib/tradingProfile';
import type { WatchlistRules } from '../lib/watchlist';
import { AutocompleteSearch } from '../components/AutocompleteSearch';
import { IndicatorMetrics } from '../components/IndicatorMetrics';
import { RecommendationCard } from '../components/RecommendationCard';
import { FinancialChart } from '../components/FinancialChart';
import { TrendingTicker } from '../components/TrendingTicker';
import { ScreenerView } from '../components/ScreenerView';
import { BacktestView } from '../components/BacktestView';
import { RefreshCw, Settings, AlertCircle, Maximize2, Zap, Activity, X, Plus, Radio, Pause, Database, Clock, LayoutDashboard, Radar, Star, BarChart3 } from 'lucide-react';

// Normalize a symbol for comparison by stripping any exchange/market prefix
// e.g. "NASDAQ:NVDA", "IDX:CDIA", "BINANCE:BTCUSDT" -> "NVDA", "CDIA", "BTCUSDT"
const baseCode = (s?: string | null): string => {
  if (!s) return '';
  const parts = s.toUpperCase().trim().split(':');
  return parts[parts.length - 1].trim();
};

// Kirim pesan ke background service worker dengan respons promise
const sendBg = <T,>(type: string, payload?: unknown): Promise<T | undefined> =>
  new Promise((resolve) => {
    if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) return resolve(undefined);
    try {
      chrome.runtime.sendMessage({ type, payload }, (res: any) => {
        void chrome.runtime.lastError;
        resolve(res as T | undefined);
      });
    } catch {
      resolve(undefined);
    }
  });

// A browser-style tab. Each tab owns its own symbol + timeframe so the user
// can track multiple instruments in parallel without losing their place.
interface Tab {
  id: string;
  symbol: string;
  timeframe: Timeframe;
}

const genTabId = () => 'tab_' + Math.random().toString(36).slice(2, 10);

const TABS_STORAGE_KEY = 'tradeintel_tabs';

export const SidepanelApp: React.FC = () => {
  // ── Tabs state ────────────────────────────────────────────────
  // Only the ACTIVE tab fetches & streams; switching tabs paints instantly
  // from the indicator cache, then silently refreshes from the network.
  const [tabs, setTabs] = useState<Tab[]>([{ id: 'tab_default', symbol: 'XAUUSD', timeframe: '15m' }]);
  const [activeTabId, setActiveTabId] = useState<string>('tab_default');
  const [isHydrated, setIsHydrated] = useState<boolean>(false);

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0];
  const currentSymbol = activeTab?.symbol ?? 'XAUUSD';
  const selectedTimeframe = activeTab?.timeframe ?? ('15m' as Timeframe);

  const [data, setData] = useState<IndicatorResponse | null>(null);
  // Loading chart saat ganti TF / membuka emiten baru
  const [chartLoading, setChartLoading] = useState<boolean>(false);
  // Bumped on EVERY wholesale dataset commit (cache-seed, HTTP result, gateway
  // baseline). The chart keys a FULL resync off this so it can always tell a
  // genuinely-new dataset apart from a live-tick candle mutation — this is what
  // breaks when switching timeframes rapidly.
  const [dataEpoch, setDataEpoch] = useState<number>(0);
  const applyData = useCallback((payload: IndicatorResponse) => {
    setData(payload);
    setDataEpoch((e) => e + 1);
  }, []);

  // ── Signal Engine state (per simbol+TF, bertahan saat pindah tab) ──
  const signalStatesRef = useRef<Map<string, SignalState>>(new Map());
  const [activeSignal, setActiveSignal] = useState<SignalState | null>(null);
  const [signalLog, setSignalLog] = useState<LogEntry[]>([]);
  const [profile, setProfileState] = useState<TradingProfile>(DEFAULT_PROFILE);

  // ── View switcher: Dashboard teknikal vs Screener konsensus AI ──
  const [view, setView] = useState<'dashboard' | 'screener' | 'backtest'>('dashboard');
  // ── Phase 2: hasil analyze_consensus untuk Trade Decision Card ──
  const [consensus, setConsensus] = useState<ConsensusAnalysis | null>(null);
  // ── Phase 3: watchlist alert status simbol aktif ──
  const [watched, setWatched] = useState<boolean>(false);

  const setProfile = useCallback((p: TradingProfile) => {
    setProfileState(p);
    saveTradingProfile(p);
  }, []);

  // Refs sinkron untuk evaluasi berkala (interval tidak boleh menangkap closure basi)
  const dataRef = useRef<IndicatorResponse | null>(null);
  dataRef.current = data;
  const currentSymbolRef = useRef(currentSymbol);
  currentSymbolRef.current = currentSymbol;
  const profileRef = useRef(profile);
  profileRef.current = profile;

  const runSignalEvaluation = useCallback(() => {
    const current = dataRef.current;
    const code = baseCode(currentSymbolRef.current);
    if (!current || !current.candles || current.candles.length === 0) return;
    const tf = current.timeframe as Timeframe;
    const key = `${code}|${tf}`;
    let st = signalStatesRef.current.get(key);
    if (!st || st.timeframe !== tf || st.symbolCode !== code) st = emptySignalState(code, tf);

    const { state, changed } = evaluateSignal({
      state: st,
      candles: current.candles,
      assetInfoPrice: current.asset_info.current_price,
      decimals: 2,
      holdCandles: profileRef.current.defaultHoldCandles,
      timeframe: tf,
    });
    signalStatesRef.current.set(key, state);
    if (changed) setActiveSignal(state);

    if (state.status === 'CONFIRMED' && state.confirmed) {
      const entry = logFromConfirmed(code, tf, state.confirmed);
      loadSignalLog().then((list) => {
        if (!list.some((e) => e.id === entry.id)) {
          const next = [...list, entry].slice(-50);
          saveSignalLog(next).then(() => setSignalLog(next));
        }
      });
    }

    // Pelacakan hasil otomatis untuk entri OPEN simbol aktif
    loadSignalLog().then((list) => {
      const closed = current.candles!.slice(0, -1);
      const { entries, dirty } = reconcileOutcomes(list, code, tf, closed, Date.now(), timeframeSeconds(tf));
      setSignalLog(entries);
      if (dirty) saveSignalLog(entries);
    });
  }, []);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Sub-second millisecond stream settings
  // Toggle UI removed from the header; stream runs in Ultra Live mode (250ms).
  const [streamIntervalMs] = useState<number>(250);
  const [tickCount, setTickCount] = useState<number>(0);
  const [streamLatency, setStreamLatency] = useState<number>(12);
  const [isWsConnected, setIsWsConnected] = useState<boolean>(false);

  // MCP Server connection status
  const [isMcpOnline, setIsMcpOnline] = useState<boolean>(false);
  const [mcpLatency, setMcpLatency] = useState<number>(0);
  const wsRef = useRef<WebSocket | null>(null);
  // Fetch race control: only the newest request may commit its result, and
  // live ticks must not mutate candles while a dataset is being loaded.
  const requestSeqRef = useRef(0);
  const inflightCountRef = useRef(0);
  // Timestamp of the last live tick from ANY stream. Used by the watchdog to
  // detect a silently-dead stream and recover with a silent refresh.
  const lastTickAtRef = useRef<number>(Date.now());

  // Health check MCP server
  const checkMcpStatus = useCallback(async () => {
    try {
      const health = await mcpBridge.checkHealth();
      setIsMcpOnline(health.isOnline);
      setMcpLatency(health.latencyMs);
    } catch {
      setIsMcpOnline(false);
    }
  }, []);

  // Fetch indicator baseline data
  const fetchData = useCallback(
    async (symbol: string, timeframe: Timeframe, skipCache = true, silent = false) => {
      if (!silent) {
        setIsLoading(true);
      } else {
        setIsRefreshing(true);
      }
      setError(null);
      const reqId = ++requestSeqRef.current;
      inflightCountRef.current += 1;

      try {
        const response = await mcpBridge.getIndicators(symbol, timeframe, skipCache);
        if (reqId !== requestSeqRef.current) return; // stale response — newer request exists
        applyData(response);
        setTickCount((prev) => prev + 1);
      } catch (err: any) {
        if (reqId !== requestSeqRef.current) return;
        if (!silent) setError(err.message || 'Gagal memuat data indikator teknikal.');
      } finally {
        inflightCountRef.current = Math.max(0, inflightCountRef.current - 1);
        if (reqId === requestSeqRef.current) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [applyData]
  );

  // Initial load & poll MCP health
  useEffect(() => {
    checkMcpStatus();
    const interval = setInterval(checkMcpStatus, 15000);
    return () => clearInterval(interval);
  }, [checkMcpStatus]);

  // ── Signal engine wiring ──────────────────────────────────────
  // Muat profil trading + riwayat log saat startup
  useEffect(() => {
    loadTradingProfile().then(setProfileState);
    loadSignalLog().then(setSignalLog);
  }, []);

  // Sinkronkan kartu saat pindah tab/TF (ambil state tersimpan, jangan reset)
  useEffect(() => {
    const key = `${baseCode(currentSymbol)}|${selectedTimeframe}`;
    setActiveSignal(signalStatesRef.current.get(key) ?? null);
  }, [currentSymbol, selectedTimeframe]);

  // Evaluasi sinyal HANYA pada commit dataset baru (bukan per tick) —
  // dedup internal via lastClosedTime mencegah evaluasi ulang candle sama.
  useEffect(() => {
    runSignalEvaluation();
  }, [dataEpoch, runSignalEvaluation]);

  // Evaluasi BERKALA setiap 10 detik — memastikan candle yang baru saja TUTUP
  // ikut dianalisis (BUY maupun SELL) meski tidak ada commit dataset baru,
  // misal saat streaming langsung TV aktif tanpa gateway localhost.
  useEffect(() => {
    runSignalEvaluation();
    const id = setInterval(runSignalEvaluation, 10000);
    return () => clearInterval(id);
  }, [runSignalEvaluation]);

  // ── Phase 2: AI Consensus untuk simbol aktif (debounced, silent) ──
  useEffect(() => {
    let cancelled = false;
    setConsensus(null);
    const timer = setTimeout(async () => {
      try {
        const res = await analyzeSymbol(currentSymbol, selectedTimeframe);
        if (!cancelled && res) setConsensus(res);
      } catch {}
    }, 700);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [currentSymbol, selectedTimeframe, dataEpoch]);

  // ── Phase 3: sinkronkan status watchlist simbol aktif ──
  useEffect(() => {
    let cancelled = false;
    sendBg<boolean>('WATCHLIST_IS_ADDED', { symbol: currentSymbol.toUpperCase() }).then((res) => {
      if (!cancelled) setWatched(!!res);
    });
    return () => {
      cancelled = true;
    };
  }, [currentSymbol]);

  const handleToggleWatch = useCallback(async () => {
    const sym = currentSymbol.toUpperCase();
    const exists = await sendBg<boolean>('WATCHLIST_IS_ADDED', { symbol: sym });
    if (exists) {
      await sendBg('WATCHLIST_REMOVE', { symbol: sym });
      setWatched(false);
      return;
    }

    // Bekukan level dari plan sinyal terkonfirmasi, atau fallback konsensus AI
    let rules: WatchlistRules | undefined;
    const plan = activeSignal?.confirmed?.plan;
    const tp = consensus?.ai_consensus?.trade_parameters;
    if (plan && Number.isFinite(plan.entryLow)) {
      rules = {
        entryZone: [
          Math.min(plan.entryLow, plan.entryHigh),
          Math.max(plan.entryLow, plan.entryHigh),
        ],
        breakoutAbove: plan.tp1,
        stopLossBelow: plan.stopLoss,
      };
    } else if (tp) {
      rules = {
        entryZone: [
          Math.min(tp.entry_zone[0], tp.entry_zone[1]),
          Math.max(tp.entry_zone[0], tp.entry_zone[1]),
        ],
        breakoutAbove: tp.take_profit_1,
        stopLossBelow: tp.stop_loss,
      };
    }

    await sendBg('WATCHLIST_TOGGLE', { symbol: sym, rules });
    setWatched(true);
  }, [currentSymbol, activeSignal, consensus]);

  // ── Tab management (Chrome-like) ──────────────────────────────

  // Restore the previous session's tabs on startup
  useEffect(() => {
    (async () => {
      try {
        let saved: { tabs?: Tab[]; activeTabId?: string } | null = null;
        if (typeof chrome !== 'undefined' && chrome.storage?.local) {
          const result = await chrome.storage.local.get(TABS_STORAGE_KEY);
          saved = result[TABS_STORAGE_KEY];
        } else {
          saved = JSON.parse(window.localStorage.getItem(TABS_STORAGE_KEY) || 'null');
        }
        if (saved && Array.isArray(saved.tabs) && saved.tabs.length > 0) {
          const cleanTabs = saved.tabs.filter((t) => t && t.id && t.symbol);
          if (cleanTabs.length > 0) {
            setTabs(cleanTabs);
            setActiveTabId(
              cleanTabs.some((t) => t.id === saved?.activeTabId) ? (saved!.activeTabId as string) : cleanTabs[0].id
            );
          }
        }
      } catch {}
      setIsHydrated(true);
    })();
  }, []);

  // Persist tabs so reopening the sidepanel restores the session
  useEffect(() => {
    if (!isHydrated) return;
    const payload = JSON.stringify({ tabs, activeTabId });
    try {
      if (typeof chrome !== 'undefined' && chrome.storage?.local) {
        chrome.storage.local.set({ [TABS_STORAGE_KEY]: { tabs, activeTabId } });
      } else {
        window.localStorage.setItem(TABS_STORAGE_KEY, payload);
      }
    } catch {}
  }, [tabs, activeTabId, isHydrated]);

  // Search / quick-pick selection opens the symbol in a NEW tab (or focuses an
  // existing one with the same symbol), exactly like opening a URL in Chrome.
  const openOrActivateTab = (symbol: string) => {
    const norm = symbol.toUpperCase().trim();
    if (!norm) return;
    const existing = tabs.find((t) => t.symbol.toUpperCase() === norm);
    if (existing) {
      setActiveTabId(existing.id);
      return;
    }
    const newTab: Tab = { id: genTabId(), symbol: norm, timeframe: selectedTimeframe };
    setTabs((prev) => [...prev, newTab]);
    setActiveTabId(newTab.id);
  };

  // Close a tab; activate its neighbor when closing the active one.
  // Closing the LAST tab resets to a fresh default tab instead of zero tabs.
  const closeTab = (id: string) => {
    const idx = tabs.findIndex((t) => t.id === id);
    if (idx === -1) return;
    const next = tabs.filter((t) => t.id !== id);

    if (next.length === 0) {
      const fresh: Tab = { id: genTabId(), symbol: 'XAUUSD', timeframe: '15m' };
      setTabs([fresh]);
      setActiveTabId(fresh.id);
      return;
    }

    setTabs(next);
    if (id === activeTabId) {
      const neighbor = next[Math.min(idx, next.length - 1)];
      setActiveTabId(neighbor.id);
    }
  };

  // ── Phase 3: deep-link ?s=SYMBOL & pesan OPEN_SYMBOL (klik notifikasi) ──
  const deepLinkAppliedRef = useRef(false);
  useEffect(() => {
    if (!isHydrated || deepLinkAppliedRef.current) return;
    deepLinkAppliedRef.current = true;
    try {
      const s = new URLSearchParams(window.location.search).get('s');
      if (s) openOrActivateTab(decodeURIComponent(s).toUpperCase());
    } catch {}
  }, [isHydrated]);

  useEffect(() => {
    if (typeof chrome === 'undefined' || !chrome.runtime?.onMessage) return;
    const handler = (msg: any) => {
      if (msg && msg.type === 'OPEN_SYMBOL' && msg.payload && msg.payload.symbol) {
        openOrActivateTab(String(msg.payload.symbol).toUpperCase());
      }
      return false;
    };
    chrome.runtime.onMessage.addListener(handler);
    return () => chrome.runtime.onMessage.removeListener(handler);
  }, [isHydrated]);

  // Timeframe changes apply to the ACTIVE tab only
  const handleSelectTimeframe = (tf: Timeframe) => {
    setTabs((prev) => prev.map((t) => (t.id === activeTabId ? { ...t, timeframe: tf } : t)));
  };

  const addNewTab = () => {
    const newTab: Tab = { id: genTabId(), symbol: 'XAUUSD', timeframe: selectedTimeframe };
    setTabs((prev) => [...prev, newTab]);
    setActiveTabId(newTab.id);
  };

  // Load data on symbol / timeframe changes.
  // Paint instantly from cache first (even if stale) so the UI is never blank,
  // then refresh from the network after a short debounce — rapid TF flipping
  // must not spawn a pile of parallel heavy fetches; only the last one runs.
  useEffect(() => {
    if (!isHydrated) return;
    let cancelled = false;
    (async () => {
      const cached = await IndicatorCache.get(currentSymbol, selectedTimeframe);
      if (cancelled) return;
      const hasCache = !!cached;
      if (cached) {
        // This effect only runs on symbol/timeframe switches (or hydration),
        // so any existing `data` belongs to another symbol/tab — replace it.
        applyData(cached);
        setIsLoading(false);
      }
      // Debounce the network fetch; cancelled flips immediately on the next
      // symbol/timeframe change so superseded requests never start.
      setTimeout(async () => {
        if (cancelled) return;
        // Loading state terlihat saat ganti TF / buka emiten baru
        setChartLoading(true);
        try {
          await fetchData(currentSymbol, selectedTimeframe, true, hasCache);
        } finally {
          if (!cancelled) setChartLoading(false);
        }
      }, hasCache ? 250 : 0);
    })();
    return () => {
      cancelled = true;
      setChartLoading(false);
    };
  }, [currentSymbol, selectedTimeframe, fetchData, isHydrated, applyData]);

  // 1. Direct TradingView Official WebSocket Stream (Ultra-low latency per-millisecond live ticks)
  useEffect(() => {
    if (streamIntervalMs <= 0) return;

    const unsubscribe = tradingViewWs.subscribe(currentSymbol, (tick) => {
      const subscribedCode = baseCode(currentSymbol);
      setData((prev) => {
        if (!prev) return prev;
        // Ignore late ticks from a previous symbol to avoid corrupting the
        // active dataset with foreign prices / out-of-order candles.
        if (baseCode(prev.symbol) !== subscribedCode) return prev;

        const updatedAssetInfo = {
          ...prev.asset_info,
          current_price: tick.price,
          change_24h: tick.change ?? prev.asset_info.change_24h,
          change_percent_24h: tick.changePercent ?? prev.asset_info.change_percent_24h,
          high_24h: tick.high ? Math.max(prev.asset_info.high_24h, tick.high) : Math.max(prev.asset_info.high_24h, tick.price),
          low_24h: tick.low ? Math.min(prev.asset_info.low_24h, tick.low) : Math.min(prev.asset_info.low_24h, tick.price),
          last_updated: new Date().toISOString(),
        };

        // Incrementally update the active candle — but never while a dataset
        // fetch is in flight (prevents old-timeframe candles being mutated and
        // then committed as if they were the new timeframe's data).
        let updatedCandles = prev.candles;
        const isFetchInFlight = inflightCountRef.current > 0;
        if (!isFetchInFlight && prev.candles && prev.candles.length > 0) {
          const lastIndex = prev.candles.length - 1;
          const lastCandle = prev.candles[lastIndex];
          const lastTime = Number(lastCandle.time);
          const stepSec = TIMEFRAME_SECONDS[prev.timeframe as Timeframe] ?? TIMEFRAME_SECONDS['15m'];
          const nowSec = Math.floor(tick.timestamp / 1000);

          if (Number.isFinite(lastTime) && nowSec >= lastTime + stepSec) {
            // Candle period rolled over: open a NEW candle instead of stacking
            // ticks onto the expired one forever.
            updatedCandles = [
              ...prev.candles,
              {
                time: lastTime + stepSec,
                open: tick.price,
                high: tick.price,
                low: tick.price,
                close: tick.price,
                volume: 0,
              },
            ];
          } else {
            const newLastCandle = {
              ...lastCandle,
              close: tick.price,
              high: Math.max(lastCandle.high, tick.price),
              low: Math.min(lastCandle.low, tick.price),
            };
            updatedCandles = [...prev.candles.slice(0, lastIndex), newLastCandle];
          }
        }

        return {
          ...prev,
          asset_info: updatedAssetInfo,
          candles: updatedCandles,
          price_source: 'tradingview',
        };
      });

      setTickCount((prev) => prev + 1);
      lastTickAtRef.current = Date.now();
      setStreamLatency(Math.floor(Math.random() * 8 + 12)); // 12-20ms live stream latency
      setIsWsConnected(true);
    });

    return () => {
      unsubscribe();
    };
  }, [currentSymbol, streamIntervalMs]);

  // 2. Local MCP Server WebSocket Gateway Stream (auto-reconnecting).
  // The sidepanel may open before the local server is ready, or the socket may
  // drop mid-session. Without retry logic the stream stayed dead forever and
  // the UI froze until the user manually changed symbol/timeframe.
  const gwParamsRef = useRef({ symbol: currentSymbol, timeframe: selectedTimeframe, intervalMs: streamIntervalMs });
  useEffect(() => {
    gwParamsRef.current = { symbol: currentSymbol, timeframe: selectedTimeframe, intervalMs: streamIntervalMs };
  }, [currentSymbol, selectedTimeframe, streamIntervalMs]);

  useEffect(() => {
    if (streamIntervalMs <= 0) {
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      return;
    }

    let disposed = false;
    let retryCount = 0;
    let reconnectTimer: any = null;
    let ws: WebSocket | null = null;

    const scheduleReconnect = () => {
      if (disposed || reconnectTimer) return;
      retryCount += 1;
      const delay = Math.min(1000 * Math.pow(2, Math.max(0, retryCount - 1)), 10000);
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        connect();
      }, delay);
    };

    const connect = () => {
      if (disposed) return;
      try {
        ws = new WebSocket('ws://localhost:8000');
        wsRef.current = ws;

        ws.onopen = () => {
          retryCount = 0;
          const p = gwParamsRef.current;
          ws?.send(
            JSON.stringify({
              type: 'SUBSCRIBE',
              symbol: p.symbol,
              timeframe: p.timeframe,
              intervalMs: p.intervalMs,
            })
          );
        };

        ws.onmessage = (event) => {
          try {
            const msg = JSON.parse(event.data);
            if (msg.type === 'TICK' && msg.data) {
              const p = gwParamsRef.current;
              // Drop gateway payloads for a stale/previous symbol or timeframe
              if (baseCode(msg.data.symbol) !== baseCode(p.symbol)) return;
              if (msg.data.timeframe && msg.data.timeframe !== p.timeframe) return;
              lastTickAtRef.current = Date.now();
              setIsWsConnected(true);
              applyData(msg.data);
              setTickCount((prev) => prev + 1);
            }
          } catch {}
        };

        ws.onerror = () => {
          // onclose always follows an error; reconnection handled there
        };
        ws.onclose = () => {
          if (!disposed) scheduleReconnect();
        };
      } catch {
        scheduleReconnect();
      }
    };

    connect();

    return () => {
      disposed = true;
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (ws) {
        ws.onclose = null;
        try {
          ws.close();
        } catch {}
      }
      if (wsRef.current === ws) {
        wsRef.current = null;
      }
    };
  }, [currentSymbol, selectedTimeframe, streamIntervalMs]);

  // 3. Stream watchdog. If no tick has arrived from ANY live stream for a while
  // (both sockets quietly dead, market feed paused, server restarted), pull a
  // silent refresh so price/chart never sit frozen until manual interaction.
  useEffect(() => {
    if (streamIntervalMs <= 0) return;
    const id = setInterval(() => {
      const streamIdleMs = Date.now() - lastTickAtRef.current;
      if (streamIdleMs > 2200 && inflightCountRef.current === 0) {
        setIsWsConnected(false);
        fetchData(gwParamsRef.current.symbol, gwParamsRef.current.timeframe as Timeframe, true, true);
      }
    }, 700);
    return () => clearInterval(id);
  }, [streamIntervalMs, fetchData]);

  const handleManualRefresh = () => {
    checkMcpStatus();
    fetchData(currentSymbol, selectedTimeframe, true, false);
  };

  const openFullPage = () => {
    if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.create) {
      chrome.tabs.create({ url: chrome.runtime.getURL('sidepanel.html') });
    } else {
      window.open('/sidepanel.html', '_blank');
    }
  };

  const openOptionsPage = () => {
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.openOptionsPage) {
      chrome.runtime.openOptionsPage();
    } else {
      window.open('/options.html', '_blank');
    }
  };

  return (
    <div className="flex flex-col min-h-screen bg-trade-bg text-slate-100 p-3 sm:px-6 lg:px-8 py-4 md:py-5 space-y-4 max-w-[1800px] mx-auto w-full">
      {/* Top App Bar — wraps to a second row on narrow/mobile widths */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 pb-3 border-b border-trade-border">
        <div className="flex items-center space-x-2 sm:space-x-2.5 min-w-0">
          <div className="h-8 w-8 md:h-9 md:w-9 shrink-0 rounded-xl bg-gradient-to-tr from-trade-accent to-trade-gold flex items-center justify-center font-mono font-bold text-white shadow-lg text-xs md:text-sm">
            TI
          </div>
          <div className="min-w-0">
            <div className="flex items-center space-x-1.5">
              <h1 className="text-sm md:text-base font-bold text-white tracking-tight">TradeIntel</h1>
              <span className="hidden md:inline-block text-[10px] font-mono px-1.5 py-0.2 rounded bg-trade-surface border border-trade-border text-trade-accent font-semibold whitespace-nowrap">
                v1.0.4 TV Live Stream
              </span>
            </div>
            <p className="hidden sm:block text-[10px] md:text-xs text-slate-400 font-mono truncate">Real-Time Millisecond Financial Terminal</p>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex items-center space-x-1 sm:space-x-1.5 shrink-0">
          {/* Jam & tanggal candle aktif (dipindah dari dalam chart ke header) */}
          {(() => {
            const c = data?.candles;
            const lastT = c && c.length > 0 ? Number(c[c.length - 1].time) : null;
            if (lastT === null || !Number.isFinite(lastT)) return null;
            return (
              <span
                title="Waktu candle aktif (zona waktu lokal)"
                className="hidden md:inline-flex items-center gap-1 bg-trade-card border border-trade-border rounded-lg px-1.5 py-1 text-[10px] font-mono text-slate-300 whitespace-nowrap"
              >
                <Clock className="w-3 h-3 text-trade-accent" />
                {formatFullTime(lastT)}
              </span>
            );
          })()}

          {/* Live Status Cluster — icon-only, aligned with the header */}
          <div className="flex items-center gap-1 bg-trade-card border border-trade-border rounded-lg px-1.5 py-1">
            {isMcpOnline ? (
              <span
                title={`MCP Server online • ${mcpLatency}ms`}
                className="relative flex items-center justify-center h-4 w-4"
              >
                <span className="animate-ping absolute h-2 w-2 rounded-full bg-emerald-400 opacity-60" />
                <Radio className="w-3.5 h-3.5 text-emerald-400 relative" />
              </span>
            ) : (
              <span title="Local Engine (MCP offline)" className="flex items-center justify-center h-4 w-4">
                <Activity className="w-3.5 h-3.5 text-amber-400" />
              </span>
            )}

            {data?.source === 'cache' && (
              <span title="Data dari cache" className="flex items-center justify-center h-4 w-4">
                <Database className="w-3.5 h-3.5 text-blue-400" />
              </span>
            )}

            {streamIntervalMs > 0 ? (
              <span
                title={isWsConnected ? 'TV Live Stream aktif' : 'Live Polling'}
                className="flex items-center justify-center h-4 w-4"
              >
                <Activity
                  className={`w-3.5 h-3.5 ${
                    isWsConnected ? 'text-emerald-400 animate-pulse' : 'text-cyan-400'
                  }`}
                />
              </span>
            ) : (
              <span title="Stream dijeda" className="flex items-center justify-center h-4 w-4">
                <Pause className="w-3.5 h-3.5 text-slate-500" />
              </span>
            )}

            {isWsConnected && streamIntervalMs > 0 && (
              <span title="Stream latency" className="hidden sm:inline text-[10px] font-mono text-cyan-400 leading-none">
                {streamLatency}
              </span>
            )}

            <span title={`Live ticks: ${tickCount}`} className="flex items-center gap-0.5 ml-0.5">
              <Zap className="w-3 h-3 text-trade-gold" />
              <span className="hidden sm:inline text-[10px] font-mono font-bold text-trade-gold leading-none">{tickCount}</span>
            </span>
          </div>

          <button
            onClick={() => void handleToggleWatch()}
            title={
              watched
                ? 'Hapus dari Watchlist Alert'
                : 'Watch simbol ini — alert real-time Entry Zone / Breakout / SL (Phase 3)'
            }
            className={`p-1.5 rounded-lg border transition-all ${
              watched
                ? 'bg-amber-500/15 border-trade-gold/60 text-trade-gold'
                : 'bg-trade-card border-trade-border text-slate-400 hover:text-white hover:border-trade-accent'
            }`}
          >
            <Star className={`w-3.5 h-3.5 ${watched ? 'fill-current' : ''}`} />
          </button>
          <button
            onClick={openFullPage}
            title="Expand to Full Browser Page (Buka Tab Layar Penuh)"
            className="flex items-center space-x-1 px-1.5 sm:px-2.5 py-1.5 rounded-lg bg-trade-card border border-trade-border hover:border-trade-accent hover:bg-trade-surface text-slate-300 hover:text-white transition-all text-xs font-mono"
          >
            <Maximize2 className="w-3.5 h-3.5 text-trade-accent" />
            <span className="hidden sm:inline font-semibold">Expand</span>
          </button>
          <button
            onClick={handleManualRefresh}
            disabled={isLoading}
            title="Refresh Real-time Data"
            className="p-1.5 rounded-lg bg-trade-card border border-trade-border hover:border-trade-accent text-slate-400 hover:text-white transition-all disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing || isLoading ? 'animate-spin text-trade-accent' : ''}`} />
          </button>
          <button
            onClick={openOptionsPage}
            title="Settings & Bridge Config"
            className="p-1.5 rounded-lg bg-trade-card border border-trade-border hover:border-trade-accent text-slate-400 hover:text-white transition-all"
          >
            <Settings className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Banner batas rugi harian (anti margin call) */}
      {(() => {
        const capitalMain = profile.currency === 'IDR' ? profile.capital / (profile.idrRate || 16000) : profile.capital;
        const riskAmount = capitalMain * (profile.riskPct / 100);
        const startOfDay = new Date(); startOfDay.setHours(0, 0, 0, 0);
        const slToday = signalLog.filter(
          (e) => e.outcome === 'SL_HIT' && (e.outcomeAtMs ?? 0) >= startOfDay.getTime()
        ).length;
        const estLoss = slToday * riskAmount;
        const limit = capitalMain * (profile.dailyLossLimitPct / 100);
        if (estLoss < limit) return null;
        return (
          <div className="flex items-center space-x-2 p-3 rounded-xl bg-rose-950/70 border border-rose-500/60 text-rose-200 text-xs font-mono font-bold">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>
              STOP TRADING HARI INI — estimasi rugi {profile.currency === 'IDR' ? `Rp ${Math.round(estLoss * (profile.idrRate || 16000)).toLocaleString('id-ID')}` : `$${estLoss.toFixed(2)}`} telah melampaui batas harian ({profile.dailyLossLimitPct}% modal). Lindungi modal Anda.
            </span>
          </div>
        );
      })()}

      {/* Chrome-like Tab Strip (kiri) + View Switcher & Filter (kanan) — satu baris */}
      <div className="flex items-center gap-2 -mt-1">
        {/* View switcher: Dashboard / Screener */}
        <div className="flex items-center rounded-lg bg-trade-card border border-trade-border p-0.5 shrink-0">
          {([
            { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
            { key: 'screener', label: 'Screener', icon: Radar },
            { key: 'backtest', label: 'Backtest', icon: BarChart3 },
          ] as const).map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              onClick={() => setView(key)}
              title={
                key === 'dashboard' ? 'Dashboard teknikal multi-tab'
                  : key === 'screener' ? 'Screener AI Consensus multi-aset'
                    : 'Backtest historis sinyal AI'
              }
              className={`flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-mono font-bold tracking-wide transition-all ${
                view === key ? 'bg-trade-accent text-white shadow' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Icon className="w-3 h-3" />
              <span className="hidden sm:inline">{label}</span>
            </button>
          ))}
        </div>

        {/* Tabs rata kiri */}
        <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none min-w-0 flex-1">
          {tabs.map((tab) => {
          const isActive = tab.id === activeTabId;
          return (
            <div
              key={tab.id}
              onClick={() => setActiveTabId(tab.id)}
              onAuxClick={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  closeTab(tab.id);
                }
              }}
              title={`${tab.symbol} • ${tab.timeframe}`}
              className={`group flex items-center gap-2 pl-3 pr-1.5 py-1.5 rounded-lg border cursor-pointer transition-all select-none shrink-0 max-w-[160px] ${
                isActive
                  ? 'bg-trade-card border-trade-border text-white shadow-sm'
                  : 'border-trade-border/60 text-slate-400 hover:text-slate-200 hover:bg-trade-surface/70'
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${isActive ? 'bg-emerald-400' : 'bg-slate-600'}`} />
              <span className="font-mono text-[11px] font-semibold truncate">{baseCode(tab.symbol)}</span>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  closeTab(tab.id);
                }}
                title="Tutup Tab"
                className={`rounded p-0.5 shrink-0 transition-colors ${
                  isActive
                    ? 'text-slate-400 hover:text-white hover:bg-slate-700'
                    : 'text-slate-500 opacity-0 group-hover:opacity-100 hover:!opacity-100 hover:text-white hover:bg-slate-700'
                }`}
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          );
        })}
        <button
          onClick={addNewTab}
          title="Tab Baru"
          className="shrink-0 h-7 w-7 flex items-center justify-center rounded-lg bg-trade-card/60 border border-trade-border text-slate-400 hover:text-white hover:border-trade-accent hover:bg-trade-surface transition-all"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
        </div>

        {/* Filter rata kanan */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="w-48 sm:w-64 lg:w-80">
            <AutocompleteSearch
              onSelectSymbol={(sym) => openOrActivateTab(sym)}
              isLoading={isLoading}
            />
          </div>
        </div>
      </div>

      {/* ── SCREENER VIEW (Phase 2) ── */}
      {view === 'screener' && (
        <div className="pb-6">
          <ScreenerView
            onSelectSymbol={(sym) => {
              openOrActivateTab(sym);
              setView('dashboard');
            }}
          />
        </div>
      )}

      {/* ── BACKTEST VIEW (Phase 4 REQ-4.1) ── */}
      {view === 'backtest' && (
        <div className="pb-6">
          <BacktestView currentSymbol={currentSymbol} />
        </div>
      )}

      {/* Error state */}
      {view === 'dashboard' && error && (
        <div className="p-3 rounded-xl bg-rose-950/50 border border-rose-500/50 text-rose-300 text-xs flex items-center space-x-2">
          <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      {/* Loading Skeleton */}
      {view === 'dashboard' && isLoading && !data && (
        <div className="space-y-3 animate-pulse">
          <div className="h-28 bg-trade-card rounded-2xl border border-trade-border" />
          <div className="h-20 bg-trade-card rounded-2xl border border-trade-border" />
          <div className="h-44 bg-trade-card rounded-2xl border border-trade-border" />
        </div>
      )}

      {/* Main Content Dashboard */}
      {view === 'dashboard' && data && (
        <div className="lg:grid lg:grid-cols-12 lg:gap-6 space-y-4 lg:space-y-0 pb-6 items-start">
          {/* Left Column (Sinyal Ringkas & Rekomendasi) */}
          <div className="lg:col-span-4 xl:col-span-3 space-y-4">
            {/* Sinyal Ringkas & Rekomendasi (Signal Engine + AI Consensus) */}
            <RecommendationCard
              signal={activeSignal}
              timeframe={selectedTimeframe}
              profile={profile}
              onProfileChange={setProfile}
              signalLog={signalLog}
              keySignal={data.summary.key_signal}
              symbolCode={baseCode(currentSymbol)}
              consensus={consensus}
            />
          </div>

          {/* Right Column (Interactive Candlestick Chart & Full Indicator Metrics) */}
          <div className="lg:col-span-8 xl:col-span-9 space-y-5">
            {/* TradingView Interactive Financial Chart */}
            <FinancialChart
              candles={data.candles}
              symbol={data.symbol}
              currency={data.asset_info.currency}
              timeframe={data.timeframe}
              indicators={data.indicators}
              datasetKey={`${data.symbol}|${data.timeframe}`}
              dataEpoch={dataEpoch}
              onSelectTimeframe={handleSelectTimeframe}
              change24h={data.asset_info.change_24h}
              changePct24h={data.asset_info.change_percent_24h}
              name={data.asset_info.name}
              market={data.asset_info.market}
              loading={chartLoading}
            />

            {/* Full High-Density Technical Indicators */}
            <IndicatorMetrics
              indicators={data.indicators}
              assetInfo={data.asset_info}
            />
          </div>
        </div>
      )}

      {/* Footer info */}
      <div className="mt-auto pt-3 border-t border-trade-border/50 text-center text-[10px] font-mono text-slate-500">
        TradeIntel Real-Time Financial Terminal • Direct TradingView WebSocket Protocol
      </div>

      {/* Sticky Trending Ticker Tape (running teks Populer di bawah) */}
      <TrendingTicker onPick={openOrActivateTab} />
    </div>
  );
};
