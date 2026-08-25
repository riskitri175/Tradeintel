// Host Domain Detector (REQ-3.1)
// Profil per domain trading: ekstraksi simbol aktif dari URL + kemampuan host.

export type HostId = 'tradingview' | 'binance' | 'indodax' | 'stockbit';

export interface HostProfile {
  id: HostId;
  name: string;
  /** Host punya form order yang bisa diisi otomatis? */
  supportsAutofill: boolean;
  /** Ambil simbol aktif (format extension) dari URL, atau null. */
  extractSymbol(): string | null;
}

function tvSymbolPageToExtension(slug: string): string | null {
  // /symbols/IDX-BBCA/ atau /symbols/OANDA-XAUUSD/ atau /symbols/BINANCE%3ABTCUSDT/
  const decoded = decodeURIComponent(slug).toUpperCase();
  if (decoded.includes(':')) return decoded;
  const dash = decoded.indexOf('-');
  if (dash <= 0) return null;
  return `${decoded.slice(0, dash)}:${decoded.slice(dash + 1)}`;
}

function indodaxPairToSymbol(segment: string): string | null {
  // Pasangan Indodax: BTCIDR, ETHUSDT, dst.
  const m = segment.toUpperCase().match(/^([A-Z0-9]{2,8}?)(IDR|USDT|BUSD)$/);
  if (!m) return null;
  // Analisis memakai pasangan global yang didukung engine data
  return `BINANCE:${m[1]}USDT`;
}

const HOST_PROFILES: Record<HostId, HostProfile> = {
  tradingview: {
    id: 'tradingview',
    name: 'TradingView',
    supportsAutofill: false, // TV tidak punya form order standar — overlay saja
    extractSymbol() {
      const m = window.location.pathname.match(/\/symbols\/([^/]+)/);
      if (!m) return null;
      return tvSymbolPageToExtension(m[1]);
    },
  },
  binance: {
    id: 'binance',
    name: 'Binance',
    supportsAutofill: true,
    extractSymbol() {
      // /en/trade/BTC_USDT atau /trade/BTC_USDT?type=spot
      const m = window.location.pathname.match(/\/trade\/([A-Z0-9]+)_([A-Z0-9]+)/i);
      if (m) {
        const base = m[1].toUpperCase();
        const quote = m[2].toUpperCase();
        if (quote === 'USDT' || quote === 'USD') return `BINANCE:${base}USDT`;
        if (quote === 'BTC' || quote === 'ETH') return `BINANCE:${base}USDT`; // analisis via USDT pair
      }
      // Halaman aset: /en/price/btc
      const p = window.location.pathname.match(/\/price\/([a-z0-9]+)$/i);
      if (p) {
        const base = p[1].toUpperCase();
        if (base.length >= 2 && base.length <= 6) return `BINANCE:${base}USDT`;
      }
      return null;
    },
  },
  indodax: {
    id: 'indodax',
    name: 'Indodax',
    supportsAutofill: true,
    extractSymbol() {
      // /markets/BTCIDR atau /id/market/BTCIDR
      const m =
        window.location.pathname.match(/\/markets\/([A-Za-z0-9]+)/) ||
        window.location.pathname.match(/\/market\/([A-Za-z0-9]+)/);
      if (!m) return null;
      return indodaxPairToSymbol(m[1]);
    },
  },
  stockbit: {
    id: 'stockbit',
    name: 'Stockbit',
    supportsAutofill: true,
    extractSymbol() {
      // Hash routing: /#/book/BBCA, /#/saham/BBCA — dan path baru /saham/bbca
      const hash = window.location.hash || '';
      let m = hash.toUpperCase().match(/#\/(?:BOOK|SAHAM|STOCKS?)\/([A-Z0-9.]{2,10})/);
      if (m) return `IDX:${m[1]}`;
      m = window.location.pathname.toUpperCase().match(/\/(?:SAHAM|STOCKS?)\/([A-Z0-9.]{2,10})$/);
      if (m) return `IDX:${m[1]}`;
      return null;
    },
  },
};

export function detectHost(): HostProfile | null {
  const hostname = window.location.hostname.replace(/^www\./, '');
  if (hostname.endsWith('tradingview.com')) return HOST_PROFILES.tradingview;
  if (hostname.endsWith('binance.com')) return HOST_PROFILES.binance;
  if (hostname.endsWith('indodax.com')) return HOST_PROFILES.indodax;
  if (hostname.endsWith('stockbit.com')) return HOST_PROFILES.stockbit;
  return null;
}
