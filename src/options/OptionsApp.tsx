import React, { useState, useEffect } from 'react';
import { mcpBridge } from '../lib/mcp/mcpClient';
import { IndicatorCache } from '../lib/mcp/cache';
import { TICKER_STORAGE_KEY, DEFAULT_TICKER_SETTINGS, TickerScope } from '../components/TrendingTicker';
import {
  TradingProfile, DEFAULT_PROFILE, AccountType, ProfileCurrency,
} from '../lib/tradingProfile';
import type { WatchlistItem } from '../lib/watchlist';
import {
  Server, Shield, Trash2, CheckCircle2, AlertTriangle, Save, Cpu, Flame, Wallet, Info,
  Clock, Calculator, MonitorSmartphone, BellRing, Star, Send,
} from 'lucide-react';
import { VaultManager } from '../components/VaultManager';

const OVERLAY_STORAGE_KEY = 'tradeintel_overlay_settings';

interface OverlaySettingsUi {
  enabled: Record<string, boolean>;
}

const DEFAULT_OVERLAY_UI: OverlaySettingsUi = {
  enabled: { tradingview: true, binance: true, indodax: true, stockbit: true },
};

const HOST_META: { id: string; label: string; desc: string }[] = [
  { id: 'tradingview', label: 'TradingView', desc: 'Overlay widget + alert (tanpa auto-fill)' },
  { id: 'binance', label: 'Binance', desc: 'Overlay + auto-fill harga limit' },
  { id: 'indodax', label: 'Indodax', desc: 'Overlay + auto-fill harga limit' },
  { id: 'stockbit', label: 'Stockbit', desc: 'Overlay + auto-fill harga/lot' },
];

function sendBg<T>(type: string, payload?: unknown): Promise<T | undefined> {
  return new Promise((resolve) => {
    if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) return resolve(undefined);
    try {
      chrome.runtime.sendMessage({ type, payload }, (res: any) => {
        void chrome.runtime.lastError;
        resolve(res as T);
      });
    } catch {
      resolve(undefined);
    }
  });
}

function fmtLevel(v?: number): string {
  if (typeof v !== 'number' || !Number.isFinite(v)) return '-';
  if (Math.abs(v) >= 10000) return Math.round(v).toLocaleString('en-US');
  return v.toFixed(2).replace(/\.00$/, '');
}

/** Kartu Watchlist & Alert Real-time (REQ-3.3) */
const WatchlistCard: React.FC = () => {
  const [items, setItems] = useState<WatchlistItem[]>([]);

  const reload = async () => {
    const list = await sendBg<WatchlistItem[]>('WATCHLIST_LIST');
    setItems(Array.isArray(list) ? list : []);
  };

  useEffect(() => {
    void reload();
  }, []);

  const remove = async (symbol: string) => {
    await sendBg('WATCHLIST_REMOVE', { symbol });
    void reload();
  };

  const testAlert = async (symbol: string) => {
    await sendBg('ALERT_TEST', { symbol });
  };

  return (
    <div className="bg-trade-card border border-trade-border rounded-2xl p-6 shadow-xl">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center space-x-2 text-sm font-bold text-white">
          <BellRing className="w-5 h-5 text-trade-gold" />
          <span>Watchlist & Alert Real-time (REQ-3.3)</span>
        </div>
      </div>

      <p className="text-xs text-slate-400 mb-4 leading-relaxed">
        Simbol yang di-watch mendapatkan streaming harga real-time via TradingView WebSocket di background.
        Notifikasi browser otomatis muncul saat harga menyentuh <strong>Entry Zone</strong>, menembus level{' '}
        <strong>breakout</strong>, atau jatuh di bawah <strong>Stop Loss</strong>. Tambahkan simbol lewat tombol ☆ pada dashboard.
      </p>

      {items.length === 0 ? (
        <div className="p-4 rounded-xl border border-dashed border-trade-border text-center text-xs text-slate-500">
          Belum ada simbol di watchlist. Klik ikon ☆ di dashboard untuk mulai memantau.
        </div>
      ) : (
        <div className="space-y-2">
          {items.map((it) => (
            <div key={it.symbol} className="flex items-center gap-2 p-2.5 rounded-xl bg-trade-surface/60 border border-trade-border">
              <Star className="w-3.5 h-3.5 text-trade-gold shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-bold font-mono text-white">{it.symbol.split(':').pop()}</span>
                  {it.rules && Object.keys(it.rules).length > 0 && (
                    <span className="text-[8px] px-1 py-0.5 rounded bg-emerald-500/15 text-emerald-300 font-mono">alert aktif</span>
                  )}
                </div>
                <div className="text-[9px] font-mono text-slate-500 truncate">
                  {it.rules?.entryZone && `Entry ${fmtLevel(it.rules.entryZone[0])}–${fmtLevel(it.rules.entryZone[1])}`}
                  {it.rules?.entryZone && it.rules?.breakoutAbove !== undefined && ' · '}
                  {it.rules?.breakoutAbove !== undefined && `Breakout ≥ ${fmtLevel(it.rules.breakoutAbove)}`}
                  {(it.rules?.entryZone || it.rules?.breakoutAbove !== undefined) && it.rules?.stopLossBelow !== undefined && ' · '}
                  {it.rules?.stopLossBelow !== undefined && `SL ≤ ${fmtLevel(it.rules.stopLossBelow)}`}
                </div>
              </div>
              <button
                onClick={() => testAlert(it.symbol)}
                title="Kirim notifikasi uji coba"
                className="p-1.5 rounded-lg border border-trade-border hover:border-trade-accent text-slate-400 hover:text-white transition-all"
              >
                <Send className="w-3 h-3" />
              </button>
              <button
                onClick={() => remove(it.symbol)}
                title="Hapus dari watchlist"
                className="p-1.5 rounded-lg border border-trade-border hover:border-rose-500 text-slate-400 hover:text-rose-400 transition-all"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

/** Kartu Broker Overlay settings (REQ-3.1) */
const OverlayCard: React.FC = () => {
  const [settings, setSettings] = useState<OverlaySettingsUi>(DEFAULT_OVERLAY_UI);

  useEffect(() => {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      chrome.storage.local.get(OVERLAY_STORAGE_KEY).then((res) => {
        const saved = res[OVERLAY_STORAGE_KEY] as OverlaySettingsUi | undefined;
        if (saved) setSettings({ enabled: { ...DEFAULT_OVERLAY_UI.enabled, ...saved.enabled } });
      });
    }
  }, []);

  const toggleHost = async (id: string) => {
    const next: OverlaySettingsUi = { enabled: { ...settings.enabled, [id]: !settings.enabled[id] } };
    setSettings(next);
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await chrome.storage.local.set({ [OVERLAY_STORAGE_KEY]: next });
    }
  };

  return (
    <div className="bg-trade-card border border-trade-border rounded-2xl p-6 shadow-xl">
      <div className="flex items-center space-x-2 text-sm font-bold text-white mb-4">
        <MonitorSmartphone className="w-5 h-5 text-cyan-400" />
        <span>Broker Overlay & Smart Assistant (Phase 3)</span>
      </div>

      <p className="text-xs text-slate-400 mb-4 leading-relaxed">
        Widget mengambang <strong>&ldquo;TradeIntel Smart Assistant&rdquo;</strong> tampil di situs trading di bawah ini,
        menampilkan konsensus AI live dan tombol Auto Fill Order (isi form dengan pratinjau konfirmasi — tidak pernah
        mengirim order otomatis).
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {HOST_META.map((host) => {
          const on = settings.enabled[host.id] !== false;
          return (
            <div
              key={host.id}
              onClick={() => toggleHost(host.id)}
              className={`p-3.5 rounded-xl border cursor-pointer transition-all ${
                on
                  ? 'bg-trade-accent/20 border-trade-accent text-white shadow-lg'
                  : 'bg-trade-surface/60 border-trade-border text-slate-400 hover:border-slate-600'
              }`}
            >
              <div className="flex items-center justify-between mb-1">
                <div className="font-semibold text-xs text-slate-200">{host.label}</div>
                <CheckCircle2 className={`w-3.5 h-3.5 ${on ? 'text-trade-accent' : 'text-transparent'}`} />
              </div>
              <div className="text-[10px] text-slate-400 leading-normal">{host.desc}</div>
            </div>
          );
        })}
      </div>

      <div className="mt-3 text-[10px] font-mono text-slate-500 leading-relaxed">
        Catatan: selector auto-fill bersifat best-effort — jika struktur halaman berubah, jalankan{' '}
        <code className="text-trade-accent">debugFormStructure()</code> dari console untuk memeriksa ulang.
      </div>
    </div>
  );
};

/** Label dengan balon penjelasan (hover/tap ikon ℹ️) — definisi + cara mengisi */
const FieldLabel: React.FC<{ label: string; tip: string }> = ({ label, tip }) => (
  <span className="group relative inline-flex items-center gap-1 text-[10px] font-mono text-slate-400 cursor-help">
    {label}
    <Info className="w-3 h-3 text-slate-500 group-hover:text-trade-accent transition-colors" />
    <span className="pointer-events-none absolute left-0 top-full mt-1.5 z-50 hidden group-hover:block w-60 rounded-lg bg-slate-900 border border-trade-border shadow-2xl p-2.5 text-[10px] leading-relaxed text-slate-200 font-sans">
      {tip}
    </span>
  </span>
);

/** Sub-section pengelompokan di dalam kartu Profil Trading */
const ProfileGroup: React.FC<{
  icon: React.ReactNode;
  title: string;
  desc: string;
  children: React.ReactNode;
}> = ({ icon, title, desc, children }) => (
  <div className="rounded-xl border border-trade-border bg-trade-surface/40 p-4">
    <div className="flex items-center gap-2 mb-0.5">
      {icon}
      <span className="text-xs font-bold text-white font-mono tracking-wide">{title}</span>
    </div>
    <p className="text-[10px] text-slate-500 mb-3">{desc}</p>
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">{children}</div>
  </div>
);

const SCOPE_OPTIONS: { id: TickerScope; label: string; desc: string }[] = [
  { id: 'idx', label: 'Indonesia (IDX)', desc: 'Saham paling aktif di Bursa Efek Indonesia' },
  { id: 'world', label: 'Dunia (US/Global)', desc: 'Saham paling aktif di bursa Amerika & global' },
  { id: 'crypto', label: 'Crypto', desc: 'Pair crypto paling aktif (Binance dkk.)' },
];

export const OptionsApp: React.FC = () => {
  const [serverUrl, setServerUrl] = useState<string>('http://localhost:8000');
  const [cacheTtl, setCacheTtl] = useState<number>(60);
  const [riskTolerance, setRiskTolerance] = useState<string>('moderate');
  const [tickerEnabled, setTickerEnabled] = useState<boolean>(DEFAULT_TICKER_SETTINGS.enabled);
  const [tickerScopes, setTickerScopes] = useState<TickerScope[]>(DEFAULT_TICKER_SETTINGS.scopes);
  const [tradingProfile, setTradingProfile] = useState<TradingProfile>(DEFAULT_PROFILE);
  const [isSaved, setIsSaved] = useState<boolean>(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [testResult, setTestResult] = useState<{ isOnline: boolean; latencyMs: number } | null>(null);
  const [isTesting, setIsTesting] = useState<boolean>(false);

  useEffect(() => {
    // Load existing settings if in chrome.storage.local
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.get(['mcpServerUrl', 'cacheTtl', 'riskTolerance', TICKER_STORAGE_KEY, 'tradeintel_trading_profile']).then((res) => {
        if (res.mcpServerUrl) setServerUrl(res.mcpServerUrl);
        if (res.cacheTtl) setCacheTtl(res.cacheTtl);
        if (res.riskTolerance) setRiskTolerance(res.riskTolerance);
        const ticker = res[TICKER_STORAGE_KEY];
        if (ticker && typeof ticker === 'object') {
          setTickerEnabled(ticker.enabled !== false);
          if (Array.isArray(ticker.scopes) && ticker.scopes.length > 0) {
            setTickerScopes(ticker.scopes);
          }
        }
        if (res['tradeintel_trading_profile'] && typeof res['tradeintel_trading_profile'] === 'object') {
          setTradingProfile({ ...DEFAULT_PROFILE, ...res['tradeintel_trading_profile'] });
        }
      });
    }
  }, []);

  const handleTestConnection = async () => {
    setIsTesting(true);
    setTestResult(null);
    mcpBridge.setServerUrl(serverUrl);
    try {
      const res = await mcpBridge.checkHealth();
      setTestResult(res);
    } catch {
      setTestResult({ isOnline: false, latencyMs: 0 });
    } finally {
      setIsTesting(false);
    }
  };

  const handleSave = async () => {
    mcpBridge.setServerUrl(serverUrl);

    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      await chrome.storage.local.set({
        mcpServerUrl: serverUrl,
        cacheTtl,
        riskTolerance,
        [TICKER_STORAGE_KEY]: {
          enabled: tickerEnabled,
          scopes: tickerScopes.length > 0 ? tickerScopes : DEFAULT_TICKER_SETTINGS.scopes,
        },
        tradeintel_trading_profile: tradingProfile,
      });
    } else {
      window.localStorage.setItem(
        TICKER_STORAGE_KEY,
        JSON.stringify({
          enabled: tickerEnabled,
          scopes: tickerScopes.length > 0 ? tickerScopes : DEFAULT_TICKER_SETTINGS.scopes,
        })
      );
    }

    setIsSaved(true);
    setTimeout(() => setIsSaved(false), 3000);
  };

  const handleClearCache = async () => {
    if (!confirmClear) { setConfirmClear(true); return; }
    await IndicatorCache.clear();
    setConfirmClear(false);
  };

  return (
    <div className="max-w-3xl mx-auto py-10 px-6 font-sans">
      <div className="flex items-center space-x-3 mb-8 pb-4 border-b border-trade-border">
        <div className="h-10 w-10 rounded-2xl bg-gradient-to-tr from-trade-accent to-trade-gold flex items-center justify-center font-mono font-bold text-white shadow-xl">
          TI
        </div>
        <div>
          <h1 className="text-xl font-bold text-white tracking-tight">TradeIntel Settings & Protocol Bridge</h1>
          <p className="text-xs text-slate-400 font-mono">TradingView MCP Server & AI Consensus Engine Configuration</p>
        </div>
      </div>

      <div className="space-y-6">
        {/* MCP Bridge Connection Card */}
        <div className="bg-trade-card border border-trade-border rounded-2xl p-6 shadow-xl">
          <div className="flex items-center space-x-2 text-sm font-bold text-white mb-4">
            <Server className="w-5 h-5 text-trade-accent" />
            <span>TradingView MCP Server Endpoint</span>
          </div>

          <p className="text-xs text-slate-400 mb-4 leading-relaxed">
            Alamat endpoint local protocol bridge yang mengeksekusi tool <code className="text-trade-accent bg-trade-surface px-1.5 py-0.5 rounded">get_indicators</code>, <code className="text-trade-accent bg-trade-surface px-1.5 py-0.5 rounded">scan_market</code>, dan technical scrapers.
          </p>

          <div className="flex flex-col sm:flex-row gap-3 items-center">
            <input
              type="text"
              value={serverUrl}
              onChange={(e) => setServerUrl(e.target.value)}
              placeholder="http://localhost:8000"
              className="flex-1 w-full bg-trade-surface border border-trade-border focus:border-trade-accent focus:ring-1 focus:ring-trade-accent rounded-xl px-4 py-2.5 text-sm font-mono text-white outline-none"
            />
            <button
              onClick={handleTestConnection}
              disabled={isTesting}
              className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-trade-surface hover:bg-slate-800 border border-trade-border text-slate-200 text-xs font-semibold font-mono transition-all flex items-center justify-center space-x-2"
            >
              {isTesting ? <span className="animate-pulse">Testing...</span> : <span>Test Connection</span>}
            </button>
          </div>

          {testResult && (
            <div className={`mt-4 p-3 rounded-xl border text-xs font-mono flex items-center space-x-2 ${
              testResult.isOnline
                ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-300'
                : 'bg-amber-950/40 border-amber-500/40 text-amber-300'
            }`}>
              {testResult.isOnline ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  <span>Koneksi Berhasil! MCP Server aktif (Latency: {testResult.latencyMs}ms).</span>
                </>
              ) : (
                <>
                  <AlertTriangle className="w-4 h-4 text-amber-400" />
                  <span>Server lokal tidak terdeteksi. TradeIntel otomatis beralih ke Standalone Fallback Engine.</span>
                </>
              )}
            </div>
          )}
        </div>

        {/* Cache & Rate Limiting Card */}
        <div className="bg-trade-card border border-trade-border rounded-2xl p-6 shadow-xl">
          <div className="flex items-center space-x-2 text-sm font-bold text-white mb-4">
            <Cpu className="w-5 h-5 text-trade-gold" />
            <span>Local Storage Caching Layer (REQ-1.4)</span>
          </div>

          <p className="text-xs text-slate-400 mb-4 leading-relaxed">
            Menyimpan respons indikator teknikal dalam Chrome Local Storage dengan TTL 60 detik untuk mencegah over-query ke TradingView.
          </p>

          <div className="flex items-center justify-between pt-2">
            <div>
              <div className="text-xs font-semibold text-slate-200">Cache Expiration TTL</div>
              <div className="text-[11px] text-slate-400">Default: 60 detik (Sesuai spesifikasi PRD)</div>
            </div>
            <button
              onClick={() => void handleClearCache()}
              onMouseLeave={() => setConfirmClear(false)}
              className={`px-4 py-2 rounded-xl text-xs font-mono font-semibold transition-all flex items-center space-x-1.5 ${
                confirmClear
                  ? 'bg-rose-600 hover:bg-rose-500 text-white border border-rose-400'
                  : 'bg-rose-950/40 border border-rose-500/40 hover:bg-rose-900/60 text-rose-300'
              }`}
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{confirmClear ? 'Konfirmasi Hapus' : 'Bersihkan Cache Sekarang'}</span>
            </button>
          </div>
        </div>

        {/* AI Risk Management Preference */}
        <div className="bg-trade-card border border-trade-border rounded-2xl p-6 shadow-xl">
          <div className="flex items-center space-x-2 text-sm font-bold text-white mb-4">
            <Shield className="w-5 h-5 text-emerald-400" />
            <span>Risk Tolerance & Guardrails</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {[
              { id: 'conservative', label: 'Konservatif', desc: 'Minimal Risk/Reward 1:2.5, Konfirmasi multi-timeframe ketat.' },
              { id: 'moderate', label: 'Moderat (Standar)', desc: 'Minimal Risk/Reward 1:2.0, ATR stoploss fleksibel.' },
              { id: 'aggressive', label: 'Agresif', desc: 'Minimal Risk/Reward 1:1.5, Deteksi breakout cepat intraday.' },
            ].map((item) => (
              <div
                key={item.id}
                onClick={() => setRiskTolerance(item.id)}
                className={`p-3.5 rounded-xl border cursor-pointer transition-all ${
                  riskTolerance === item.id
                    ? 'bg-trade-accent/20 border-trade-accent text-white shadow-lg'
                    : 'bg-trade-surface/60 border-trade-border text-slate-400 hover:border-slate-600'
                }`}
              >
                <div className="font-semibold text-xs text-slate-200 mb-1">{item.label}</div>
                <div className="text-[10px] text-slate-400 leading-normal">{item.desc}</div>
              </div>
            ))}
          </div>
        </div>

        {/* Trading Profile (Signal Engine & Position Sizer) */}
        <div className="bg-trade-card border border-trade-border rounded-2xl p-6 shadow-xl">
          <div className="flex items-center space-x-2 text-sm font-bold text-white mb-4">
            <Wallet className="w-5 h-5 text-emerald-400" />
            <span>Profil Trading — Modal, Risiko & Proteksi Margin</span>
          </div>

          <p className="text-xs text-slate-400 mb-1 leading-relaxed">
            Dipakai oleh Signal Engine & kalkulator posisi pada kartu rekomendasi. Semua nilai punya default aman; fokus pasar saat ini: Forex / Gold / Crypto CFD.
          </p>
          <p className="text-[11px] text-trade-accent/90 font-mono mb-4 flex items-center gap-1.5">
            <Info className="w-3.5 h-3.5 shrink-0" />
            Arahkan kursor ke ikon ℹ️ di samping setiap istilah untuk penjelasan & cara mengisinya.
          </p>

          <div className="space-y-4">
            {/* ── 1. Modal & Akun ── */}
            <ProfileGroup
              icon={<Wallet className="w-4 h-4 text-emerald-400" />}
              title="1 · Modal & Akun"
              desc="Dasar dari semua perhitungan risiko. Cocokkan persis dengan kondisi akun broker Anda."
            >
              {([
                { k: 'capital' as const, label: 'Modal (Balance)', tip: 'DEFINISI: Total saldo akun trading Anda saat ini. CARA ISI: Lihat angka Balance di MT4/MT5 atau exchange, tulis tanpa titik/koma. Contoh: 100 (akun USD) — atau pilih Mata uang modal = IDR lalu isi 1600000.', step: 1 },
                { k: 'idrRate' as const, label: 'Kurs USD→IDR', tip: 'DEFINISI: Kurs konversi tampilan rupiah. CARA ISI: Hanya aktif jika Mata uang modal = IDR. Sesuaikan kurs deposito/broker Anda, misal 16000. Semua nilai dolar akan ditampilkan dalam rupiah pakai kurs ini.', step: 50 },
              ] as const).map((f) => (
                <label key={f.k} className="flex flex-col gap-1">
                  <FieldLabel label={f.label} tip={f.tip} />
                  <input
                    type="number"
                    step={f.step}
                    value={Number.isFinite((tradingProfile as any)[f.k]) ? (tradingProfile as any)[f.k] : ''}
                    onChange={(e) => setTradingProfile({ ...tradingProfile, [f.k]: parseFloat(e.target.value) || 0 })}
                    className="bg-trade-surface border border-trade-border focus:border-trade-accent rounded-lg px-2.5 py-1.5 text-xs font-mono text-white outline-none"
                  />
                </label>
              ))}

              <label className="flex flex-col gap-1">
                <FieldLabel
                  label="Mata uang modal"
                  tip="DEFINISI: Mata uang dasar balance akun Anda. CARA ISI: USD untuk akun dollar (umumnya forex/gold/crypto), IDR untuk akun rupiah. Jika IDR, jangan lupa isi baris Kurs USD→IDR."
                />
                <select
                  value={tradingProfile.currency}
                  onChange={(e) => setTradingProfile({ ...tradingProfile, currency: e.target.value as ProfileCurrency })}
                  className="bg-trade-surface border border-trade-border focus:border-trade-accent rounded-lg px-2.5 py-[7px] text-xs font-mono text-white outline-none"
                >
                  <option value="USD">USD</option>
                  <option value="IDR">IDR</option>
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <FieldLabel
                  label="Jenis akun"
                  tip="DEFINISI: Tipe akun menentukan nilai nyata tiap lot. STANDARD = penuh; CENT = balance dihitung dalam sen (nilai lot 1/100); MICRO = 1/10. CARA ISI: Cocokkan persis dengan nama tipe akun di broker Anda. SALAH PILIH = salah hitung lot puluhan kali lipat — inilah penyebab umum margin call pada pemula."
                />
                <select
                  value={tradingProfile.accountType}
                  onChange={(e) => setTradingProfile({ ...tradingProfile, accountType: e.target.value as AccountType })}
                  className="bg-trade-surface border border-trade-border focus:border-trade-accent rounded-lg px-2.5 py-[7px] text-xs font-mono text-white outline-none"
                >
                  <option value="STANDARD">Standard</option>
                  <option value="CENT">Cent (nilai 1/100)</option>
                  <option value="MICRO">Micro (nilai 1/10)</option>
                </select>
              </label>
            </ProfileGroup>

            {/* ── 2. Risiko per Posisi ── */}
            <ProfileGroup
              icon={<Shield className="w-4 h-4 text-trade-accent" />}
              title="2 · Risiko per Posisi"
              desc="Aturan berapa yang boleh dipertaruhkan tiap kali entry — penjaga utama margin call."
            >
              {([
                { k: 'riskPct' as const, label: 'Risiko / posisi %', tip: 'DEFINISI: Persentase modal yang siap hilang MAKSIMAL jika Stop Loss kena. CARA ISI: Pemula isi 1. Jangan pernah lebih dari 2–3% — inilah penghalang utama margin call. Contoh: modal 100, isi 1 → rugi maksimal $1 per posisi.', step: 0.1 },
                { k: 'leverage' as const, label: 'Leverage', tip: 'DEFINISI: Pengali daya beli dari broker (1:100 → isi 100). CARA ISI: Cek spesifikasi akun di broker Anda, umumnya 100–500. Penting: leverage TIDAK menentukan besarnya risiko — yang menentukan adalah % risiko & jarak SL. Leverage hanya mempengaruhi seberapa banyak margin (jaminan) tertahan.', step: 5 },
                { k: 'minRR' as const, label: 'R:R minimum', tip: 'DEFINISI: Rasio Reward vs Risk minimum agar sinyal layak diambil. CARA ISI: Isi 1.5 artinya potensi profit harus minimal 1.5× dari risiko; di bawah itu sinyal otomatis ditandai SKIP. Standar trader profesional: 1.5–2.', step: 0.1 },
                { k: 'maxConcurrent' as const, label: 'Max posisi bersamaan', tip: 'DEFINISI: Batas jumlah posisi terbuka sekaligus. CARA ISI: Modal tipis isi 1. Membuka banyak posisi searah = risikonya tergabung dan bisa melampaui batas harian tanpa sadar.', step: 1 },
                { k: 'marginCapPct' as const, label: 'Batas margin %', tip: 'DEFINISI: Margin = jaminan yang DITAHAN broker selama posisi terbuka. Baris ini = batas berapa % modal boleh dipakai jadi margin. CARA ISI: 50 cukup. Jika terlampaui, muncul warning merah bahaya margin call.', step: 5 },
              ] as const).map((f) => (
                <label key={f.k} className="flex flex-col gap-1">
                  <FieldLabel label={f.label} tip={f.tip} />
                  <input
                    type="number"
                    step={f.step}
                    value={Number.isFinite((tradingProfile as any)[f.k]) ? (tradingProfile as any)[f.k] : ''}
                    onChange={(e) => setTradingProfile({ ...tradingProfile, [f.k]: parseFloat(e.target.value) || 0 })}
                    className="bg-trade-surface border border-trade-border focus:border-trade-accent rounded-lg px-2.5 py-1.5 text-xs font-mono text-white outline-none"
                  />
                </label>
              ))}
            </ProfileGroup>

            {/* ── 3. Hold & Time-Stop ── */}
            <ProfileGroup
              icon={<Clock className="w-4 h-4 text-cyan-400" />}
              title="3 · Hold & Time-Stop"
              desc="Berapa lama sinyal boleh dipegang sebelum dinyatakan kedaluwarsa."
            >
              {([
                { k: 'defaultHoldCandles' as const, label: 'Time-stop candle', tip: 'DEFINISI: Berapa lama sinyal boleh hidup sebelum dinyatakan EXPIRED dan wajib ditutup manual. Satuan = candle TF aktif. CARA ISI: 5 adalah saran sistem (cukup untuk momentum). Konversi waktunya selalu tampil di kartu sinyal, mis. 5 × TF15m ≈ 75 menit.', step: 1 },
              ] as const).map((f) => (
                <label key={f.k} className="flex flex-col gap-1">
                  <FieldLabel label={f.label} tip={f.tip} />
                  <input
                    type="number"
                    step={f.step}
                    value={Number.isFinite((tradingProfile as any)[f.k]) ? (tradingProfile as any)[f.k] : ''}
                    onChange={(e) => setTradingProfile({ ...tradingProfile, [f.k]: parseFloat(e.target.value) || 0 })}
                    className="bg-trade-surface border border-trade-border focus:border-trade-accent rounded-lg px-2.5 py-1.5 text-xs font-mono text-white outline-none"
                  />
                </label>
              ))}
            </ProfileGroup>

            {/* ── 4. Rem Darurat Harian ── */}
            <ProfileGroup
              icon={<AlertTriangle className="w-4 h-4 text-rose-400" />}
              title="4 · Rem Darurat Harian"
              desc="Pelindung terakhir dari revenge trading & margin call."
            >
              {([
                { k: 'dailyLossLimitPct' as const, label: 'Batas rugi harian %', tip: 'DEFINISI: Kalau total minus hari ini mencapai angka ini, muncul banner merah STOP TRADING HARI INI. CARA ISI: 3 cukup aman untuk modal tipis. Ini pelindung dari revenge trading (balas dendam ngetrade) — penyebab #1 margin call.', step: 0.5 },
              ] as const).map((f) => (
                <label key={f.k} className="flex flex-col gap-1">
                  <FieldLabel label={f.label} tip={f.tip} />
                  <input
                    type="number"
                    step={f.step}
                    value={Number.isFinite((tradingProfile as any)[f.k]) ? (tradingProfile as any)[f.k] : ''}
                    onChange={(e) => setTradingProfile({ ...tradingProfile, [f.k]: parseFloat(e.target.value) || 0 })}
                    className="bg-trade-surface border border-trade-border focus:border-trade-accent rounded-lg px-2.5 py-1.5 text-xs font-mono text-white outline-none"
                  />
                </label>
              ))}
            </ProfileGroup>

            {/* ── 5. Biaya Broker (opsional) ── */}
            <ProfileGroup
              icon={<Calculator className="w-4 h-4 text-trade-gold" />}
              title="5 · Biaya Broker & Eksekusi (opsional)"
              desc="Agar hitungan R:R neto lebih jujur. Boleh dilewati (default aman) bila tidak yakin."
            >
              {([
                { k: 'spreadPoints' as const, label: 'Spread (point)', tip: 'DEFINISI: Selisih harga beli/jual — biaya langsung broker per entry. CARA ISI: Lihat spread normal simbol Anda lalu konversi ke point. Contoh XAUUSD spread 0.20 = 20 point. Tidak yakin? Biarkan 0 dulu (hitungan sedikit optimis).', step: 1 },
                { k: 'commissionPerLotUsd' as const, label: 'Komisi / lot ($)', tip: 'DEFINISI: Komisi broker yang dibebankan per transaksi lot. CARA ISI: Akun bebas komisi isi 0. Contoh akun komisi $3.5 per sisi ($7 bolak-balik) → isi 7. Nilai ini mengurangi R:R neto agar hitungan tidak manis-manis palsu.', step: 0.5 },
              ] as const).map((f) => (
                <label key={f.k} className="flex flex-col gap-1">
                  <FieldLabel label={f.label} tip={f.tip} />
                  <input
                    type="number"
                    step={f.step}
                    value={Number.isFinite((tradingProfile as any)[f.k]) ? (tradingProfile as any)[f.k] : ''}
                    onChange={(e) => setTradingProfile({ ...tradingProfile, [f.k]: parseFloat(e.target.value) || 0 })}
                    className="bg-trade-surface border border-trade-border focus:border-trade-accent rounded-lg px-2.5 py-1.5 text-xs font-mono text-white outline-none"
                  />
                </label>
              ))}

              <label className="flex flex-col gap-1">
                <FieldLabel
                  label="Lot tetap (opsional)"
                  tip="DEFINISI: Memaksa sistem memakai lot yang Anda tulis, mengabaikan kalkulasi risiko. CARA ISI: KOSONGKAN agar lot dihitung otomatis dari % risiko — ini cara yang benar. Hanya isi angka (mis. 0.01) jika broker Anda membatasi pilihan lot atau Anda sedang uji coba manual."
                />
                <input
                  type="number"
                  step={0.01}
                  min={0}
                  placeholder="auto"
                  value={tradingProfile.fixedLotOverride ?? ''}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    setTradingProfile({ ...tradingProfile, fixedLotOverride: Number.isFinite(v) && v > 0 ? v : null });
                  }}
                  className="bg-trade-surface border border-trade-border focus:border-trade-accent rounded-lg px-2.5 py-1.5 text-xs font-mono text-white outline-none placeholder-slate-600"
                />
              </label>
            </ProfileGroup>
          </div>

          {/* Glosarium singkat */}
          <div className="mt-4 pt-3 border-t border-trade-border/60">
            <p className="text-[10px] font-mono text-slate-500 leading-relaxed">
              <span className="text-slate-400 font-bold">GLOSARIUM:</span>{' '}
              <span className="text-slate-300">SL (Stop Loss)</span> = pesanan tutup otomatis untuk membatasi kerugian ·{' '}
              <span className="text-slate-300">TP (Take Profit)</span> = target harga ambil untung ·{' '}
              <span className="text-slate-300">R:R</span> = perbandingan potensi profit dengan risiko ·{' '}
              <span className="text-slate-300">Margin</span> = jaminan yang ditahan broker selama posisi terbuka ·{' '}
              <span className="text-slate-300">Margin Call</span> = kondisi modal tak cukup menutup kerugian sehingga posisi ditutup paksa broker ·{' '}
              <span className="text-slate-300">Lot</span> = satuan volume transaksi (0.01 = terkecil)
            </p>
          </div>
        </div>

        {/* Trending Running Ticker Settings */}
        <div className="bg-trade-card border border-trade-border rounded-2xl p-6 shadow-xl">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center space-x-2 text-sm font-bold text-white">
              <Flame className="w-5 h-5 text-trade-gold" />
              <span>Running Teks Trending (Ticker Tape)</span>
            </div>

            {/* Enable toggle */}
            <button
              onClick={() => setTickerEnabled(!tickerEnabled)}
              role="switch"
              aria-checked={tickerEnabled}
              className={`relative h-6 w-11 rounded-full transition-colors ${
                tickerEnabled ? 'bg-trade-accent' : 'bg-slate-700'
              }`}
            >
              <span
                className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white transition-transform ${
                  tickerEnabled ? 'translate-x-5' : ''
                }`}
              />
            </button>
          </div>

          <p className="text-xs text-slate-400 mb-4 leading-relaxed">
            Baris berjalan di bagian bawah aplikasi yang menampilkan kode emiten/komoditi, harga, dan persentase naik/turun secara live. Klik item untuk membukanya di tab baru.
          </p>

          <div className={`grid grid-cols-1 sm:grid-cols-3 gap-3 ${tickerEnabled ? '' : 'opacity-50 pointer-events-none'}`}>
            {SCOPE_OPTIONS.map((opt) => {
              const active = tickerScopes.includes(opt.id);
              return (
                <div
                  key={opt.id}
                  onClick={() =>
                    setTickerScopes((prev) => {
                      const next = prev.includes(opt.id) ? prev.filter((s) => s !== opt.id) : [...prev, opt.id];
                      // Never allow an empty selection
                      return next.length > 0 ? next : prev;
                    })
                  }
                  className={`p-3.5 rounded-xl border cursor-pointer transition-all ${
                    active
                      ? 'bg-trade-accent/20 border-trade-accent text-white shadow-lg'
                      : 'bg-trade-surface/60 border-trade-border text-slate-400 hover:border-slate-600'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1">
                    <div className="font-semibold text-xs text-slate-200">{opt.label}</div>
                    {active && <CheckCircle2 className="w-3.5 h-3.5 text-trade-accent" />}
                  </div>
                  <div className="text-[10px] text-slate-400 leading-normal">{opt.desc}</div>
                </div>
              );
            })}
          </div>

          <div className="mt-3 text-[10px] font-mono text-slate-500">
            Data: TradingView Screener (top volume per market) • refresh otomatis tiap 60 detik.
          </div>
        </div>

        {/* Broker Overlay settings (Phase 3) */}
        <OverlayCard />

        {/* Watchlist & Alert Real-time (Phase 3) */}
        <WatchlistCard />

        {/* Encrypted Security Vault (Phase 4 REQ-4.3) */}
        <VaultManager />

        {/* Save Bar */}
        <div className="flex items-center justify-between pt-4">
          {isSaved ? (
            <div className="flex items-center space-x-2 text-emerald-400 text-xs font-mono">
              <CheckCircle2 className="w-4 h-4" />
              <span>Pengaturan berhasil disimpan!</span>
            </div>
          ) : <div />}

          <button
            onClick={handleSave}
            className="px-6 py-2.5 rounded-xl bg-trade-accent hover:bg-blue-600 text-white text-xs font-semibold flex items-center space-x-2 shadow-lg shadow-blue-500/20 transition-all"
          >
            <Save className="w-4 h-4" />
            <span>Simpan Pengaturan</span>
          </button>
        </div>
      </div>
    </div>
  );
};
