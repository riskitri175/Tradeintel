// ─────────────────────────────────────────────────────────────────────────────
// AI Consensus Engine (REQ-2.1 / REQ-2.3) — orkestrator multi-agent.
// Weighted: Technical 60% + Sentiment 25% + Risk 15% → AIConsensus (schema PRD).
// Deep path: server `analyze_consensus` → fallback engine lokal dari indikator.
// ─────────────────────────────────────────────────────────────────────────────

import {
  AIConsensus, AssetInfo, ConsensusAnalysis, IndicatorResponse,
  SignalAction, TechnicalIndicators, Timeframe,
} from '../../types';
import { buildTradePlan } from '../tradePlan';
import { runTechnicalAgent } from './technicalAgent';
import { runRiskAgent } from './riskAgent';
import { fetchSentiment } from './sentimentAgent';
import { mcpBridge } from '../mcp/mcpClient';

export const CONSENSUS_WEIGHTS = { technical: 0.6, sentiment: 0.25, risk: 0.15 } as const;

function actionFor(consensus: number, dir: 'LONG' | 'SHORT', rsi: number, hist: number): SignalAction {
  if (consensus >= 78) return dir === 'LONG' ? 'STRONG_BUY' : 'STRONG_SELL';
  if (consensus >= 63) {
    if (dir === 'LONG' && rsi < 35 && hist > 0) return 'BUY_DIVERGENCE';
    return dir === 'LONG' ? 'BUY' : 'SELL';
  }
  if (consensus <= 22) return dir === 'LONG' ? 'STRONG_SELL' : 'STRONG_BUY';
  if (consensus <= 37) return dir === 'LONG' ? 'SELL' : 'BUY';
  return 'NEUTRAL';
}

/** Engine lokal penuh dari satu IndicatorResponse (bekerja tanpa server). */
export async function buildAiConsensus(data: IndicatorResponse): Promise<AIConsensus & { side: 'LONG' | 'SHORT' | 'WATCH' }> {
  const ind = data.indicators;
  const ai = data.asset_info;

  const tech = runTechnicalAgent(ind, ai.current_price, ai.change_percent_24h);
  const sentiment = await fetchSentiment(data.symbol);

  // Plan sementara untuk validator R:R Risk Agent
  const provisionalAction = actionFor(
    Math.round(CONSENSUS_WEIGHTS.technical * tech.score + CONSENSUS_WEIGHTS.sentiment * ((sentiment.score + 1) / 2) * 100),
    tech.dir,
    ind.rsi_14,
    ind.macd.histogram
  );
  const plan = buildTradePlan(provisionalAction, ind.macd.trend === 'BULLISH' ? 'BULLISH' : ind.macd.trend === 'BEARISH' ? 'BEARISH' : 'NEUTRAL', ind, ai, data.timeframe);
  const risk = runRiskAgent(ind, ai.current_price, ai.change_percent_24h, plan, 2);

  const sentScore = Math.round(((sentiment.score + 1) / 2) * 100);
  const consensus = Math.round(
    CONSENSUS_WEIGHTS.technical * tech.score +
    CONSENSUS_WEIGHTS.sentiment * sentScore +
    CONSENSUS_WEIGHTS.risk * risk.score
  );
  const action = actionFor(consensus, tech.dir, ind.rsi_14, ind.macd.histogram);
  const side = action.includes('BUY') ? 'LONG' : action.includes('SELL') ? 'SHORT' : plan.side === 'WATCH' ? 'WATCH' : tech.dir;

  // Final plan mengikuti aksi konsensus final
  const finalPlan = buildTradePlan(action, side === 'SHORT' ? 'BEARISH' : side === 'LONG' ? 'BULLISH' : 'NEUTRAL', ind, ai, data.timeframe);

  const reasoning = [...tech.factors.slice(0, 3)];
  reasoning.push(
    sentiment.headline_count > 0
      ? `Sentimen berita ${sentiment.label.replace(/_/g, ' ').toLowerCase()} — skor ${sentiment.score >= 0 ? '+' : ''}${sentiment.score} (${sentiment.headline_count} headline, ${sentiment.positive_count} positif / ${sentiment.negative_count} negatif).`
      : 'Tidak ada berita signifikan — sentimen netral.'
  );
  reasoning.push(...risk.factors.slice(-2));

  return {
    action,
    confidence_score: consensus,
    breakdown: {
      technical_score: tech.score,
      sentiment_score: sentScore,
      risk_score: risk.score,
    },
    trade_parameters: {
      entry_zone: [finalPlan.entryLow, finalPlan.entryHigh],
      take_profit_1: finalPlan.tp1,
      take_profit_2: finalPlan.tp2,
      stop_loss: finalPlan.stopLoss,
      risk_reward_ratio: Number(finalPlan.riskReward.toFixed(2)),
    },
    reasoning_bullet_points: reasoning.slice(0, 5),
    side,
  };
}

const analysisCache = new Map<string, { data: ConsensusAnalysis; at: number }>();
const ANALYSIS_TTL_MS = 60 * 1000;

/**
 * Analisis konsensus lengkap satu simbol.
 * 1) Coba MCP tool `analyze_consensus` (server punya data + sentimen).
 * 2) Fallback: engine lokal memakai getIndicators().
 */
export async function analyzeSymbol(symbol: string, timeframe: Timeframe): Promise<ConsensusAnalysis | null> {
  const key = `${symbol.toUpperCase()}|${timeframe}`;
  const hit = analysisCache.get(key);
  if (hit && Date.now() - hit.at < ANALYSIS_TTL_MS) return hit.data;

  try {
    const res = await mcpBridge.callTool<ConsensusAnalysis>('analyze_consensus', {
      symbol: symbol.toUpperCase(),
      interval: timeframe,
    });
    analysisCache.set(key, { at: Date.now(), data: res });
    return res;
  } catch {
    // Server offline / tool gagal — fallback lokal
  }

  try {
    const local = await mcpBridge.getIndicators(symbol, timeframe);
    if (!local || !local.indicators) return null;
    const consensus = await buildAiConsensus(local);
    const result: ConsensusAnalysis = {
      asset_info: local.asset_info,
      timeframe: local.timeframe,
      indicators_summary: {
        rsi_14: local.indicators.rsi_14,
        macd_trend: local.indicators.macd.trend,
        ema_status: local.indicators.ema.status,
        stochastic_condition: local.indicators.stochastic.condition,
        atr_14: local.indicators.atr_14,
      },
      ai_consensus: stripSide(consensus),
      timestamp: Date.now(),
      cached: false,
    };
    analysisCache.set(key, { at: Date.now(), data: result });
    return result;
  } catch {
    return null;
  }
}

function stripSide(c: AIConsensus & { side?: string }): AIConsensus {
  const { side: _side, ...rest } = c;
  void _side;
  return rest;
}

// Re-exports agar UI cukup import dari satu modul
export type { TechnicalIndicators, AssetInfo };
