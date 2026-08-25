// ─────────────────────────────────────────────────────────────────────────────
// Alert Engine (REQ-3.3) — pure evaluator tanpa dependensi chrome/DOM agar
// bisa dijalankan di background SW maupun diuji via node.
// ─────────────────────────────────────────────────────────────────────────────

import type { WatchlistItem } from './watchlist';

export type AlertRuleType = 'ENTRY_ZONE' | 'BREAKOUT_ABOVE' | 'STOP_LOSS_BELOW';

export interface AlertTrigger {
  rule: AlertRuleType;
  /** Judul singkat notifikasi. */
  title: string;
  /** Pesan detail berisi harga & level. */
  message: string;
}

function fmt(v: number): string {
  if (!Number.isFinite(v)) return '-';
  if (Math.abs(v) >= 10000) return Math.round(v).toLocaleString('en-US');
  if (Math.abs(v) >= 100) return v.toFixed(2);
  return v.toPrecision(4).replace(/0+$/, '').replace(/\.$/, '');
}

function baseCode(symbol: string): string {
  const parts = symbol.toUpperCase().split(':');
  return parts[parts.length - 1];
}

/**
 * Evaluasi satu tick harga terhadap rules watchlist.
 * Kondisi bersifat stateless — pencegahan spam ditangani dedup cooldown
 * (claimAlertSlot di watchlist.ts).
 */
export function evaluateTick(item: WatchlistItem, price: number): AlertTrigger[] {
  const triggers: AlertTrigger[] = [];
  const rules = item.rules;
  if (!rules || !Number.isFinite(price) || price <= 0) return triggers;

  const code = baseCode(item.symbol);

  if (rules.entryZone) {
    const [low, high] = rules.entryZone;
    if (price >= low && price <= high) {
      triggers.push({
        rule: 'ENTRY_ZONE',
        title: `${code} masuk Entry Zone`,
        message: `Harga ${fmt(price)} berada di zona entry ${fmt(low)}–${fmt(high)}. Cek konsensus AI sebelum eksekusi.`,
      });
    }
  }

  if (typeof rules.breakoutAbove === 'number' && price >= rules.breakoutAbove) {
    triggers.push({
      rule: 'BREAKOUT_ABOVE',
      title: `${code} breakout ke atas`,
      message: `Harga ${fmt(price)} menembus level ${fmt(rules.breakoutAbove)}. Waspadai false breakout — cek volume.`,
    });
  }

  if (typeof rules.stopLossBelow === 'number' && price <= rules.stopLossBelow) {
    triggers.push({
      rule: 'STOP_LOSS_BELOW',
      title: `${code} menyentuh Stop Loss`,
      message: `Harga ${fmt(price)} jatuh di bawah level SL ${fmt(rules.stopLossBelow)}. Disiplin: tutup posisi sesuai aturan.`,
    });
  }

  return triggers;
}
