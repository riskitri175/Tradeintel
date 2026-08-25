import { CandleData, IndicatorResponse, JsonRpcRequest, JsonRpcResponse, ScanPreset, ScanResponse, SentimentResult, Timeframe } from '../../types';
import { IndicatorCache } from './cache';
import { generateIndicatorData } from './mockData';
import { fetchLiveMarketData } from './realtimeEngine';

// Throttle per-symbol fallback warnings so unsupported tickers (e.g. 404 on
// every poll) do not spam the console.
const lastFallbackWarnAt = new Map<string, number>();
const FALLBACK_WARN_INTERVAL_MS = 60000;

export class McpProtocolBridge {
  private serverUrl: string;

  constructor(serverUrl: string = 'http://localhost:8000') {
    this.serverUrl = serverUrl;
  }

  setServerUrl(url: string) {
    this.serverUrl = url;
  }

  getServerUrl(): string {
    return this.serverUrl;
  }

  /**
   * Health check to probe if TradingView MCP server is alive
   */
  async checkHealth(): Promise<{ isOnline: boolean; latencyMs: number; details?: any }> {
    const startTime = Date.now();
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 2000);

      const res = await fetch(`${this.serverUrl}/health`, {
        method: 'GET',
        signal: controller.signal,
      });

      clearTimeout(timeoutId);
      const latencyMs = Date.now() - startTime;

      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        return { isOnline: true, latencyMs, details: data };
      }
    } catch {
      // Server is offline
    }
    return { isOnline: false, latencyMs: 0 };
  }

  /**
   * Execute Real-Time Indicator Query (via MCP Server or Direct Live Market Engine)
   */
  async getIndicators(symbol: string, timeframe: Timeframe = '1D', skipCache = false): Promise<IndicatorResponse> {
    // 1. Check Caching Layer (if not skipping for real-time live mode)
    if (!skipCache) {
      const cached = await IndicatorCache.get(symbol, timeframe);
      if (cached) {
        return cached;
      }
    }

    // 2. Prepare JSON-RPC 2.0 Payload for local MCP server
    const payload: JsonRpcRequest = {
      jsonrpc: '2.0',
      id: `req-${Date.now()}`,
      method: 'call_tool',
      params: {
        name: 'get_indicators',
        arguments: {
          symbol: symbol.toUpperCase(),
          interval: timeframe,
          indicators: [
            'RSI',
            'MACD',
            'EMA_20',
            'EMA_50',
            'EMA_200',
            'BOLLINGER_BANDS',
            'STOCHASTIC',
            'ATR'
          ]
        }
      }
    };

    // 3. Attempt network call to local MCP server
    try {
      const controller = new AbortController();
      // The server fetches native TradingView bars (up to ~3.5s) before
      // answering; a too-tight timeout aborted it every time and forced the
      // client to repeat the same slow work in-browser, stretching the first
      // paint into a long frozen skeleton.
      const timeoutId = setTimeout(() => controller.abort(), 6000);

      const response = await fetch(`${this.serverUrl}/rpc`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (response.ok) {
        const jsonRpcRes: JsonRpcResponse<IndicatorResponse> = await response.json();
        if (jsonRpcRes.result) {
          const resultData: IndicatorResponse = {
            ...jsonRpcRes.result,
            source: 'mcp',
            timestamp: Date.now(),
          };
          await IndicatorCache.set(symbol, timeframe, resultData, 10); // 10s fresh cache for live mode
          return resultData;
        }
      }
    } catch {
      // MCP local server offline, seamlessly use browser direct live market engine
    }

    // 4. Fetch Real-time Live Market Data directly from live exchange / market API
    try {
      const liveData = await fetchLiveMarketData(symbol, timeframe);
      await IndicatorCache.set(symbol, timeframe, liveData, 10);
      return liveData;
    } catch (err: any) {
      const now = Date.now();
      const lastWarned = lastFallbackWarnAt.get(symbol) ?? 0;
      if (now - lastWarned > FALLBACK_WARN_INTERVAL_MS) {
        console.warn(
          `[TradeIntel Real-time Engine] Live API fallback for ${symbol}: ${err.message}. Using simulation data.`
        );
        lastFallbackWarnAt.set(symbol, now);
      }
    }

    // 5. Fallback simulation engine
    const fallbackData = generateIndicatorData(symbol, timeframe);
    await IndicatorCache.set(symbol, timeframe, fallbackData, 10);
    return fallbackData;
  }
  /**
   * Generic MCP tool invocation (JSON-RPC 2.0 `call_tool`).
   * Throws when the local server is unreachable or returns an RPC error.
   */
  async callTool<T = unknown>(name: string, args: Record<string, unknown> = {}, timeoutMs = 12000): Promise<T> {
    const payload: JsonRpcRequest = {
      jsonrpc: '2.0',
      id: `tool-${Date.now()}`,
      method: 'call_tool',
      params: { name, arguments: args },
    };
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(`${this.serverUrl}/rpc`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      if (!response.ok) {
        const errJson = await response.json().catch(() => null);
        throw new Error(errJson?.error?.message || `${name} gagal (HTTP ${response.status})`);
      }
      const jsonRpcRes: JsonRpcResponse<T> = await response.json();
      if (jsonRpcRes.error) throw new Error(jsonRpcRes.error.message);
      if (jsonRpcRes.result === undefined) throw new Error(`${name} mengembalikan hasil kosong`);
      return jsonRpcRes.result;
    } finally {
      clearTimeout(timeoutId);
    }
  }

  /** REQ-2.2 — Multi-Asset Auto-Screener via server-side scan_market. */
  async scanMarket(market: ScanResponse['market'], preset: ScanPreset = 'ALL', limit = 24): Promise<ScanResponse> {
    return this.callTool<ScanResponse>('scan_market', { market, preset, limit }, 20000);
  }

  /** Sentiment Agent data (RSS + lexicon di server lokal). */
  async getSentiment(symbol: string): Promise<SentimentResult> {
    return this.callTool<SentimentResult>('get_sentiment', { symbol });
  }

  /** Ambil data candle historis via TradingView WS untuk backtest. */
  async getHistoricalCandles(
    symbol: string,
    timeframe: Timeframe,
    rangeMonths: 1 | 3 | 6,
  ): Promise<{ symbol: string; timeframe: string; range_months: number; bars_count: number; candles: CandleData[]; timestamp: number }> {
    return this.callTool('get_historical_candles', { symbol, timeframe, rangeMonths }, 30000);
  }
}

// Singleton client instance
export const mcpBridge = new McpProtocolBridge();
