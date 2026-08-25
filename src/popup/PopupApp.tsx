import React, { useState, useEffect, useRef } from 'react';
import { IndicatorResponse } from '../types';
import { mcpBridge } from '../lib/mcp/mcpClient';
import { AutocompleteSearch } from '../components/AutocompleteSearch';
import { McpStatusBadge } from '../components/McpStatusBadge';
import { RecommendationCard } from '../components/RecommendationCard';
import { ScreenerView } from '../components/ScreenerView';
import { DEFAULT_PROFILE } from '../lib/tradingProfile';
import { ExternalLink, ChevronRight, Maximize2, LayoutDashboard, Radar } from 'lucide-react';

export const PopupApp: React.FC = () => {
  const [symbol, setSymbol] = useState<string>('XAUUSD');
  const [data, setData] = useState<IndicatorResponse | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isMcpOnline, setIsMcpOnline] = useState<boolean>(false);
  const [latency, setLatency] = useState<number>(0);
  const [priceFlash, setPriceFlash] = useState<'up' | 'down' | null>(null);
  // Phase 2: view switcher Dashboard / Screener
  const [view, setView] = useState<'dashboard' | 'screener'>('dashboard');

  // Prevent stale responses from overlapping (request sequence guard)
  const seqRef = useRef(0);

  const checkHealth = async () => {
    const health = await mcpBridge.checkHealth();
    setIsMcpOnline(health.isOnline);
    setLatency(health.latencyMs);
  };

  const loadData = async (sym: string, silent = false) => {
    if (view !== 'dashboard') return;
    if (!silent) setIsLoading(true);
    const seq = ++seqRef.current;
    try {
      const res = await mcpBridge.getIndicators(sym, '1D', true);
      if (seq !== seqRef.current) return; // stale — discard
      if (data && res.asset_info.current_price !== data.asset_info.current_price) {
        setPriceFlash(res.asset_info.current_price > data.asset_info.current_price ? 'up' : 'down');
        setTimeout(() => setPriceFlash(null), 1000);
      }
      setData(res);
    } finally {
      if (seq === seqRef.current) setIsLoading(false);
    }
  };

  useEffect(() => {
    checkHealth();
    loadData(symbol, false);

    // Live tick loop for popup (1 second)
    const timer = setInterval(() => {
      loadData(symbol, true);
    }, 1000);

    return () => clearInterval(timer);
  }, [symbol, view]);

  const openSidepanel = () => {
    if (typeof chrome !== 'undefined' && chrome.sidePanel && chrome.sidePanel.open) {
      chrome.windows.getCurrent((win) => {
        if (win.id) {
          chrome.sidePanel.open({ windowId: win.id });
        }
      });
    } else {
      window.open('/sidepanel.html', '_blank');
    }
  };

  const openFullPage = () => {
    if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.create) {
      chrome.tabs.create({ url: chrome.runtime.getURL('sidepanel.html') });
    } else {
      window.open('/sidepanel.html', '_blank');
    }
  };

  const formatPrice = (price: number, currency: string) => {
    if (currency === 'IDR') return `Rp ${price.toLocaleString('id-ID')}`;
    return `$${price.toLocaleString()}`;
  };

  return (
    <div className="p-3 bg-trade-bg text-slate-100 flex flex-col space-y-3 font-mono">
      {/* Header */}
      <div className="flex items-center justify-between pb-2 border-b border-trade-border">
        <div className="flex items-center space-x-2">
          <div className="h-7 w-7 rounded-lg bg-gradient-to-tr from-trade-accent to-trade-gold flex items-center justify-center font-bold text-white text-xs">
            TI
          </div>
          <div>
            <div className="flex items-center space-x-1.5">
              <h2 className="text-xs font-bold text-white leading-none">TradeIntel Live</h2>
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-ping" />
            </div>
            <span className="text-[10px] text-slate-400">Real-Time Screener</span>
          </div>
        </div>

        <div className="flex items-center space-x-1">
          {/* View switcher Dashboard / Screener */}
          <div className="flex items-center rounded-lg bg-black/30 border border-trade-border p-0.5 mr-1">
            <button
              onClick={() => setView('dashboard')}
              title="Dashboard teknikal"
              className={`flex items-center px-1.5 py-1 rounded-md text-[10px] font-bold transition-all ${
                view === 'dashboard' ? 'bg-trade-accent text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              <LayoutDashboard className="w-3 h-3" />
            </button>
            <button
              onClick={() => setView('screener')}
              title="Screener AI Consensus"
              className={`flex items-center px-1.5 py-1 rounded-md text-[10px] font-bold transition-all ${
                view === 'screener' ? 'bg-trade-accent text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Radar className="w-3 h-3" />
            </button>
          </div>
          <button
            onClick={openFullPage}
            className="flex items-center space-x-1 px-2 py-1 rounded-lg bg-trade-card hover:bg-trade-surface border border-trade-border hover:border-trade-accent text-slate-300 hover:text-white text-[11px] font-semibold transition-colors"
            title="Buka di Layar Penuh (Full Page Tab)"
          >
            <Maximize2 className="w-3 h-3 text-trade-accent" />
            <span>Full</span>
          </button>
          <button
            onClick={openSidepanel}
            className="flex items-center space-x-1 px-2 py-1 rounded-lg bg-trade-accent hover:bg-blue-600 text-white text-[11px] font-semibold transition-colors shadow"
            title="Buka Sidepanel"
          >
            <span>Sidepanel</span>
            <ExternalLink className="w-3 h-3" />
          </button>
        </div>
      </div>

      <McpStatusBadge isOnline={isMcpOnline} latencyMs={latency} source={data?.source || 'mcp'} />

      {/* ── SCREENER VIEW (Phase 2) — mode padat untuk popup ── */}
      {view === 'screener' ? (
        <ScreenerView
          compact
          onSelectSymbol={(s) => {
            setSymbol(s);
            setView('dashboard');
          }}
        />
      ) : (
        <>
          <AutocompleteSearch
            onSelectSymbol={(s) => setSymbol(s)}
            isLoading={isLoading}
          />

          {data && (
        <div className="space-y-2.5">
          {/* Quick Price & 24h change with Flash Animation */}
          <div className="flex items-center justify-between p-2.5 rounded-xl bg-trade-card border border-trade-border">
            <div>
              <div className="text-sm font-bold text-white">{data.asset_info.symbol}</div>
              <div className="text-[11px] text-slate-400 truncate max-w-[150px]">{data.asset_info.name}</div>
            </div>
            <div className="text-right">
              <div className={`text-sm font-bold transition-all px-1 rounded ${
                priceFlash === 'up' ? 'bg-emerald-500/30 text-emerald-300' : (priceFlash === 'down' ? 'bg-rose-500/30 text-rose-300' : 'text-white')
              }`}>
                {formatPrice(data.asset_info.current_price, data.asset_info.currency)}
              </div>
              <div className={`text-[11px] font-semibold ${data.asset_info.change_24h >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                {data.asset_info.change_24h >= 0 ? '+' : ''}{data.asset_info.change_percent_24h}%
              </div>
            </div>
          </div>

          <RecommendationCard
            signal={null}
            timeframe={data.timeframe}
            profile={DEFAULT_PROFILE}
            onProfileChange={() => {}}
            signalLog={[]}
            keySignal={data.summary.key_signal}
          />

          {/* Quick Indicator Strip */}
          <div className="grid grid-cols-3 gap-1.5 text-center text-[10px]">
            <div className="p-1.5 rounded-lg bg-trade-surface border border-trade-border">
              <div className="text-slate-500">RSI (14)</div>
              <div className="font-bold text-slate-200 mt-0.5">{data.indicators.rsi_14.toFixed(1)}</div>
            </div>
            <div className="p-1.5 rounded-lg bg-trade-surface border border-trade-border">
              <div className="text-slate-500">MACD Hist</div>
              <div className={`font-bold mt-0.5 ${data.indicators.macd.histogram >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                {data.indicators.macd.histogram}
              </div>
            </div>
            <div className="p-1.5 rounded-lg bg-trade-surface border border-trade-border">
              <div className="text-slate-500">EMA Trend</div>
              <div className="font-bold text-slate-200 mt-0.5 truncate">{data.indicators.ema.status.replace('_', ' ')}</div>
            </div>
          </div>
        </div>
      )}
        </>
      )}

      <button
        onClick={openSidepanel}
        className="w-full py-2 rounded-xl bg-trade-surface hover:bg-slate-800 border border-trade-border text-slate-300 text-xs font-semibold flex items-center justify-center space-x-1 transition-all"
      >
        <span>Lihat Dashboard & Multi-Timeframe Lengkap</span>
        <ChevronRight className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
