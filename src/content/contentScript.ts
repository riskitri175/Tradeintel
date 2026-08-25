// TradeIntel Content Script Orchestrator (REQ-3.1)
// Deteksi host -> cek pengaturan overlay -> mount widget Smart Assistant.

import type { ConsensusAnalysis } from '../types';
import type { WatchlistRules } from '../lib/watchlist';
import { detectHost } from './hostDetector';
import { mountAssistantWidget } from './widget/assistantWidget';

interface OverlaySettings {
  enabled: Record<string, boolean>;
}

function sendBg<T = unknown>(type: string, payload?: unknown): Promise<T | undefined> {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage({ type, payload }, (res: any) => {
        void chrome.runtime.lastError; // abaikan error channel
        resolve(res as T | undefined);
      });
    } catch {
      resolve(undefined);
    }
  });
}

function buildRulesFromConsensus(c: ConsensusAnalysis | null): WatchlistRules | undefined {
  const tp = c?.ai_consensus?.trade_parameters;
  if (!tp) return undefined;
  const rules: WatchlistRules = {};
  const [lo, hi] = tp.entry_zone;
  if ([lo, hi].every((v) => typeof v === 'number' && Number.isFinite(v))) {
    rules.entryZone = [Math.min(lo, hi), Math.max(lo, hi)];
  }
  if (Number.isFinite(tp.take_profit_1)) rules.breakoutAbove = tp.take_profit_1;
  if (Number.isFinite(tp.stop_loss)) rules.stopLossBelow = tp.stop_loss;
  return Object.keys(rules).length ? rules : undefined;
}

async function init(): Promise<void> {
  const host = detectHost();
  if (!host) return;

  const settings = await sendBg<OverlaySettings>('OVERLAY_GET_SETTINGS');
  if (settings && settings.enabled && settings.enabled[host.id] === false) {
    return;
  }

  let cachedSymbol = host.extractSymbol();

  mountAssistantWidget(host, {
    async fetchConsensus() {
      // Re-extract setiap poll - user bisa pindah instrumen tanpa reload halaman
      const sym = host.extractSymbol() || cachedSymbol;
      cachedSymbol = sym;
      if (!sym) return null;
      const res = await sendBg<{ success: boolean; data?: ConsensusAnalysis }>('GET_CONSENSUS', {
        symbol: sym,
      });
      return res && res.success ? res.data ?? null : null;
    },
    isWatched: async () => {
      const res = await sendBg<boolean>('WATCHLIST_IS_ADDED', { symbol: cachedSymbol });
      return !!res;
    },
    toggleWatchlist: async (consensus) => {
      const sym = host.extractSymbol() || cachedSymbol;
      if (!sym) throw new Error('Simbol tidak terdeteksi');
      const res = await sendBg<{ added: boolean }>('WATCHLIST_TOGGLE', {
        symbol: sym,
        rules: buildRulesFromConsensus(consensus),
      });
      return !!(res && res.added);
    },
    openDashboard: (symbol) => {
      void sendBg('OPEN_DASHBOARD', { symbol });
    },
  });

  // Simbol bisa berubah karena SPA navigation tanpa reload
  let lastPath = window.location.pathname + window.location.hash;
  window.setInterval(() => {
    const nowPath = window.location.pathname + window.location.hash;
    if (nowPath !== lastPath) {
      lastPath = nowPath;
      cachedSymbol = host.extractSymbol();
    }
  }, 1500);

}

void init();
