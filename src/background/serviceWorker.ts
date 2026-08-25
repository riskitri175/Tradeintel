import { mcpBridge } from '../lib/mcp/mcpClient';
import { IndicatorCache } from '../lib/mcp/cache';
import { analyzeSymbol } from '../lib/consensus/engine';
import {
  WatchlistItem, WatchlistRules, loadWatchlist,
  addToWatchlist, removeFromWatchlist, isInWatchlist, claimAlertSlot,
} from '../lib/watchlist';
import { evaluateTick } from '../lib/alertEngine';
import { tvQuoteStream } from '../lib/mcp/tvQuoteStream';
import type { ConsensusAnalysis } from '../types';
import { Timeframe } from '../types';


// Enable sidepanel to open on extension action click if supported
if (typeof chrome !== 'undefined' && chrome.sidePanel && chrome.sidePanel.setPanelBehavior) {
  chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch((error) => console.error('[TradeIntel] sidePanel.setPanelBehavior error:', error));
}

// ── Overlay settings ─────────────────────────────────────────────────────────

const OVERLAY_SETTINGS_KEY = 'tradeintel_overlay_settings';

interface OverlaySettings {
  enabled: Record<string, boolean>;
}

const DEFAULT_OVERLAY_SETTINGS: OverlaySettings = {
  enabled: { tradingview: true, binance: true, indodax: true, stockbit: true },
};

async function getOverlaySettings(): Promise<OverlaySettings> {
  try {
    const res = await chrome.storage.local.get(OVERLAY_SETTINGS_KEY);
    const saved = res[OVERLAY_SETTINGS_KEY] as OverlaySettings | undefined;
    return saved ? { enabled: { ...DEFAULT_OVERLAY_SETTINGS.enabled, ...saved.enabled } } : DEFAULT_OVERLAY_SETTINGS;
  } catch {
    return DEFAULT_OVERLAY_SETTINGS;
  }
}

// ── Dashboard deep-link helper ───────────────────────────────────────────────

function baseCode(symbol: string): string {
  return symbol.toUpperCase().split(':').pop() || symbol;
}

async function openDashboardTab(symbol: string): Promise<void> {
  try {
    const baseUrl = chrome.runtime.getURL('sidepanel.html');
    const targetUrl = `${baseUrl}?s=${encodeURIComponent(baseCode(symbol))}`;
    const tabs = await chrome.tabs.query({ url: `${baseUrl}*` });
    if (tabs.length > 0 && tabs[0].id != null) {
      await chrome.tabs.update(tabs[0].id, { active: true });
      // Kirim pesan agar tab yang sudah terbuka langsung pindah simbol
      try {
        await chrome.tabs.sendMessage(tabs[0].id, { type: 'OPEN_SYMBOL', payload: { symbol } });
      } catch {}
      return;
    }
    await chrome.tabs.create({ url: targetUrl });
  } catch {}
}

// ── Alert runtime (REQ-3.3): TV quote stream -> evaluasi rules -> notifikasi ──

let watchlistCache: WatchlistItem[] = [];

async function syncWatchlistSubscriptions(): Promise<void> {
  try {
    watchlistCache = await loadWatchlist();
    tvQuoteStream.syncSymbols(watchlistCache.map((w) => w.symbol));
  } catch {}
}

tvQuoteStream.onTick((tick) => {
  for (const item of watchlistCache) {
    // Tick datang dengan nama simbol format TV; cocokkan via code suffix
    const itemCode = item.symbol.toUpperCase().split(':').pop() || '';
    if (!itemCode || !tick.tvSymbol.endsWith(itemCode)) continue;

    for (const trigger of evaluateTick(item, tick.price)) {
      void claimAlertSlot(item.symbol, trigger.rule)
        .then((claimed) => {
          if (!claimed) return;
          const notifId = `ti|${trigger.rule}|${item.symbol}`;
          chrome.notifications.create(notifId, {
            type: 'basic',
            iconUrl: 'icons/icon128.png',
            title: trigger.title,
            message: trigger.message,
            priority: 2,
          });
        })
        .catch(() => {});
    }
  }
});

chrome.notifications.onClicked.addListener((notifId) => {
  const parts = notifId.split('|');
  if (parts[0] !== 'ti') return;
  void openDashboardTab(parts.slice(2).join('|'));
});

// ── Message router ───────────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  const { type, payload } = message;

  switch (type) {
    case 'GET_INDICATORS': {
      const { symbol, timeframe, skipCache } = payload as {
        symbol: string;
        timeframe: Timeframe;
        skipCache?: boolean;
      };
      mcpBridge
        .getIndicators(symbol, timeframe, skipCache)
        .then((data) => sendResponse({ success: true, data }))
        .catch((error) => sendResponse({ success: false, error: error.message }));
      return true;
    }

    case 'GET_CONSENSUS': {
      const { symbol } = payload as { symbol: string };
      analyzeSymbol(symbol, '1D')
        .then((data: ConsensusAnalysis | null) =>
          sendResponse(data ? { success: true, data } : { success: false })
        )
        .catch(() => sendResponse({ success: false }));
      return true;
    }

    case 'WATCHLIST_IS_ADDED': {
      isInWatchlist(payload?.symbol ?? '')
        .then(sendResponse)
        .catch(() => sendResponse(false));
      return true;
    }

    case 'WATCHLIST_TOGGLE': {
      const { symbol, rules } = payload as { symbol: string; rules?: WatchlistRules };
      isInWatchlist(symbol)
        .then(async (exists) => {
          if (exists) {
            await removeFromWatchlist(symbol);
            void syncWatchlistSubscriptions();
            sendResponse({ added: false });
          } else {
            await addToWatchlist({
              symbol,
              addedAt: Date.now(),
              source: rules ? 'consensus' : 'manual',
              rules,
              note: 'Ditambahkan dari overlay/sidepanel',
            });
            void syncWatchlistSubscriptions();
            sendResponse({ added: true });
          }
        })
        .catch(() => sendResponse({ added: false }));
      return true;
    }

    case 'WATCHLIST_LIST': {
      loadWatchlist()
        .then(sendResponse)
        .catch(() => sendResponse([]));
      return true;
    }

    case 'WATCHLIST_REMOVE': {
      removeFromWatchlist(payload?.symbol ?? '')
        .then((removed) => {
          void syncWatchlistSubscriptions();
          sendResponse({ removed });
        })
        .catch(() => sendResponse({ removed: false }));
      return true;
    }

    case 'OVERLAY_GET_SETTINGS': {
      getOverlaySettings().then(sendResponse);
      return true;
    }

    case 'OVERLAY_SET_SETTINGS': {
      chrome.storage.local
        .set({ [OVERLAY_SETTINGS_KEY]: payload as OverlaySettings })
        .then(() => sendResponse({ success: true }))
        .catch(() => sendResponse({ success: false }));
      return true;
    }

    case 'OPEN_DASHBOARD': {
      void openDashboardTab(payload?.symbol ?? '');
      sendResponse({ success: true });
      return false;
    }

    case 'ALERT_TEST': {
      const { symbol } = payload as { symbol: string };
      chrome.notifications.create(`ti|TEST|${symbol}`, {
        type: 'basic',
        iconUrl: 'icons/icon128.png',
        title: 'TradeIntel alert aktif ✓',
        message: `Notifikasi real-time untuk ${baseCode(symbol)} berfungsi. Anda akan diberi tahu saat level entry/breakout/SL tersentuh.`,
        priority: 2,
      });
      sendResponse({ success: true });
      return false;
    }

    case 'CHECK_MCP_HEALTH': {
      mcpBridge
        .checkHealth()
        .then((health) => sendResponse({ success: true, health }))
        .catch((error) => sendResponse({ success: false, error: error.message }));
      return true;
    }

    case 'CLEAR_CACHE': {
      IndicatorCache.clear()
        .then(() => sendResponse({ success: true }))
        .catch((error) => sendResponse({ success: false, error: error.message }));
      return true;
    }

    default:
      sendResponse({ success: false, error: `Unknown message type: ${type}` });
      return false;
  }
});

// ── Alarms ───────────────────────────────────────────────────────────────────

// Watchdog: sinkronkan ulang langganan stream bila SW pernah di-restart.
chrome.alarms.create('tradeintel_cache_cleanup', { periodInMinutes: 10 });
chrome.alarms.create('tradeintel_alert_watchdog', { periodInMinutes: 1 });

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'tradeintel_cache_cleanup') {
  }
  if (alarm.name === 'tradeintel_alert_watchdog') {
    void syncWatchlistSubscriptions();
  }
});

// Startup awal
void syncWatchlistSubscriptions();
