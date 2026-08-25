import React, { useCallback, useEffect, useState } from 'react';
import { ScanMarket, ScanPreset, ScanResponse } from '../types';
import { mcpBridge } from '../lib/mcp/mcpClient';
import { formatPlanPrice } from '../lib/tradePlan';
import { parseNLQuery, applyNlpFilter, describeFilter } from '../lib/nlpQueryParser';
import type { NlpFilter } from '../types';
import {
  RefreshCw, AlertCircle, Radar, TrendingUp, TrendingDown, Minus, Zap, Database, Search, Sparkles,
} from 'lucide-react';

interface ScreenerViewProps {
  /** Dipanggil saat baris hasil diklik (buka simbol di dashboard). */
  onSelectSymbol?: (symbol: string) => void;
  /** Mode padat untuk popup (kolom lebih sedikit). */
  compact?: boolean;
}

const MARKETS: { key: ScanMarket; label: string }[] = [
  { key: 'IDX', label: 'IDX' },
  { key: 'US', label: 'US' },
  { key: 'CRYPTO', label: 'CRYPTO' },
  { key: 'GOLD', label: 'GOLD' },
];

const PRESETS: { key: ScanPreset; label: string }[] = [
  { key: 'ALL', label: 'Semua Sinyal Terkuat' },
  { key: 'BULLISH_REVERSAL', label: 'Bullish Reversal' },
  { key: 'VOLUME_BREAKOUT', label: 'Breakout Volume Tinggi' },
  { key: 'VALUE_MOMENTUM', label: 'Dividend & Value Momentum' },
];

const ACTION_STYLE: Record<string, string> = {
  STRONG_BUY: 'bg-emerald-500 text-slate-950 font-bold',
  BUY: 'bg-emerald-500/20 text-emerald-300',
  BUY_DIVERGENCE: 'bg-cyan-500/20 text-cyan-300',
  NEUTRAL: 'bg-slate-600/40 text-slate-300',
  SELL: 'bg-rose-500/20 text-rose-300',
  STRONG_SELL: 'bg-rose-500 text-white font-bold',
};

function ActionIcon({ action }: { action: string }) {
  if (action.includes('BUY')) return <TrendingUp className="w-3 h-3" />;
  if (action.includes('SELL')) return <TrendingDown className="w-3 h-3" />;
  return <Minus className="w-3 h-3" />;
}

function confidenceColor(score: number): string {
  if (score >= 75) return 'bg-emerald-500';
  if (score >= 55) return 'bg-amber-400';
  return 'bg-slate-500';
}

export const ScreenerView: React.FC<ScreenerViewProps> = ({ onSelectSymbol, compact = false }) => {
  const [market, setMarket] = useState<ScanMarket>('IDX');
  const [preset, setPreset] = useState<ScanPreset>('ALL');
  const [data, setData] = useState<ScanResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // ── NLP Query (REQ-4.2) ──
  const [nlQuery, setNlQuery] = useState('');
  const [activeNlpFilter, setActiveNlpFilter] = useState<NlpFilter | null>(null);
  const [nlMode, setNlMode] = useState(false); // NLP mode aktif

  /** Parse NL query → update market + simpan filter. */
  const handleNlSubmit = useCallback(() => {
    const text = nlQuery.trim();
    if (!text) { setActiveNlpFilter(null); setNlMode(false); return; }
    const filter = parseNLQuery(text);
    setActiveNlpFilter(filter);
    setNlMode(true);
    if (filter.market) setMarket(filter.market);
  }, [nlQuery]);

  const runScan = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setData(null);
    }
    setError(null);
    try {
      const limit = nlMode && activeNlpFilter?.limit ? Math.max(activeNlpFilter.limit, 50) : compact ? 12 : 24;
      const res = await mcpBridge.scanMarket(market, preset, limit);

      // Client-side NLP filter (apply indikator filter, sort, limit)
      if (nlMode && activeNlpFilter && res.results.length > 0) {
        const filtered = applyNlpFilter(res.results, activeNlpFilter);
        setData({ ...res, results: filtered, returned: filtered.length });
      } else {
        setData(res);
      }
    } catch (err: any) {
      setError(
        err?.message
          ? `Scan gagal: ${err.message}. Pastikan MCP Server lokal berjalan (npm run server:dev).`
          : 'Scan gagal — MCP Server lokal tidak terjangkau.'
      );
    } finally {
      setLoading(false);
    }
  }, [market, preset, compact, nlMode, activeNlpFilter]);

  useEffect(() => {
    runScan(false);
  }, [runScan]);

  return (
    <div className="space-y-3">
      {/* ── NLP Search Bar (REQ-4.2) ── */}
      {!compact && (
        <div className="relative">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Sparkles className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500" />
              <input
                value={nlQuery}
                onChange={(e) => setNlQuery(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') handleNlSubmit(); }}
                placeholder='Cari saham IDX perbankan RSI di bawah 40...'
                className="w-full pl-8 pr-3 py-2 rounded-lg bg-trade-card border border-trade-border text-white text-xs placeholder-slate-500 focus:outline-none focus:border-trade-accent"
              />
            </div>
            <button
              onClick={handleNlSubmit}
              className="px-3 py-2 rounded-lg bg-trade-accent hover:opacity-90 text-white text-xs font-semibold transition-all flex items-center gap-1"
            >
              <Search className="w-3 h-3" />
              Cari
            </button>
          </div>
          {nlMode && activeNlpFilter && (
            <div className="mt-1.5 flex items-center gap-2">
              <span className="text-[9px] px-2 py-0.5 rounded bg-trade-accent/15 text-trade-accent font-mono">
                NLP Active: {describeFilter(activeNlpFilter)}
              </span>
              <button
                onClick={() => { setNlMode(false); setActiveNlpFilter(null); setNlQuery(''); }}
                className="text-[9px] text-slate-500 hover:text-white"
              >
                ✕ Clear
              </button>
            </div>
          )}
        </div>
      )}

      {/* Kontrol pasar & preset */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center rounded-lg bg-trade-card border border-trade-border p-0.5">
          {MARKETS.map((m) => (
            <button
              key={m.key}
              onClick={() => setMarket(m.key)}
              className={`px-2.5 py-1 rounded-md text-[10px] font-mono font-bold tracking-wide transition-all ${
                market === m.key ? 'bg-trade-accent text-white shadow' : 'text-slate-400 hover:text-white'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        <select
          value={preset}
          onChange={(e) => setPreset(e.target.value as ScanPreset)}
          className="flex-1 min-w-[150px] bg-trade-card border border-trade-border rounded-lg px-2 py-1.5 text-[10px] font-mono font-semibold text-slate-200 outline-none focus:border-trade-accent"
        >
          {PRESETS.map((p) => (
            <option key={p.key} value={p.key}>{p.label}</option>
          ))}
        </select>

        <button
          onClick={() => runScan(true)}
          disabled={loading}
          title="Pindai ulang pasar"
          className="p-1.5 rounded-lg bg-trade-card border border-trade-border hover:border-trade-accent text-slate-400 hover:text-white transition-all disabled:opacity-50 shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-trade-accent' : ''}`} />
        </button>
      </div>

      {/* Baris meta */}
      <div className="flex items-center gap-2 text-[9px] font-mono text-slate-500 px-0.5">
        <span className="flex items-center gap-1">
          <Radar className="w-3 h-3 text-trade-accent" /> AI CONSENSUS SCREENER
        </span>
        {data && (
          <>
            <span>• {data.scanned} emiten dipindai</span>
            <span>• top {data.returned}</span>
            <span>• {(data.elapsed_ms / 1000).toFixed(1)}s</span>
            {data.cached && (
              <span className="flex items-center gap-0.5 text-blue-400">
                <Database className="w-2.5 h-2.5" /> cache
              </span>
            )}
          </>
        )}
      </div>

      {/* Error */}
      {error && (
        <div className="p-3 rounded-xl bg-rose-950/50 border border-rose-500/50 text-rose-300 text-xs flex items-start space-x-2">
          <AlertCircle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Skeleton */}
      {loading && (
        <div className="space-y-1.5 animate-pulse">
          {Array.from({ length: compact ? 5 : 8 }).map((_, i) => (
            <div key={i} className="h-9 bg-trade-card rounded-xl border border-trade-border" />
          ))}
        </div>
      )}

      {/* Hasil */}
      {!loading && data && data.results.length === 0 && (
        <div className="p-4 rounded-xl bg-trade-card border border-trade-border text-center text-xs text-slate-400">
          Tidak ada emiten yang lolos filter <strong>{PRESETS.find((p) => p.key === preset)?.label}</strong> di pasar {market} saat ini.
        </div>
      )}

      {!loading && data && data.results.length > 0 && (
        <div className="space-y-1.5">
          {/* Header kolom */}
          <div className={`grid ${compact ? 'grid-cols-[1fr_70px_86px]' : 'grid-cols-[1fr_90px_60px_120px_46px]'} gap-2 px-2 text-[8px] font-mono uppercase tracking-wider text-slate-500`}>
            <span>Emiten</span>
            <span className="text-right">Harga</span>
            {!compact && <span className="text-right">RSI</span>}
            <span className="text-center">Aksi & Confidence</span>
            {!compact && <span className="text-right">R:R</span>}
          </div>

          {data.results.map((row, i) => (
            <button
              key={row.symbol}
              onClick={() => onSelectSymbol?.(row.symbol)}
              title={row.reasoning_bullet_points.join('\n')}
              className={`w-full grid ${compact ? 'grid-cols-[1fr_70px_86px]' : 'grid-cols-[1fr_90px_60px_120px_46px]'} gap-2 items-center px-2 py-1.5 rounded-xl bg-trade-card border border-trade-border hover:border-trade-accent hover:bg-trade-surface transition-all text-left`}
            >
              {/* Simbol & nama */}
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-[9px] font-mono text-slate-600 w-4">{i + 1}</span>
                  <span className="text-xs font-bold font-mono text-white truncate">{row.code}</span>
                  <span className={`text-[9px] font-semibold ${row.change_pct >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {row.change_pct >= 0 ? '+' : ''}{row.change_pct.toFixed(1)}%
                  </span>
                </div>
                <p className="text-[9px] text-slate-500 truncate pl-[22px]">{row.name}</p>
              </div>

              {/* Harga */}
              <div className="text-right">
                <span className="text-[11px] font-mono font-bold text-slate-200">
                  {formatPlanPrice(row.price)}
                </span>
                <p className="text-[8px] text-slate-600 font-mono">{row.currency}</p>
              </div>

              {/* RSI */}
              {!compact && (
                <div className="text-right">
                  <span className={`text-[11px] font-mono font-bold ${
                    row.rsi_14 <= 35 ? 'text-emerald-400' : row.rsi_14 >= 65 ? 'text-rose-400' : 'text-slate-300'
                  }`}>
                    {row.rsi_14.toFixed(0)}
                  </span>
                </div>
              )}

              {/* Aksi + confidence */}
              <div className="space-y-1">
                <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-mono whitespace-nowrap ${ACTION_STYLE[row.action] ?? ACTION_STYLE.NEUTRAL}`}>
                  <ActionIcon action={row.action} />
                  {row.action.replace(/_/g, ' ')}
                </span>
                <div className="flex items-center gap-1">
                  <div className="h-1 flex-1 rounded-full bg-black/40 overflow-hidden">
                    <div className={`h-full rounded-full ${confidenceColor(row.confidence_score)}`} style={{ width: `${Math.min(100, row.confidence_score)}%` }} />
                  </div>
                  <span className="text-[9px] font-mono font-bold text-slate-300 w-6 text-right">{row.confidence_score}</span>
                </div>
              </div>

              {/* R:R */}
              {!compact && (
                <div className="text-right">
                  <span className="inline-flex items-center gap-0.5 text-[10px] font-mono font-bold text-amber-300">
                    <Zap className="w-2.5 h-2.5" />
                    {row.trade_parameters.risk_reward_ratio.toFixed(1)}
                  </span>
                </div>
              )}
            </button>
          ))}
        </div>
      )}

      <p className="text-[9px] text-slate-600 font-mono leading-relaxed px-0.5">
        Konsensus AI = Teknikal 60% + Sentimen 25% + Risiko 15%. Klik baris untuk membuka dashboard detail. Alat bantu analisis — bukan jaminan profit.
      </p>
    </div>
  );
};
