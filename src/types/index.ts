export type Timeframe = '1m' | '5m' | '15m' | '1h' | '4h' | '1D';

export type AssetMarket = 'IDX' | 'US' | 'CRYPTO' | 'COMMODITY';

export type SignalAction = 'STRONG_BUY' | 'BUY' | 'NEUTRAL' | 'SELL' | 'STRONG_SELL' | 'BUY_DIVERGENCE';

export interface AssetInfo {
  symbol: string;
  name: string;
  market: AssetMarket;
  currency: string;
  current_price: number;
  change_24h: number;
  change_percent_24h: number;
  high_24h: number;
  low_24h: number;
  volume_24h: number;
  last_updated: string;
}

export interface TechnicalIndicators {
  rsi_14: number;
  macd: {
    macd_line: number;
    signal_line: number;
    histogram: number;
    trend: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  };
  ema: {
    ema_20: number;
    ema_50: number;
    ema_200: number;
    status: 'GOLDEN_CROSS' | 'DEATH_CROSS' | 'BULLISH_ALIGNMENT' | 'BEARISH_ALIGNMENT' | 'NEUTRAL';
  };
  bollinger_bands: {
    upper: number;
    middle: number;
    lower: number;
    bandwidth: number;
    percent_b: number;
  };
  stochastic: {
    k: number;
    d: number;
    condition: 'OVERSOLD' | 'OVERBOUGHT' | 'NEUTRAL';
  };
  atr_14: number;
  support_resistance: {
    support_1: number;
    support_2: number;
    resistance_1: number;
    resistance_2: number;
  };
}

export interface CandleData {
  time: string | number; // YYYY-MM-DD or unix timestamp in seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface IndicatorResponse {
  symbol: string;
  timeframe: Timeframe;
  asset_info: AssetInfo;
  indicators: TechnicalIndicators;
  candles?: CandleData[];
  summary: {
    recommendation: SignalAction;
    technical_bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
    key_signal: string;
  };
  source: 'mcp' | 'cache' | 'fallback';
  price_source?: 'tradingview' | 'spot-calibrated' | 'yahoo';
  timestamp: number;
}

export interface AIConsensus {
  action: SignalAction;
  confidence_score: number;
  breakdown: {
    technical_score: number; // 60%
    sentiment_score: number; // 25%
    risk_score: number;      // 15%
  };
  trade_parameters: {
    entry_zone: [number, number];
    take_profit_1: number;
    take_profit_2: number;
    stop_loss: number;
    risk_reward_ratio: number;
  };
  reasoning_bullet_points: string[];
}

export interface AnalysisResult {
  asset_info: AssetInfo;
  timeframe: Timeframe;
  indicators: TechnicalIndicators;
  ai_consensus: AIConsensus;
  timestamp: number;
  cached: boolean;
}

// JSON-RPC 2.0 Types
export interface JsonRpcRequest<T = any> {
  jsonrpc: '2.0';
  id: string | number;
  method: string;
  params: T;
}

export interface JsonRpcResponse<T = any> {
  jsonrpc: '2.0';
  id: string | number;
  result?: T;
  error?: {
    code: number;
    message: string;
    data?: any;
  };
}

export interface McpCallToolParams {
  name: string;
  arguments: Record<string, any>;
}

// App Settings & Configuration
export interface AppSettings {
  mcpServerUrl: string;
  autoRefreshInterval: number; // in seconds
  cacheTtl: number; // in seconds (default 60)
  useMockFallback: boolean;
  theme: 'dark' | 'light';
  riskTolerance: 'conservative' | 'moderate' | 'aggressive';
}

// ── Phase 2: Screener & Consensus ────────────────────────────────────────────

export type ScanMarket = 'IDX' | 'US' | 'CRYPTO' | 'GOLD';
export type ScanPreset =
  | 'ALL'
  | 'BULLISH_REVERSAL'
  | 'VOLUME_BREAKOUT'
  | 'VALUE_MOMENTUM';

export interface SentimentHeadline {
  title: string;
  source: string;
  link?: string;
  published: string;
  score: number;
}

export interface SentimentResult {
  symbol: string;
  score: number; // -1.0 .. +1.0
  label: 'VERY_POSITIVE' | 'POSITIVE' | 'NEUTRAL' | 'NEGATIVE' | 'VERY_NEGATIVE';
  headline_count: number;
  positive_count: number;
  negative_count: number;
  headlines: SentimentHeadline[];
  note?: string;
  fetched_at: number;
  cached?: boolean;
}

/** Baris hasil scan_market (konsensus ringkas per emiten). */
export interface ScanRow {
  symbol: string;
  code: string;
  name: string;
  currency: string;
  price: number;
  change_pct: number;
  rsi_14: number;
  macd_histogram: number;
  relative_volume: number | null;
  per: number | null;
  dividend_yield: number | null;
  action: SignalAction;
  side: 'LONG' | 'SHORT' | 'WATCH';
  confidence_score: number;
  breakdown: {
    technical_score: number;
    sentiment_score: number;
    risk_score: number;
  };
  trade_parameters: AIConsensus['trade_parameters'];
  reasoning_bullet_points: string[];
}

export interface ScanResponse {
  market: ScanMarket;
  preset: ScanPreset;
  timeframe: Timeframe;
  universe_size: number;
  scanned: number;
  returned: number;
  results: ScanRow[];
  cached: boolean;
  elapsed_ms: number;
  timestamp: number;
}

/** Hasil analyze_consensus (deep) sesuai schema PRD v1.0. */
export interface ConsensusAnalysis {
  asset_info: AssetInfo;
  timeframe: Timeframe;
  indicators_summary: {
    rsi_14: number;
    macd_trend: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
    ema_status: string;
    stochastic_condition: string;
    atr_14: number;
  };
  ai_consensus: AIConsensus;
  timestamp: number;
  cached: boolean;
}

// ── Phase 4: Vault, Backtest, NLP ──────────────────────────────────────────

export type VaultServiceId = 'tradingview' | 'llm' | 'custom';

export interface VaultEntry {
  id: string;
  service: VaultServiceId;
  label: string;
  apiKey: string;
  createdAtMs: number;
}

export interface BacktestConfig {
  symbol: string;
  timeframe: Timeframe;
  rangeMonths: 1 | 3 | 6;
  side?: 'LONG' | 'SHORT' | 'ALL';
}

export interface BacktestTrade {
  id: string;
  side: 'LONG' | 'SHORT';
  action: SignalAction;
  entry: number;
  entryBarTime: number;
  exit?: number;
  exitBarTime?: number;
  outcome: 'WIN' | 'LOSS' | 'BREAKEVEN' | 'EXPIRED';
  pnlPercent: number;
  tp1: number;
  tp2: number;
  sl: number;
}

export interface BacktestResult {
  config: BacktestConfig;
  totalTrades: number;
  winRate: number;         // 0–100
  maxDrawdown: number;     // 0–100 (%)
  profitFactor: number;    // gross profit / gross loss
  avgWinPercent: number;
  avgLossPercent: number;
  expectancy: number;      // avg reward/risk
  trades: BacktestTrade[];
  equityCurve: number[];   // normalized 100 start
  generatedAtMs: number;
}

export interface NlpFilter {
  market?: ScanMarket;
  indicators: { field: string; op: '<' | '>' | '<=' | '>=' | '==' | 'between'; value: number; value2?: number }[];
  sectors?: string[];
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
  limit?: number;
}
