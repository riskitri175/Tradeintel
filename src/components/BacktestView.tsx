import React, { useState, useCallback } from 'react';
import { mcpBridge } from '../lib/mcp/mcpClient';
import { runBacktest, type BacktestOutput } from '../lib/backtest/engine';
import type { Timeframe, BacktestConfig } from '../types';
import { Play, AlertTriangle, BarChart3, ChevronDown, ChevronUp } from 'lucide-react';

const TIMEFRAMES: { value: Timeframe; label: string }[] = [
  { value: '1D', label: '1D' },
  { value: '4h', label: '4H' },
  { value: '1h', label: '1H' },
];

const RANGES: { value: 1 | 3 | 6; label: string }[] = [
  { value: 1, label: '1M' },
  { value: 3, label: '3M' },
  { value: 6, label: '6M' },
];

interface Props {
  currentSymbol?: string;
}

export const BacktestView: React.FC<Props> = ({ currentSymbol }) => {
  const [symbol, setSymbol] = useState(currentSymbol ?? '');
  const [timeframe, setTimeframe] = useState<Timeframe>('1D');
  const [rangeMonths, setRangeMonths] = useState<1 | 3 | 6>(3);
  const [side, setSide] = useState<'ALL' | 'LONG' | 'SHORT'>('ALL');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<BacktestOutput | null>(null);
  const [showTrades, setShowTrades] = useState(false);

  const handleRun = useCallback(async () => {
    const sym = symbol.trim().toUpperCase();
    if (!sym) { setError('Masukkan simbol'); return; }
    setLoading(true);
    setError('');
    setResult(null);
    try {
      const resp = await mcpBridge.getHistoricalCandles(sym, timeframe, rangeMonths);
      if (!resp || !resp.candles || resp.candles.length < 60) {
        setError(`Data historis tidak cukup (${resp?.bars_count ?? 0} bar). Minimal 60 bar.`);
        setLoading(false);
        return;
      }
      const cfg: BacktestConfig = { symbol: sym, timeframe, rangeMonths, side: side === 'ALL' ? undefined : side };
      const output = runBacktest(resp.candles, cfg, sym.includes('IDX') ? 0 : 2);
      setResult(output);
    } catch (err: any) {
      setError(err?.message ?? 'Gagal menjalankan backtest');
    }
    setLoading(false);
  }, [symbol, timeframe, rangeMonths, side]);

  const stats = result?.stats;

  return (
    <div className="space-y-4">
      {/* Config Bar */}
      <div className="bg-trade-card border border-trade-border rounded-2xl p-4 shadow-xl">
        <div className="flex items-center space-x-2 text-sm font-bold text-white mb-3">
          <BarChart3 className="w-5 h-5 text-emerald-400" />
          <span>Historical Backtest Engine</span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {/* Symbol */}
          <input
            value={symbol}
            onChange={(e) => setSymbol(e.target.value)}
            placeholder="IDX:BBCA"
            className="col-span-2 sm:col-span-1 px-3 py-2 rounded-lg bg-trade-surface border border-trade-border text-white text-xs font-mono placeholder-slate-500 focus:outline-none focus:border-emerald-500/50"
          />

          {/* Timeframe */}
          <div className="flex gap-1">
            {TIMEFRAMES.map((tf) => (
              <button
                key={tf.value}
                onClick={() => setTimeframe(tf.value)}
                className={`flex-1 py-2 rounded-lg text-[10px] font-semibold transition-all ${
                  timeframe === tf.value
                    ? 'bg-emerald-600 text-white'
                    : 'bg-trade-surface border border-trade-border text-slate-400 hover:text-white'
                }`}
              >
                {tf.label}
              </button>
            ))}
          </div>

          {/* Range */}
          <div className="flex gap-1">
            {RANGES.map((r) => (
              <button
                key={r.value}
                onClick={() => setRangeMonths(r.value)}
                className={`flex-1 py-2 rounded-lg text-[10px] font-semibold transition-all ${
                  rangeMonths === r.value
                    ? 'bg-emerald-600 text-white'
                    : 'bg-trade-surface border border-trade-border text-slate-400 hover:text-white'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>

          {/* Side */}
          <div className="flex gap-1">
            {(['ALL', 'LONG', 'SHORT'] as const).map((s) => (
              <button
                key={s}
                onClick={() => setSide(s)}
                className={`flex-1 py-2 rounded-lg text-[10px] font-semibold transition-all ${
                  side === s
                    ? s === 'LONG' ? 'bg-emerald-600 text-white' : s === 'SHORT' ? 'bg-rose-600 text-white' : 'bg-trade-accent text-white'
                    : 'bg-trade-surface border border-trade-border text-slate-400 hover:text-white'
                }`}
              >
                {s}
              </button>
            ))}
          </div>

          {/* Run */}
          <button
            onClick={() => void handleRun()}
            disabled={loading}
            className="py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold transition-all flex items-center justify-center gap-1"
          >
            {loading ? (
              <span className="animate-pulse">Loading...</span>
            ) : (
              <>
                <Play className="w-3 h-3" />
                Run
              </>
            )}
          </button>
        </div>

        {error && (
          <div className="mt-2 p-2 rounded-lg bg-rose-500/15 text-rose-300 text-[11px] flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            {error}
          </div>
        )}
      </div>

      {/* Results */}
      {stats && (
        <>
          {/* Summary Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <StatCard
              label="Win Rate"
              value={`${stats.winRate}%`}
              color={stats.winRate >= 55 ? 'text-emerald-400' : stats.winRate >= 40 ? 'text-amber-400' : 'text-rose-400'}
              sub={`${stats.wins}W / ${stats.losses}L`}
            />
            <StatCard
              label="Max Drawdown"
              value={`${stats.maxDrawdown}%`}
              color={stats.maxDrawdown <= 10 ? 'text-emerald-400' : stats.maxDrawdown <= 25 ? 'text-amber-400' : 'text-rose-400'}
              sub="peak-to-trough"
            />
            <StatCard
              label="Profit Factor"
              value={stats.profitFactor >= 99 ? '∞' : String(stats.profitFactor)}
              color={stats.profitFactor >= 2 ? 'text-emerald-400' : stats.profitFactor >= 1 ? 'text-amber-400' : 'text-rose-400'}
              sub={`gross ${stats.grossProfit.toFixed(1)} / ${stats.grossLoss.toFixed(1)}`}
            />
            <StatCard
              label="Expectancy"
              value={`${stats.expectancy > 0 ? '+' : ''}${stats.expectancy.toFixed(2)}%`}
              color={stats.expectancy > 0 ? 'text-emerald-400' : 'text-rose-400'}
              sub={`avg W ${stats.avgWinPercent.toFixed(1)}% / L ${stats.avgLossPercent.toFixed(1)}%`}
            />
          </div>

          {/* Equity Curve */}
          {result.stats.equityCurve.length > 1 && (
            <div className="bg-trade-card border border-trade-border rounded-2xl p-4 shadow-xl">
              <div className="text-xs font-bold text-white mb-2">Equity Curve</div>
              <EquityCurve data={result.stats.equityCurve} />
              <div className="flex justify-between text-[9px] font-mono text-slate-500 mt-1">
                <span>Start (100)</span>
                <span>{result.trades.length} trades</span>
                <span>{result.stats.equityCurve[result.stats.equityCurve.length - 1]?.toFixed(1)}</span>
              </div>
            </div>
          )}

          {/* Trades Table */}
          <div className="bg-trade-card border border-trade-border rounded-2xl p-4 shadow-xl">
            <button
              onClick={() => setShowTrades(!showTrades)}
              className="flex items-center justify-between w-full text-xs font-bold text-white"
            >
              <span>Trades ({stats.totalTrades})</span>
              {showTrades ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>

            {showTrades && (
              <div className="mt-3 max-h-80 overflow-y-auto">
                <table className="w-full text-[10px]">
                  <thead>
                    <tr className="text-slate-500 border-b border-trade-border">
                      <th className="text-left py-1.5 font-medium">#</th>
                      <th className="text-left py-1.5 font-medium">Side</th>
                      <th className="text-right py-1.5 font-medium">Entry</th>
                      <th className="text-right py-1.5 font-medium">Exit</th>
                      <th className="text-right py-1.5 font-medium">PnL%</th>
                      <th className="text-center py-1.5 font-medium">Outcome</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.trades.map((t, i) => (
                      <tr key={t.id} className="border-b border-trade-border/30">
                        <td className="py-1.5 text-slate-400">{i + 1}</td>
                        <td className={`py-1.5 font-semibold ${t.side === 'LONG' ? 'text-emerald-400' : 'text-rose-400'}`}>
                          {t.side}
                        </td>
                        <td className="py-1.5 text-right text-slate-300 font-mono">{t.entry.toFixed(2)}</td>
                        <td className="py-1.5 text-right text-slate-300 font-mono">{t.exit?.toFixed(2) ?? '-'}</td>
                        <td className={`py-1.5 text-right font-mono font-semibold ${t.pnlPercent >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                          {t.pnlPercent > 0 ? '+' : ''}{t.pnlPercent.toFixed(2)}%
                        </td>
                        <td className="py-1.5 text-center">
                          <span className={`px-1.5 py-0.5 rounded text-[8px] font-bold ${
                            t.outcome === 'WIN' ? 'bg-emerald-500/20 text-emerald-300'
                              : t.outcome === 'LOSS' ? 'bg-rose-500/20 text-rose-300'
                                : 'bg-slate-500/20 text-slate-400'
                          }`}>
                            {t.outcome}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {/* Empty state */}
      {!result && !loading && (
        <div className="text-center py-8 text-slate-500 text-xs">
          <BarChart3 className="w-8 h-8 mx-auto mb-2 opacity-30" />
          Masukkan simbol dan klik Run untuk menjalankan backtest historis.
          <br />
          <span className="text-[10px] text-slate-600">
            Minimum 50 candle diperlukan. Data diambil dari TradingView.
          </span>
        </div>
      )}
    </div>
  );
};

// ── Sub-components ──────────────────────────────────────────────────────────

function StatCard({ label, value, color, sub }: { label: string; value: string; color: string; sub: string }) {
  return (
    <div className="bg-trade-card border border-trade-border rounded-xl p-3 shadow-xl">
      <div className="text-[10px] text-slate-500 mb-1">{label}</div>
      <div className={`text-lg font-bold font-mono ${color}`}>{value}</div>
      <div className="text-[9px] text-slate-600 mt-0.5">{sub}</div>
    </div>
  );
}

function EquityCurve({ data }: { data: number[] }) {
  const uid = React.useId();
  const gradId = `eqFill-${uid}`;
  if (data.length < 2) return null;
  const max = Math.max(...data);
  const min = Math.min(...data);
  const range = max - min || 1;
  const h = 60;
  const w = 100;

  const points = data.map((v, i) => {
    const x = (i / (data.length - 1)) * w;
    const y = h - ((v - min) / range) * h;
    return `${x},${y}`;
  }).join(' ');

  const isUp = data[data.length - 1] >= data[0];

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full" style={{ height: '60px' }}>
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={isUp ? '#10b981' : '#f43f5e'} stopOpacity="0.3" />
          <stop offset="100%" stopColor={isUp ? '#10b981' : '#f43f5e'} stopOpacity="0" />
        </linearGradient>
      </defs>
      {/* Fill area */}
      <polygon
        points={`0,${h} ${points} ${w},${h}`}
        fill={`url(#${gradId})`}
      />
      {/* Line */}
      <polyline
        points={points}
        fill="none"
        stroke={isUp ? '#10b981' : '#f43f5e'}
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      {/* Start line */}
      <line x1="0" y1={h - ((data[0] - min) / range) * h} x2={w} y2={h - ((data[0] - min) / range) * h} stroke="#475569" strokeWidth="0.5" strokeDasharray="2,2" />
    </svg>
  );
}
