// Direct Client-Side TradingView WebSocket Streamer
// Connects directly to TradingView's official real-time WebSocket protocol (wss://data.tradingview.com)
// Emits real-time live ticks per millisecond without polling or rate-limits.

export interface LiveMarketTick {
  price: number;
  change?: number;
  changePercent?: number;
  open?: number;
  high?: number;
  low?: number;
  volume?: number;
  timestamp: number;
}

export type TickCallback = (tick: LiveMarketTick) => void;

/** Mapping simbol extension -> format TradingView (dipakai lintas modul). */
export function mapSymbolToTv(symbol: string): string {
  const clean = symbol.toUpperCase().trim();
  if (clean.includes(':')) return clean;
  if (['XAUUSD', 'GOLD', 'XAU', 'XAU/USD'].includes(clean)) return 'OANDA:XAUUSD';
  if (['XAGUSD', 'SILVER', 'XAG', 'XAG/USD'].includes(clean)) return 'TVC:SILVER';
  if (clean.includes('USOIL') || clean.includes('WTI')) return 'NYMEX:CL1!';
  if (clean.endsWith('USDT')) return `BINANCE:${clean}`;
  if (clean.endsWith('.JK')) return `IDX:${clean.replace('.JK', '')}`;
  if (['BBCA', 'BBRI', 'BMRI', 'TLKM', 'ASII', 'GOTO', 'AMMN', 'BREN'].includes(clean)) return `IDX:${clean}`;
  if (['NVDA', 'AAPL', 'MSFT', 'TSLA', 'AMZN', 'GOOGL', 'META'].includes(clean)) return `NASDAQ:${clean}`;
  return clean;
}

export class TradingViewWebSocketClient {
  private ws: WebSocket | null = null;
  private sessionId: string;
  private activeSymbol: string | null = null;
  private listeners: Set<TickCallback> = new Set();
  private reconnectTimer: any = null;
  private isDestroyed = false;

  constructor() {
    this.sessionId = 'qs_' + Math.random().toString(36).substring(2, 12);
  }

  private mapSymbol(symbol: string): string {
    return mapSymbolToTv(symbol);
  }

  public subscribe(symbol: string, callback: TickCallback): () => void {
    this.listeners.add(callback);
    const tvSymbol = this.mapSymbol(symbol);

    // Reconnect when the symbol changed OR the socket is dead/closing.
    // Previously a dead socket with an unchanged symbol was never reconnected,
    // leaving the stream permanently frozen until a symbol/timeframe switch.
    const socketDead =
      !this.ws ||
      this.ws.readyState === WebSocket.CLOSED ||
      this.ws.readyState === WebSocket.CLOSING;

    if (this.activeSymbol !== tvSymbol || socketDead) {
      this.activeSymbol = tvSymbol;
      this.reconnect();
    }

    return () => {
      this.listeners.delete(callback);
      if (this.listeners.size === 0) {
        this.disconnect();
      }
    };
  }

  private formatMessage(msg: string): string {
    return '~m~' + msg.length + '~m~' + msg;
  }

  private parsePackets(text: string): { msgs: any[]; heartbeats: string[] } {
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
      if (content.startsWith('~h~')) {
        heartbeats.push(content);
      } else {
        try {
          msgs.push(JSON.parse(content));
        } catch {
          // ignore
        }
      }
      rem = rem.substring(prefixLen + len);
    }
    return { msgs, heartbeats };
  }

  private connect() {
    if (this.isDestroyed || !this.activeSymbol) return;
    // Never stack parallel sockets when subscribe/reconnect cycles overlap
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) return;

    try {
      this.ws = new WebSocket('wss://data.tradingview.com/socket.io/websocket');

      this.ws.onopen = () => {
        this.sessionId = 'qs_' + Math.random().toString(36).substring(2, 12);
        this.send({ m: 'set_auth_token', p: ['unauthorized_user_token'] });
        this.send({ m: 'quote_create_session', p: [this.sessionId] });
        this.send({
          m: 'quote_set_fields',
          p: [this.sessionId, 'lp', 'ch', 'chp', 'open_price', 'high_price', 'low_price', 'volume'],
        });
        if (this.activeSymbol) {
          this.send({ m: 'quote_add_symbols', p: [this.sessionId, this.activeSymbol] });
        }
      };

      this.ws.onmessage = (event) => {
        const text = typeof event.data === 'string' ? event.data : '';
        const { msgs, heartbeats } = this.parsePackets(text);

        // Echo heartbeats
        for (const hb of heartbeats) {
          if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(this.formatMessage(hb));
          }
        }

        // Process data updates
        for (const m of msgs) {
          if (m.m === 'qsd' && m.p && m.p[1] && m.p[1].v) {
            const v = m.p[1].v;
            if (typeof v.lp === 'number' && v.lp > 0) {
              const tick: LiveMarketTick = {
                price: v.lp,
                change: typeof v.ch === 'number' ? v.ch : undefined,
                changePercent: typeof v.chp === 'number' ? v.chp : undefined,
                open: typeof v.open_price === 'number' ? v.open_price : undefined,
                high: typeof v.high_price === 'number' ? v.high_price : undefined,
                low: typeof v.low_price === 'number' ? v.low_price : undefined,
                volume: typeof v.volume === 'number' ? v.volume : undefined,
                timestamp: Date.now(),
              };

              this.listeners.forEach((cb) => {
                try {
                  cb(tick);
                } catch {
                  // callback error
                }
              });
            }
          }
        }
      };

      this.ws.onerror = () => {
        this.scheduleReconnect();
      };

      this.ws.onclose = () => {
        this.scheduleReconnect();
      };
    } catch {
      this.scheduleReconnect();
    }
  }

  private send(obj: any) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      const json = JSON.stringify(obj);
      this.ws.send(this.formatMessage(json));
    }
  }

  private scheduleReconnect() {
    if (this.isDestroyed || this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, 2000);
  }

  private reconnect() {
    this.disconnect();
    this.connect();
  }

  public disconnect() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.onopen = null;
      this.ws.onmessage = null;
      this.ws.onerror = null;
      this.ws.onclose = null;
      this.ws.close();
      this.ws = null;
    }
  }

  public destroy() {
    this.isDestroyed = true;
    this.listeners.clear();
    this.disconnect();
  }
}

export const tradingViewWs = new TradingViewWebSocketClient();
