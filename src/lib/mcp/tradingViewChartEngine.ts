// TradingView Official Historical Candlestick Bar Engine
// Fetches 100% identical candlestick OHLCV data directly from TradingView chart servers.

import { CandleData, Timeframe } from '../../types';

export function mapTimeframeToTvResolution(timeframe: Timeframe): string {
  switch (timeframe) {
    case '1m':
      return '1';
    case '5m':
      return '5';
    case '15m':
      return '15';
    case '1h':
      return '60';
    case '4h':
      return '240';
    case '1D':
      return 'D';
    default:
      return 'D';
  }
}

export function mapSymbolToTvChartSymbol(symbol: string): string {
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

/**
 * Fetch true TradingView historical candlestick bars via TradingView WebSocket protocol
 */
export async function fetchTradingViewCandles(
  symbol: string,
  timeframe: Timeframe = '1D',
  barsCount = 4000
): Promise<CandleData[] | null> {
  const tvSymbol = mapSymbolToTvChartSymbol(symbol);
  const resolution = mapTimeframeToTvResolution(timeframe);

  return new Promise((resolve) => {
    let isResolved = false;
    let ws: WebSocket | null = null;

    const timer = setTimeout(() => {
      if (!isResolved) {
        isResolved = true;
        if (ws) {
          try {
            ws.close();
          } catch {}
        }
        resolve(null);
      }
    }, 4500);

    try {
      ws = new WebSocket('wss://data.tradingview.com/socket.io/websocket');
      const chartSession = 'cs_' + Math.random().toString(36).substring(2, 12);
      const symbolObj = JSON.stringify({ symbol: tvSymbol, adjustment: 'splits' });

      const format = (msg: string) => '~m~' + msg.length + '~m~' + msg;

      ws.onopen = () => {
        ws?.send(format(JSON.stringify({ m: 'set_auth_token', p: ['unauthorized_user_token'] })));
        ws?.send(format(JSON.stringify({ m: 'chart_create_session', p: [chartSession, ''] })));
        ws?.send(format(JSON.stringify({ m: 'resolve_symbol', p: [chartSession, 'sds_sym_1', '=' + symbolObj] })));
        ws?.send(
          format(
            JSON.stringify({
              m: 'create_series',
              p: [chartSession, 'sds_1', 's1', 'sds_sym_1', resolution, barsCount, ''],
            })
          )
        );
      };

      ws.onmessage = (event) => {
        const text = typeof event.data === 'string' ? event.data : '';

        // Echo heartbeats
        if (text.includes('~h~')) {
          let rem = text;
          while (rem.length > 0) {
            const match = rem.match(/^~m~(\d+)~m~/);
            if (!match) {
              if (rem.startsWith('~h~') && ws?.readyState === WebSocket.OPEN) {
                ws.send(format(rem));
              }
              break;
            }
            const len = parseInt(match[1], 10);
            const prefixLen = match[0].length;
            const content = rem.substring(prefixLen, prefixLen + len);
            if (content.startsWith('~h~') && ws?.readyState === WebSocket.OPEN) {
              ws.send(format(content));
            }
            rem = rem.substring(prefixLen + len);
          }
        }

        if (text.includes('timescale_update') && !isResolved) {
          let rem = text;
          while (rem.length > 0) {
            const match = rem.match(/^~m~(\d+)~m~/);
            if (!match) break;
            const len = parseInt(match[1], 10);
            const prefixLen = match[0].length;
            const content = rem.substring(prefixLen, prefixLen + len);

            if (!content.startsWith('~h~')) {
              try {
                const j = JSON.parse(content);
                if (j.m === 'timescale_update' && j.p && j.p[1] && j.p[1].sds_1) {
                  const rawBars = j.p[1].sds_1.s;
                  if (Array.isArray(rawBars) && rawBars.length > 0) {
                    const candleList: CandleData[] = rawBars.map((b: any) => ({
                      time: b.v[0],
                      open: Number(b.v[1]),
                      high: Number(b.v[2]),
                      low: Number(b.v[3]),
                      close: Number(b.v[4]),
                      volume: Number(b.v[5] || 0),
                    }));

                    isResolved = true;
                    clearTimeout(timer);
                    ws?.close();
                    resolve(candleList);
                    return;
                  }
                }
              } catch {}
            }
            rem = rem.substring(prefixLen + len);
          }
        }
      };

      ws.onerror = () => {
        if (!isResolved) {
          isResolved = true;
          clearTimeout(timer);
          resolve(null);
        }
      };
    } catch {
      if (!isResolved) {
        isResolved = true;
        clearTimeout(timer);
        resolve(null);
      }
    }
  });
}
