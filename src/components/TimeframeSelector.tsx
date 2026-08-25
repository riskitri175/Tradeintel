import React from 'react';
import { Timeframe } from '../types';
import { Clock } from 'lucide-react';

interface TimeframeSelectorProps {
  selectedTimeframe: Timeframe;
  onSelectTimeframe: (tf: Timeframe) => void;
}

const TIMEFRAMES: { label: string; value: Timeframe; desc: string }[] = [
  { label: '1m', value: '1m', desc: '1 Minute Scalping' },
  { label: '5m', value: '5m', desc: '5 Minute Fast Scalp' },
  { label: '15m', value: '15m', desc: '15m Scalp / Intraday' },
  { label: '1h', value: '1h', desc: '1 Hour Trend' },
  { label: '4h', value: '4h', desc: '4 Hour Swing Setup' },
  { label: '1D', value: '1D', desc: 'Daily Macro Bias' },
];

export const TimeframeSelector: React.FC<TimeframeSelectorProps> = ({
  selectedTimeframe,
  onSelectTimeframe,
}) => {
  return (
    <div className="flex items-center space-x-1 bg-trade-card p-1 rounded-xl border border-trade-border">
      <div className="flex items-center px-2 text-slate-500 text-xs font-mono">
        <Clock className="w-3.5 h-3.5 mr-1" />
        <span className="hidden sm:inline">TF:</span>
      </div>
      {TIMEFRAMES.map((tf) => {
        const isActive = selectedTimeframe === tf.value;
        return (
          <button
            key={tf.value}
            onClick={() => onSelectTimeframe(tf.value)}
            title={tf.desc}
            className={`flex-1 py-1 px-2.5 rounded-lg text-xs font-mono font-semibold transition-all ${
              isActive
                ? 'bg-trade-accent text-white shadow-md'
                : 'text-slate-400 hover:text-slate-200 hover:bg-trade-surface'
            }`}
          >
            {tf.label}
          </button>
        );
      })}
    </div>
  );
};
