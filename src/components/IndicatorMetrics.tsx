import React from 'react';
import { TechnicalIndicators, AssetInfo } from '../types';
import { Activity, Zap, TrendingUp, TrendingDown, Shield, Compass } from 'lucide-react';

interface IndicatorMetricsProps {
  indicators: TechnicalIndicators;
  assetInfo: AssetInfo;
}

export const IndicatorMetrics: React.FC<IndicatorMetricsProps> = ({ indicators, assetInfo }) => {
  const { rsi_14, macd, ema, bollinger_bands, stochastic, atr_14, support_resistance } = indicators;

  // RSI Gauge calculation
  const getRsiColor = (rsi: number) => {
    if (rsi <= 30) return { text: 'text-emerald-400', bg: 'bg-emerald-500', label: 'OVERSOLD (Reversal Bullish)' };
    if (rsi >= 70) return { text: 'text-rose-400', bg: 'bg-rose-500', label: 'OVERBOUGHT (Exhaustion Risk)' };
    return { text: 'text-blue-400', bg: 'bg-blue-500', label: 'NEUTRAL ZONE' };
  };

  const rsiInfo = getRsiColor(rsi_14);

  // EMA status badge
  const getEmaStatusBadge = () => {
    switch (ema.status) {
      case 'GOLDEN_CROSS':
        return <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 text-[10px] font-bold">🌟 GOLDEN CROSS</span>;
      case 'DEATH_CROSS':
        return <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-400 border border-rose-500/40 text-[10px] font-bold">⚠️ DEATH CROSS</span>;
      case 'BULLISH_ALIGNMENT':
        return <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 text-[10px] font-bold">📈 BULLISH ALIGNED</span>;
      case 'BEARISH_ALIGNMENT':
        return <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-400 border border-rose-500/40 text-[10px] font-bold">📉 BEARISH ALIGNED</span>;
      default:
        return <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700 text-[10px]">NEUTRAL</span>;
    }
  };

  const formatPrice = (val: number) => {
    if (assetInfo.currency === 'IDR') return `Rp ${val.toLocaleString('id-ID')}`;
    return `$${val.toLocaleString('en-US')}`;
  };

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5 font-mono">
      {/* 1. RSI (14) Card */}
      <div className="bg-trade-card border border-trade-border rounded-2xl p-3.5 shadow-md flex flex-col justify-between">
        <div>
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center space-x-1.5 text-xs font-bold text-slate-200">
              <Activity className="w-4 h-4 text-trade-accent" />
              <span>RSI (14) Momentum</span>
            </div>
            <span className={`text-base font-extrabold ${rsiInfo.text}`}>
              {rsi_14.toFixed(1)}
            </span>
          </div>

          {/* Visual Gauge Bar */}
          <div className="relative w-full h-2.5 bg-trade-surface rounded-full overflow-hidden mb-1.5 border border-trade-border">
            <div
              className={`h-full ${rsiInfo.bg} transition-all duration-500 rounded-full`}
              style={{ width: `${Math.min(Math.max(rsi_14, 0), 100)}%` }}
            />
            <div className="absolute top-0 bottom-0 left-[30%] w-0.5 bg-slate-600/80" title="Oversold (30)" />
            <div className="absolute top-0 bottom-0 left-[70%] w-0.5 bg-slate-600/80" title="Overbought (70)" />
          </div>
        </div>

        <div className="flex justify-between text-[10px] text-slate-500 pt-1">
          <span>Oversold ≤30</span>
          <span className={`font-semibold ${rsiInfo.text}`}>{rsiInfo.label}</span>
          <span>Overbought ≥70</span>
        </div>
      </div>

      {/* 2. MACD (12, 26, 9) Card */}
      <div className="bg-trade-card border border-trade-border rounded-2xl p-3.5 shadow-md flex flex-col justify-between">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center space-x-1.5 text-xs font-bold text-slate-200">
            <Zap className="w-4 h-4 text-trade-gold" />
            <span>MACD (12, 26, 9)</span>
          </div>
          <div className="flex items-center space-x-1">
            {macd.histogram >= 0 ? (
              <span className="flex items-center text-xs font-bold text-emerald-400">
                <TrendingUp className="w-3.5 h-3.5 mr-0.5" /> Bullish Crossover
              </span>
            ) : (
              <span className="flex items-center text-xs font-bold text-rose-400">
                <TrendingDown className="w-3.5 h-3.5 mr-0.5" /> Bearish Crossover
              </span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 text-xs bg-trade-surface/80 p-2 rounded-xl border border-trade-border/60">
          <div>
            <div className="text-[10px] text-slate-500">MACD Line</div>
            <div className="font-semibold text-slate-200">{macd.macd_line}</div>
          </div>
          <div>
            <div className="text-[10px] text-slate-500">Signal Line</div>
            <div className="font-semibold text-slate-200">{macd.signal_line}</div>
          </div>
          <div>
            <div className="text-[10px] text-slate-500">Histogram</div>
            <div className={`font-bold ${macd.histogram >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
              {macd.histogram >= 0 ? '+' : ''}{macd.histogram}
            </div>
          </div>
        </div>
      </div>

      {/* 3. EMA Ribbons (20, 50, 200) */}
      <div className="bg-trade-card border border-trade-border rounded-2xl p-3.5 shadow-md flex flex-col justify-between">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center space-x-1.5 text-xs font-bold text-slate-200">
            <Compass className="w-4 h-4 text-cyan-400" />
            <span>EMA Ribbons (20, 50, 200)</span>
          </div>
          {getEmaStatusBadge()}
        </div>

        <div className="grid grid-cols-3 gap-2 text-xs">
          <div className="bg-trade-surface/60 p-2 rounded-xl border border-trade-border/40">
            <div className="text-[10px] text-cyan-400 font-bold">EMA 20</div>
            <div className="font-semibold text-slate-200 mt-0.5">{formatPrice(ema.ema_20)}</div>
          </div>
          <div className="bg-trade-surface/60 p-2 rounded-xl border border-trade-border/40">
            <div className="text-[10px] text-amber-400 font-bold">EMA 50</div>
            <div className="font-semibold text-slate-200 mt-0.5">{formatPrice(ema.ema_50)}</div>
          </div>
          <div className="bg-trade-surface/60 p-2 rounded-xl border border-trade-border/40">
            <div className="text-[10px] text-purple-400 font-bold">EMA 200</div>
            <div className="font-semibold text-slate-200 mt-0.5">{formatPrice(ema.ema_200)}</div>
          </div>
        </div>
      </div>

      {/* 4. Bollinger Bands */}
      <div className="bg-trade-card border border-trade-border rounded-2xl p-3.5 shadow-md flex flex-col justify-between">
        <div className="text-xs font-bold text-slate-200 mb-2 flex items-center justify-between">
          <span>Bollinger Bands (20, 2)</span>
          <span className="text-[10px] text-slate-400">BW: {bollinger_bands.bandwidth}%</span>
        </div>
        <div className="grid grid-cols-3 gap-2 text-[11px] bg-trade-surface/60 p-2 rounded-xl">
          <div>
            <div className="text-slate-500 text-[10px]">Upper</div>
            <div className="text-slate-200 font-semibold">{formatPrice(bollinger_bands.upper)}</div>
          </div>
          <div>
            <div className="text-slate-500 text-[10px]">Middle</div>
            <div className="text-slate-200 font-semibold">{formatPrice(bollinger_bands.middle)}</div>
          </div>
          <div>
            <div className="text-slate-500 text-[10px]">Lower</div>
            <div className="text-slate-200 font-semibold">{formatPrice(bollinger_bands.lower)}</div>
          </div>
        </div>
      </div>

      {/* 5. Stochastic & ATR */}
      <div className="bg-trade-card border border-trade-border rounded-2xl p-3.5 shadow-md flex flex-col justify-between">
        <div className="text-xs font-bold text-slate-200 mb-2 flex items-center justify-between">
          <span>Stochastic & ATR (14)</span>
          <span className={`text-[10px] font-bold ${
            stochastic.condition === 'OVERSOLD' ? 'text-emerald-400' : (stochastic.condition === 'OVERBOUGHT' ? 'text-rose-400' : 'text-slate-400')
          }`}>
            {stochastic.condition}
          </span>
        </div>
        <div className="grid grid-cols-3 gap-2 text-[11px] bg-trade-surface/60 p-2 rounded-xl">
          <div>
            <div className="text-slate-500 text-[10px]">%K Fast</div>
            <div className="text-slate-200 font-semibold">{stochastic.k}</div>
          </div>
          <div>
            <div className="text-slate-500 text-[10px]">%D Slow</div>
            <div className="text-slate-200 font-semibold">{stochastic.d}</div>
          </div>
          <div>
            <div className="text-slate-500 text-[10px]">ATR Vol</div>
            <div className="text-slate-200 font-semibold">{formatPrice(atr_14)}</div>
          </div>
        </div>
      </div>

      {/* 6. Support & Resistance Key Levels */}
      <div className="bg-trade-card border border-trade-border rounded-2xl p-3.5 shadow-md flex flex-col justify-between">
        <div className="flex items-center space-x-1.5 text-xs font-bold text-slate-200 mb-2">
          <Shield className="w-4 h-4 text-emerald-400" />
          <span>Support & Resistance Zones</span>
        </div>
        <div className="grid grid-cols-2 gap-2 text-xs">
          <div className="bg-emerald-950/20 border border-emerald-500/20 p-1.5 rounded-xl">
            <div className="text-[10px] text-emerald-400 font-bold mb-0.5">Support</div>
            <div className="flex justify-between text-[11px] text-slate-300">
              <span>S1:</span>
              <span className="font-semibold">{formatPrice(support_resistance.support_1)}</span>
            </div>
            <div className="flex justify-between text-[11px] text-slate-300">
              <span>S2:</span>
              <span className="font-semibold">{formatPrice(support_resistance.support_2)}</span>
            </div>
          </div>

          <div className="bg-rose-950/20 border border-rose-500/20 p-1.5 rounded-xl">
            <div className="text-[10px] text-rose-400 font-bold mb-0.5">Resistance</div>
            <div className="flex justify-between text-[11px] text-slate-300">
              <span>R1:</span>
              <span className="font-semibold">{formatPrice(support_resistance.resistance_1)}</span>
            </div>
            <div className="flex justify-between text-[11px] text-slate-300">
              <span>R2:</span>
              <span className="font-semibold">{formatPrice(support_resistance.resistance_2)}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
