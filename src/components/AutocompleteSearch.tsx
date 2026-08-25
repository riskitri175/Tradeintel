import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Search, X, Loader2, TrendingUp } from 'lucide-react';
import { SUPPORTED_SYMBOLS } from '../lib/mcp/mockData';
import { AssetMarket } from '../types';

interface AutocompleteSearchProps {
  onSelectSymbol: (symbol: string) => void;
  isLoading?: boolean;
}

interface SuggestionItem {
  symbol: string;
  name: string;
  market: AssetMarket;
  currency?: string;
  basePrice?: number;
  category?: string;
  source: 'local' | 'remote';
}

const LOCAL_SERVER = 'http://localhost:8000';

// Classify a remote TradingView result into one of our market buckets
function classifyRemoteMarket(exchange: string, type: string): AssetMarket {
  const ex = exchange.toUpperCase();
  if (ex === 'IDX') return 'IDX';
  if (['BINANCE', 'COINBASE', 'KRAKEN', 'BITSTAMP', 'OKX', 'BYBIT'].includes(ex)) return 'CRYPTO';
  if (
    ['OANDA', 'FOREXCOM', 'TVC', 'COMEX', 'NYMEX', 'CME', 'ICE', 'MCX', 'FX', 'NYBOT', 'CBOT'].includes(ex) ||
    ['forex', 'futures', 'commodity', 'cfd'].includes(type.toLowerCase())
  ) {
    return 'COMMODITY';
  }
  return 'US';
}

export const AutocompleteSearch: React.FC<AutocompleteSearchProps> = ({
  onSelectSymbol,
  isLoading = false,
}) => {
  const [query, setQuery] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [selectedMarket, setSelectedMarket] = useState<AssetMarket | 'ALL'>('ALL');
  const [selectedIndex, setSelectedIndex] = useState<number>(-1);
  // Remote live suggestions (TradingView via local server / direct)
  const [remoteItems, setRemoteItems] = useState<SuggestionItem[]>([]);
  const [isSearching, setIsSearching] = useState<boolean>(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Instant matches from the local static catalog
  const localMatches = useMemo<SuggestionItem[]>(() => {
    const q = query.trim().toLowerCase();
    return SUPPORTED_SYMBOLS.filter((item) => {
      const matchesQuery =
        !q ||
        item.symbol.toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q);
      return matchesQuery;
    })
      .slice(0, 6)
      .map((item) => ({ ...item, source: 'local' as const }));
  }, [query]);

  // Merged + market-filtered suggestion list
  const filteredSymbols = useMemo<SuggestionItem[]>(() => {
    const seen = new Set<string>();
    const merged: SuggestionItem[] = [];
    for (const item of [...localMatches, ...remoteItems]) {
      if (selectedMarket !== 'ALL' && item.market !== selectedMarket) continue;
      const key = item.symbol.toUpperCase();
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(item);
      if (merged.length >= 16) break;
    }
    return merged;
  }, [localMatches, remoteItems, selectedMarket]);

  // Live search: fires once the user STOPS typing (debounced), then queries the
  // local MCP search proxy; falls back to TradingView directly if offline.
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2 || !isOpen) {
      setRemoteItems([]);
      setIsSearching(false);
      return;
    }

    let cancelled = false;
    setIsSearching(true);
    const timer = setTimeout(async () => {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 4000);

      const mapRemote = (arr: any[]): SuggestionItem[] =>
        arr.map((s) => ({
          symbol: s.symbol,
          name: s.name,
          market: classifyRemoteMarket(s.exchange || '', s.type || ''),
          currency: s.currency || undefined,
          category: s.exchange || undefined,
          source: 'remote' as const,
        }));

      try {
        // 1. Local server proxy (preferred — proper TV headers)
        try {
          const res = await fetch(`${LOCAL_SERVER}/search?q=${encodeURIComponent(q)}&limit=14`, {
            signal: controller.signal,
          });
          if (res.ok) {
            const json = await res.json();
            if (!cancelled && Array.isArray(json.results)) {
              setRemoteItems(mapRemote(json.results));
              setIsSearching(false);
              clearTimeout(timeoutId);
              return;
            }
          }
        } catch {}

        if (cancelled) return;

        // 2. Direct TradingView symbol search (extension host_permissions allow this)
        const res = await fetch(
          `https://symbol-search.tradingview.com/symbol_search/v3/?text=${encodeURIComponent(q)}&start=0&hl=1&lang=en&domain=production`,
          { signal: controller.signal }
        );
        if (res.ok) {
          const json = await res.json();
          const stripTags = (v: any) => String(v == null ? '' : v).replace(/<\/?em>/g, '');
          const mapped = mapRemote(
            (Array.isArray(json.symbols) ? json.symbols : []).slice(0, 14).map((s: any) => ({
              symbol:
                Array.isArray(s.prefixed_exchange_symbols) && s.prefixed_exchange_symbols.length > 0
                  ? stripTags(s.prefixed_exchange_symbols[0].symbol)
                  : `${stripTags(s.exchange)}:${stripTags(s.symbol)}`,
              name: stripTags(s.description || s.symbol),
              exchange: stripTags(s.exchange),
              type: s.type || '',
              currency: s.currency_id || '',
            }))
          );
          if (!cancelled) setRemoteItems(mapped.filter((s) => !s.symbol.startsWith(':')));
        }
      } catch {
        // Both sources unavailable — static catalog results remain visible
      } finally {
        clearTimeout(timeoutId);
        if (!cancelled) setIsSearching(false);
      }
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, isOpen]);

  // Keep keyboard selection inside list bounds
  useEffect(() => {
    setSelectedIndex(-1);
  }, [filteredSymbols.length, query]);

  // Handle outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleSelect = (symbol: string) => {
    onSelectSymbol(symbol);
    setIsOpen(false);
    setQuery('');
    setRemoteItems([]);
    if (inputRef.current) {
      inputRef.current.blur();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setIsOpen(true);
      setSelectedIndex((prev) => Math.min(prev + 1, filteredSymbols.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) => Math.max(prev - 1, -1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (selectedIndex >= 0 && filteredSymbols[selectedIndex]) {
        handleSelect(filteredSymbols[selectedIndex].symbol);
      } else if (query.trim()) {
        handleSelect(query.trim().toUpperCase());
      }
    } else if (e.key === 'Escape') {
      setIsOpen(false);
    }
  };

  const getMarketBadgeColor = (market: AssetMarket) => {
    switch (market) {
      case 'IDX':
        return 'bg-blue-500/20 text-blue-400 border-blue-500/30';
      case 'US':
        return 'bg-cyan-500/20 text-cyan-400 border-cyan-500/30';
      case 'CRYPTO':
        return 'bg-purple-500/20 text-purple-400 border-purple-500/30';
      case 'COMMODITY':
        return 'bg-amber-500/20 text-amber-400 border-amber-500/30';
    }
  };

  const hasResults = filteredSymbols.length > 0;

  return (
    <div ref={containerRef} className="relative w-full">
      {/* Search Input Bar */}
      <div className="relative flex items-center">
        <div className="absolute left-3 text-slate-400 pointer-events-none">
          <Search className={`w-4 h-4 ${isLoading ? 'animate-spin text-trade-accent' : ''}`} />
        </div>

        <input
          ref={inputRef}
          type="text"
          value={query}
          onFocus={() => setIsOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setIsOpen(true);
            setSelectedIndex(-1);
          }}
          onKeyDown={handleKeyDown}
          placeholder={`Cari emiten / komoditi (BBCA, NVDA, GOLD)...`}
          className="w-full bg-trade-card border border-trade-border focus:border-trade-accent focus:ring-1 focus:ring-trade-accent rounded-xl pl-9 pr-10 py-2.5 text-sm text-white placeholder-slate-500 font-mono transition-all outline-none"
        />

        {isSearching ? (
          <div className="absolute right-3 text-trade-accent pointer-events-none">
            <Loader2 className="w-4 h-4 animate-spin" />
          </div>
        ) : (
          query && (
            <button
              onClick={() => setQuery('')}
              className="absolute right-3 text-slate-400 hover:text-white transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          )
        )}
      </div>

      {/* Autocomplete Dropdown */}
      {isOpen && (
        <div className="absolute z-50 left-0 right-0 mt-2 bg-trade-card border border-trade-border rounded-2xl shadow-2xl overflow-hidden backdrop-blur-xl">
          {/* Market Filter Chips */}
          <div className="flex items-center gap-1.5 p-2 bg-trade-surface/60 border-b border-trade-border text-xs">
            {(['ALL', 'IDX', 'US', 'CRYPTO', 'COMMODITY'] as const).map((mkt) => (
              <button
                key={mkt}
                onClick={() => setSelectedMarket(mkt)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-all ${
                  selectedMarket === mkt
                    ? 'bg-trade-accent text-white shadow-sm'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800'
                }`}
              >
                {mkt === 'ALL' ? 'Semua' : mkt}
              </button>
            ))}
          </div>

          {/* Results List */}
          <div className="max-h-72 overflow-y-auto py-1">
            {hasResults ? (
              <>
                {filteredSymbols.map((item, idx) => (
                  <button
                    key={`${item.source}-${item.symbol}`}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleSelect(item.symbol)}
                    onMouseEnter={() => setSelectedIndex(idx)}
                    className={`w-full flex items-center justify-between px-3 py-2.5 cursor-pointer transition-colors text-left ${
                      idx === selectedIndex
                        ? 'bg-trade-accent/20 text-white'
                        : 'hover:bg-trade-surface text-slate-300'
                    }`}
                  >
                    <div className="flex items-center space-x-3 min-w-0">
                      <span className={`px-1.5 py-0.5 rounded border text-[10px] font-mono shrink-0 ${getMarketBadgeColor(item.market)}`}>
                        {item.market}
                      </span>
                      <div className="min-w-0">
                        <div className="font-mono font-semibold text-white text-xs flex items-center gap-1.5">
                          {item.symbol}
                          {item.source === 'remote' && (
                            <span className="text-[9px] px-1 py-0.5 rounded bg-slate-800 border border-trade-border text-slate-400 font-normal">
                              TV Live
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400 truncate max-w-[200px]">
                          {item.name}
                        </div>
                      </div>
                    </div>

                    <div className="text-right font-mono shrink-0 ml-2">
                      {typeof item.basePrice === 'number' ? (
                        <>
                          <div className="text-xs font-semibold text-slate-200">
                            {item.currency} {item.basePrice.toLocaleString()}
                          </div>
                          <div className="text-[10px] text-slate-500">{item.category}</div>
                        </>
                      ) : (
                        <div className="text-[10px] text-slate-500">{item.category || item.currency}</div>
                      )}
                    </div>
                  </button>
                ))}
              </>
            ) : isSearching ? (
              <div className="p-4 flex items-center justify-center gap-2 text-xs text-slate-400">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-trade-accent" />
                Mencari &quot;{query}&quot;...
              </div>
            ) : null}

            {/* Custom symbol action — always available while typing */}
            {query.trim() && (
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handleSelect(query.trim().toUpperCase())}
                className="w-full flex items-center gap-2 px-3 py-2.5 cursor-pointer transition-colors text-left border-t border-trade-border/60 hover:bg-trade-surface text-slate-400 hover:text-white"
              >
                <TrendingUp className="w-3.5 h-3.5 text-trade-gold shrink-0" />
                <span className="text-xs">
                  Analisis simbol kustom{' '}
                  <span className="font-mono font-semibold text-trade-accent">{query.trim().toUpperCase()}</span>
                </span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
