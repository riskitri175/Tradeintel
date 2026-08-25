// TradingView Multi-Symbol Quote Stream (REQ-3.3)
// Satu sesi quote WebSocket untuk BANYAK simbol sekaligus. Aman dijalankan di
// background service worker (tanpa API DOM). Heartbeat TV menjaga SW tetap
// aktif (Chrome 116+ me-reset idle timer saat WS berkirim pesan).

import { mapSymbolToTv } from './tradingViewWsClient';

export interface QuoteTick {
  tvSymbol: string; // format TV, mis. IDX:BBCA
  price: number;
  change?: number;
  changePercent?: number;
  high?: number;
  low?: number;
  volume?: number;
  timestamp: number;
}

type QuoteCallback = (tick: QuoteTick) => void;

class TvQuoteStream {
  private ws: WebSocket | null = null;
  private sessionId = 'qs_' + Math.random().toString(36).substring(2, 12);
  private wanted = new Set<string>();
  private listeners = new Set<QuoteCallback>();
  private reconnectTimer: any = null;
  private retryCount = 0;

  onTick(cb: QuoteCallback): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  hasSubscriptions(): boolean {
    return this.wanted.size > 0;
  }

  subscribedSymbols(): string[] {
    return Array.from(this.wanted);
  }

  /** Tambah simbol extension apa pun (otomatis dipetakan ke format TV). */
  addSymbol(extensionSymbol: string): void {
    const sym = mapSymbolToTv(extensionSymbol);
    if (!sym || this.wanted.has(sym)) return;
    this.wanted.add(sym);

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.send({ m: 'quote_add_symbols', p: [this.sessionId, sym] });
    } else {
      this.connect();
    }
  }

  removeSymbol(extensionSymbol: string): void {
    const sym = mapSymbolToTv(extensionSymbol);
    if (!this.wanted.has(sym)) return;
    this.wanted.delete(sym);

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.send({ m: 'quote_remove_symbols', p: [this.sessionId, sym] });
    }
    if (this.wanted.size === 0) this.disconnect();
  }

  /** Sinkronisasi penuh daftar langganan (watchdog & startup). */
  syncSymbols(extensionSymbols: string[]): void {
    const next = new Set(extensionSymbols.map((s) => mapSymbolToTv(s)));
    for (const s of Array.from(this.wanted)) {
      if (!next.has(s)) this.removeSymbol(s);
    }
    for (const s of next) this.addSymbol(s);
  }

  disconnect(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.retryCount = 0;
    if (this.ws) {
      this.ws.onopen = null;
      this.ws.onmessage = null;
      this.ws.onerror = null;
      this.ws.onclose = null;
      try {
        this.ws.close();
      } catch {}
      this.ws = null;
    }
  }

  private format(msg: string): string {
    return '~m~' + msg.length + '~m~' + msg;
  }

  private parse(text: string): { msgs: any[]; heartbeats: string[] } {
    const msgs: any[] = [];
    const heartbeats: string[] = [];
    let rem = text;
    while (rem.length > 0) {
      const match = rem.match(/^~m~(\d+)~m~/);
      if (!match) {
        if (rem.startsWith('~h~')) heartbeats.push(rem);
        break;
      }
      const len = parseInt(match[1], 10);
      const prefixLen = match[0].length;
      const content = rem.substring(prefixLen, prefixLen + len);
      if (content.startsWith('~h~')) heartbeats.push(content);
      else {
        try {
          msgs.push(JSON.parse(content));
        } catch {}
      }
      rem = rem.substring(prefixLen + len);
    }
    return { msgs, heartbeats };
  }

  private send(obj: any): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(this.format(JSON.stringify(obj)));
    }
  }

  private connect(): void {
    if (!this.wanted.size) return;
    if (
      this.ws &&
      (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    try {
      this.ws = new WebSocket('wss://data.tradingview.com/socket.io/websocket');

      this.ws.onopen = () => {
        this.retryCount = 0;
        this.sessionId = 'qs_' + Math.random().toString(36).substring(2, 12);
        this.send({ m: 'set_auth_token', p: ['unauthorized_user_token'] });
        this.send({ m: 'quote_create_session', p: [this.sessionId] });
        this.send({
          m: 'quote_set_fields',
          p: [this.sessionId, 'lp', 'ch', 'chp', 'open_price', 'high_price', 'low_price', 'volume'],
        });
        for (const sym of this.wanted) {
          this.send({ m: 'quote_add_symbols', p: [this.sessionId, sym] });
        }
      };

      this.ws.onmessage = (event: MessageEvent) => {
        const text = typeof event.data === 'string' ? event.data : '';
        const { msgs, heartbeats } = this.parse(text);

        // Echo heartbeat wajib agar koneksi tidak ditutup server
        for (const hb of heartbeats) {
          if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(this.format(hb));
          }
        }

        for (const m of msgs) {
          if (m.m === 'qsd' && m.p && m.p[1] && m.p[1].v) {
            const name = String(m.p[1].n || '').toUpperCase();
            if (!this.wanted.has(name)) continue;
            const v = m.p[1].v;
            if (typeof v.lp !== 'number' || !(v.lp > 0)) continue;

            const tick: QuoteTick = {
              tvSymbol: name,
              price: v.lp,
              change: typeof v.ch === 'number' ? v.ch : undefined,
              changePercent: typeof v.chp === 'number' ? v.chp : undefined,
              high: typeof v.high_price === 'number' ? v.high_price : undefined,
              low: typeof v.low_price === 'number' ? v.low_price : undefined,
              volume: typeof v.volume === 'number' ? v.volume : undefined,
              timestamp: Date.now(),
            };
            for (const cb of this.listeners) {
              try {
                cb(tick);
              } catch {}
            }
          }
        }
      };

      this.ws.onerror = () => this.scheduleReconnect();
      this.ws.onclose = () => this.scheduleReconnect();
    } catch {
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer || !this.wanted.size) return;
    this.retryCount += 1;
    const delay = Math.min(2000 * Math.pow(2, Math.max(0, this.retryCount - 1)), 15000);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.wanted.size) this.connect();
    }, delay);
  }
}

export const tvQuoteStream = new TvQuoteStream();
