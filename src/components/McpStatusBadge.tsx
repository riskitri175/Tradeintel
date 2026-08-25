import React from 'react';
import { Activity, Radio } from 'lucide-react';

interface McpStatusBadgeProps {
  isOnline: boolean;
  latencyMs: number;
  source: 'mcp' | 'cache' | 'fallback';
}

export const McpStatusBadge: React.FC<McpStatusBadgeProps> = ({ isOnline, latencyMs, source }) => {
  return (
    <div className="flex items-center space-x-2 text-[11px] font-mono">
      {isOnline ? (
        <div className="flex items-center space-x-1.5 px-2 py-0.5 rounded-full bg-emerald-950/80 border border-emerald-500/30 text-emerald-400">
          <span className="relative flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
            <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
          </span>
          <Radio className="w-3 h-3" />
          <span>MCP Server ({latencyMs}ms)</span>
        </div>
      ) : (
        <div className="flex items-center space-x-1.5 px-2 py-0.5 rounded-full bg-amber-950/70 border border-amber-500/30 text-amber-400" title="TradingView MCP Server running in standalone fallback mode">
          <Activity className="w-3 h-3 text-amber-400" />
          <span>Local Engine (Sim)</span>
        </div>
      )}

      {source === 'cache' && (
        <span className="px-1.5 py-0.5 rounded bg-blue-950/80 border border-blue-500/30 text-blue-300 text-[10px]">
          Cached (60s)
        </span>
      )}
    </div>
  );
};
