// Profil Trading + kalkulator ukuran posisi (Forex/Gold/Crypto CFD).
// Akun Cent/Micro otomatis menyesuaikan contract size sehingga lot yang
// direkomendasikan realistis terhadap modal tipis.
// Catatan pengembangan: saham IDX (lot bursa 100 lembar, non-leverage) akan
// ditambahkan sebagai PositionSizer terpisah di masa depan.

export type AccountType = 'STANDARD' | 'CENT' | 'MICRO';
export type ProfileCurrency = 'USD' | 'IDR';
export type MarketClass = 'FX_MAJOR' | 'FX_JPY' | 'GOLD' | 'CRYPTO';

export interface TradingProfile {
  capital: number;
  currency: ProfileCurrency;
  idrRate: number;            // kurs manual USD->IDR untuk tampilan
  riskPct: number;            // risiko per posisi (% modal)
  leverage: number;
  accountType: AccountType;
  dailyLossLimitPct: number;  // batas rugi harian (% modal)
  minRR: number;              // R:R minimum layak entry
  maxConcurrent: number;      // max posisi terbuka bersamaan
  marginCapPct: number;       // % modal maksimal dipakai margin
  spreadPoints: number;       // asumsi biaya spread (point)
  commissionPerLotUsd: number;// komisi bolak-balik per lot (USD)
  fixedLotOverride: number | null;
  defaultHoldCandles: number; // time-stop sinyal (candle)
}

export const DEFAULT_PROFILE: TradingProfile = {
  capital: 100,
  currency: 'USD',
  idrRate: 16000,
  riskPct: 1,
  leverage: 10,
  accountType: 'CENT',
  dailyLossLimitPct: 3,
  minRR: 1.5,
  maxConcurrent: 1,
  marginCapPct: 50,
  spreadPoints: 0,
  commissionPerLotUsd: 0,
  fixedLotOverride: null,
  defaultHoldCandles: 5,
};

const PROFILE_KEY = 'tradeintel_trading_profile';

export async function loadTradingProfile(): Promise<TradingProfile> {
  let saved: any = null;
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const res = await chrome.storage.local.get(PROFILE_KEY);
      saved = res[PROFILE_KEY];
    } else {
      const raw = window.localStorage.getItem(PROFILE_KEY);
      if (raw) saved = JSON.parse(raw);
    }
  } catch {}
  return { ...DEFAULT_PROFILE, ...(saved && typeof saved === 'object' ? saved : {}) };
}

export async function saveTradingProfile(p: TradingProfile): Promise<void> {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await chrome.storage.local.set({ [PROFILE_KEY]: p });
    } else {
      window.localStorage.setItem(PROFILE_KEY, JSON.stringify(p));
    }
  } catch {}
}

// ── Spesifikasi kontrak per kelas pasar (quote USD) ──
interface MarketSpec { pointSize: number; contractPerLot: number; label: string }

const MARKET_SPECS: Record<MarketClass, MarketSpec> = {
  FX_MAJOR: { pointSize: 0.0001, contractPerLot: 100000, label: 'Forex (quote USD)' },
  FX_JPY:   { pointSize: 0.01,   contractPerLot: 100000, label: 'Forex JPY' },
  GOLD:     { pointSize: 0.01,   contractPerLot: 100,    label: 'Gold (XAU/USD)' },
  CRYPTO:   { pointSize: 1,      contractPerLot: 1,      label: 'Crypto (USDT)' },
};

function accountMultiplier(t: AccountType): number {
  return t === 'CENT' ? 0.01 : t === 'MICRO' ? 0.1 : 1;
}

export interface SizingInput {
  profile: TradingProfile;
  marketClass: MarketClass;
  entry: number;
  stopLoss: number;
  tp1: number;
}

export interface SizingResult {
  ok: boolean;
  notes: string[];
  warnings: string[];
  lots: number;
  lossAtSl: number;        // dalam mata uang profil
  marginUsed: number;
  marginUsagePct: number;  // dari modal
  slPoints: number;        // jarak SL efektif dalam point
  rrNeto: number;
  notional: number;
  dailyStopAmount: number;
}

/** Klasifikasi pasar dari simbol apa pun (best-effort). */
export function classifyMarket(symbolCode: string): MarketClass {
  const s = symbolCode.toUpperCase();
  if (s.includes('XAU') || s.includes('GOLD')) return 'GOLD';
  if (s.includes('XAG') || s.includes('SILVER')) return 'GOLD'; // perlakuan oz serupa
  if (s.endsWith('JPY')) return 'FX_JPY';
  if (/USDT$|BTC|ETH|SOL|BNB/.test(s)) return 'CRYPTO';
  return 'FX_MAJOR';
}

export function sizePosition(input: SizingInput): SizingResult {
  const { profile, entry, stopLoss, tp1 } = input;
  const spec = MARKET_SPECS[input.marketClass];
  const notes: string[] = [];
  const warnings: string[] = [];

  const capitalMain = Math.max(profile.currency === 'IDR' ? profile.capital / (profile.idrRate || 16000) : profile.capital, 1);
  const riskAmount = capitalMain * (profile.riskPct / 100);
  const dailyStopAmount = capitalMain * (profile.dailyLossLimitPct / 100);

  const contract = spec.contractPerLot * accountMultiplier(profile.accountType);
  if (profile.accountType !== 'STANDARD') {
    notes.push(`Akun ${profile.accountType}: nilai per lot ${(accountMultiplier(profile.accountType) * 100).toFixed(0)}% dari standard.`);
  }

  const slDistPrice = Math.abs(entry - stopLoss);
  if (!(slDistPrice > 0)) {
    return emptyFail('Jarak SL tidak valid.', dailyStopAmount);
  }
  const slPoints = (slDistPrice + profile.spreadPoints * spec.pointSize) / spec.pointSize;
  const valuePerPointPerLot = contract * spec.pointSize; // USD (quote USD)
  const lossPerLotAtSl = slPoints * valuePerPointPerLot;

  let lots: number;
  if (profile.fixedLotOverride && profile.fixedLotOverride > 0) {
    lots = profile.fixedLotOverride;
    notes.push(`Lot tetap manual: ${lots} lot (override kalkulasi risiko).`);
  } else {
    lots = riskAmount / Math.max(lossPerLotAtSl, 1e-9);
    lots = Math.floor(lots * 100) / 100; // step 0.01 ke bawah (konservatif)
  }
  if (lots < 0.01) {
    warnings.push('Volume minimum broker 0.01 lot melebihi batas risiko Anda — pertimbangkan akun Cent atau SL lebih ketat.');
    lots = 0;
  }

  const notional = lots * contract * entry;
  const marginUsed = notional / Math.max(profile.leverage, 1);
  const marginUsagePct = (marginUsed / capitalMain) * 100;

  const grossRewardPerLot = Math.abs(tp1 - entry) / spec.pointSize * valuePerPointPerLot;
  const commissionCost = profile.commissionPerLotUsd * lots * 2;
  const netRewardTotal = grossRewardPerLot * lots - commissionCost - profile.spreadPoints * spec.pointSize * valuePerPointPerLot * lots;
  const rrNeto = riskAmount > 0 ? netRewardTotal / Math.max(riskAmount, 1e-9) : 0;

  if (marginUsagePct > profile.marginCapPct && lots > 0) {
    warnings.push(`Margin terpakai ${marginUsagePct.toFixed(0)}% modal (> batas ${profile.marginCapPct}%) — peluang MARGIN CALL tinggi. Kecilkan lot atau naikkan leverage.`);
  }
  if (rrNeto < profile.minRR) {
    warnings.push(`R:R neto 1:${rrNeto.toFixed(2)} di bawah standar Anda (min 1:${profile.minRR}). Sinyal ini layak dilewati (SKIP).`);
  }

  return {
    ok: true,
    notes,
    warnings,
    lots,
    lossAtSl: lots > 0 ? lossPerLotAtSl * lots : riskAmount,
    marginUsed,
    marginUsagePct,
    slPoints,
    rrNeto,
    notional,
    dailyStopAmount,
  };
}

function emptyFail(msg: string, dailyStopAmount: number): SizingResult {
  return {
    ok: false, notes: [], warnings: [msg], lots: 0, lossAtSl: 0, marginUsed: 0,
    marginUsagePct: 0, slPoints: 0, rrNeto: 0, notional: 0, dailyStopAmount,
  };
}

/** Format uang sesuai mata uang profil (IDR dikonversi dari USD internal). */
export function formatMoney(usdAmount: number, profile: TradingProfile): string {
  if (profile.currency === 'IDR') {
    const idr = usdAmount * (profile.idrRate || 16000);
    return `Rp ${Math.round(idr).toLocaleString('id-ID')}`;
  }
  return `$${usdAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
