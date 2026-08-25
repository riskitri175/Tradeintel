import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2, AlertTriangle, HelpCircle, Target, Clock, ShieldAlert,
  History, ChevronDown, ChevronUp, Info, Ban, BrainCircuit,
  TrendingUp, TrendingDown, Settings, BarChart3,
} from 'lucide-react';
import { ConsensusAnalysis, Timeframe } from '../types';
import {
  ContextFactor, LogEntry, SignalState, SignalStatus,
} from '../lib/signalEngine';
import { formatPlanPrice } from '../lib/tradePlan';
import {
  TradingProfile, classifyMarket, formatMoney, sizePosition,
} from '../lib/tradingProfile';
import { timeframeSeconds } from '../lib/timeframe';

interface RecommendationCardProps {
  signal: SignalState | null;
  timeframe: Timeframe;
  profile: TradingProfile;
  onProfileChange: (p: TradingProfile) => void;
  signalLog: LogEntry[];
  keySignal: string;
  symbolCode?: string;
  consensus?: ConsensusAnalysis | null;
}

type VerdictType = 'CONFIRMED_LONG' | 'CONFIRMED_SHORT' | 'CANDIDATE' | 'INVALIDATED' | 'NONE';

function Tooltip({ text }: { text: string }) {
  return (
    <span title={text} className="inline-flex cursor-help">
      <Info className="w-3 h-3 text-slate-500 hover:text-slate-300" />
    </span>
  );
}

function translateReason(raw: string): string {
  const lower = raw.toLowerCase();
  if (lower.includes('rsi') && lower.includes('jenuh jual')) return 'Harga sudah turun cukup jauh — potensi memantul naik.';
  if (lower.includes('rsi') && lower.includes('jenuh beli')) return 'Harga sudah naik cukup jauh — potensi koreksi turun.';
  if (lower.includes('rsi') && lower.includes('memanas')) return 'Indikator momentum menunjukkan harga mulai terlalu tinggi.';
  if (lower.includes('rsi') && lower.includes('netral')) return 'Indikator momentum dalam kondisi sehat dan normal.';
  if (lower.includes('rsi') && lower.includes('akumulasi')) return 'Indikator momentum menunjukkan zona akumulasi — peluang reversal.';
  if (lower.includes('macd') && lower.includes('positif') && lower.includes('momentum bullish')) return 'Pergerakan harga masih didukung oleh momentum naik.';
  if (lower.includes('macd') && lower.includes('negatif') && lower.includes('momentum bearish')) return 'Pergerakan harga tertekan oleh momentum turun.';
  if (lower.includes('macd') && lower.includes('di atas signal')) return 'Garis momentum masih di atas garis sinyal — tren berlanjut.';
  if (lower.includes('macd') && lower.includes('di bawah signal')) return 'Garis momentum di bawah garis sinyal — tekanan turun.';
  if (lower.includes('harga') && lower.includes('di atas ema200')) return 'Harga masih di atas garis tren jangka panjang — tren utama naik.';
  if (lower.includes('harga') && lower.includes('di bawah ema200')) return 'Harga di bawah garis tren jangka panjang — tren utama turun.';
  if (lower.includes('harga bertahan di atas')) return 'Harga bertahan di atas garis tren utama.';
  if (lower.includes('harga tertekan di bawah')) return 'Harga tertekan di bawah garis tren utama.';
  if (lower.includes('struktur pasar naik')) return 'Pola harga membentuk puncak dan lembah yang naik.';
  if (lower.includes('struktur pasar turun')) return 'Pola harga membentuk puncak dan lembah yang turun.';
  if (lower.includes('struktur') && lower.includes('sideways')) return 'Harga bergerak mendatar dalam rentang sempit.';
  if (lower.includes('volume') && lower.includes('konfirmasi')) return 'Volume perdagangan cukup untuk menguatkan sinyal.';
  if (lower.includes('volume tidak tersedia')) return 'Data volume tidak tersedia — dinilai netral.';
  if (lower.includes('sentimen berita') && lower.includes('positif')) return 'Berita terkait cenderung positif.';
  if (lower.includes('sentimen berita') && lower.includes('negatif')) return 'Berita terkait cenderung negatif.';
  if (lower.includes('sentimen berita') && lower.includes('netral')) return 'Berita terkait tidak memberikan arah jelas.';
  if (lower.includes('tidak ada berita')) return 'Tidak ada berita besar yang mempengaruhi aset ini.';
  if (lower.includes('atr') && lower.includes('sehat')) return 'Pergerakan harga cukup stabil — tidak terlalu liar.';
  if (lower.includes('atr') && lower.includes('tinggi')) return 'Pergerakan harga sangat fluktuatif — berhati-hati.';
  if (lower.includes('pergerakan harian') && lower.includes('ekstrem')) return 'Perubahan harga hari ini sangat besar — risiko tinggi.';
  if (lower.includes('pergerakan harian') && lower.includes('terkendali')) return 'Perubahan harga hari ini masih dalam batas normal.';
  if (lower.includes('konfirmasi 3 candle')) return 'Harga sudah tutup searah selama3 sesi berturut-turut.';
  if (lower.includes('garis macd di atas')) return 'Garis momentum berada di atas garis sinyal.';
  if (lower.includes('garis macd di bawah')) return 'Garis momentum berada di bawah garis sinyal.';
  return raw;
}

function formatHoldTime(totalMinutes: number): string {
  if (totalMinutes < 60) return `${Math.round(totalMinutes)} menit`;
  if (totalMinutes < 1440) return `${(totalMinutes / 60).toFixed(1)} jam`;
  return `${(totalMinutes / 1440).toFixed(1)} hari`;
}

function formatCountdown(totalMinutes: number): string {
  if (totalMinutes < 60) return `${Math.round(totalMinutes)} menit`;
  const h = Math.floor(totalMinutes / 60);
  const m = Math.round(totalMinutes % 60);
  if (h > 0 && m > 0) return `${h} jam ${m} menit`;
  if (h > 0) return `${h} jam`;
  return `${m} menit`;
}

export const RecommendationCard: React.FC<RecommendationCardProps> = ({
  signal,
  timeframe,
  profile,
  onProfileChange,
  signalLog,
  keySignal,
  symbolCode = '',
  consensus = null,
}) => {
  const [reasonsOpen, setReasonsOpen] = useState<boolean>(false);
  const [detailsOpen, setDetailsOpen] = useState<boolean>(false);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [logOpen, setLogOpen] = useState<boolean>(false);
  const [, forceTick] = useState<number>(0);

  useEffect(() => {
    if (signal?.status !== 'CONFIRMED') return;
    const id = setInterval(() => forceTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, [signal?.status]);

  const status: SignalStatus = signal?.status ?? 'NONE';
  const confirmed = signal?.confirmed ?? null;
  const candidate = signal?.candidate ?? null;

  const verdict: VerdictType = useMemo(() => {
    if (status === 'CONFIRMED' && confirmed) return confirmed.side === 'LONG' ? 'CONFIRMED_LONG' : 'CONFIRMED_SHORT';
    if (status === 'CANDIDATE') return 'CANDIDATE';
    if (status === 'INVALIDATED') return 'INVALIDATED';
    return 'NONE';
  }, [status, confirmed]);

  const tfSec = timeframeSeconds(timeframe);
  const remainingCandles = useMemo(() => {
    if (!confirmed) return null;
    const elapsedBars = Math.floor(Math.max(0, Date.now() / 1000 - confirmed.confirmedAtBarTime - tfSec) / tfSec);
    return Math.max(0, confirmed.validityCandles - elapsedBars);
  }, [confirmed, tfSec, signal]);

  const holdMinutes = profile.defaultHoldCandles * (tfSec / 60);
  const holdLabel = formatHoldTime(holdMinutes);

  const buyTimeStr = useMemo(() => {
    if (!confirmed) return null;
    return new Date(confirmed.confirmedAtMs).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  }, [confirmed]);

  const closeTimeStr = useMemo(() => {
    if (!confirmed) return null;
    return new Date(confirmed.confirmedAtMs + holdMinutes * 60 * 1000).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  }, [confirmed, holdMinutes]);

  const remainingMinutes = remainingCandles !== null ? remainingCandles * (tfSec / 60) : null;

  const sizing = useMemo(() => {
    if (!confirmed) return null;
    const entryMid = (confirmed.plan.entryLow + confirmed.plan.entryHigh) / 2;
    return sizePosition({
      profile,
      marketClass: classifyMarket(signal!.symbolCode),
      entry: entryMid,
      stopLoss: confirmed.plan.stopLoss,
      tp1: confirmed.plan.tp1,
    });
  }, [confirmed, profile, signal]);

  const rrBelowMin = !!confirmed && sizing ? sizing.rrNeto < profile.minRR : false;

  const activeCode = symbolCode || signal?.symbolCode || '';

  const symbolLog = useMemo(
    () => signalLog.filter((e) => e.symbolCode === activeCode).slice(-3).reverse(),
    [signalLog, activeCode]
  );
  const closedLog = useMemo(
    () => signalLog.filter((e) => e.symbolCode === activeCode && e.outcome !== 'OPEN'),
    [signalLog, activeCode]
  );
  const winRate = closedLog.length > 0
    ? Math.round((closedLog.filter((e) => e.outcome === 'TP1_HIT' || e.outcome === 'TP2_HIT').length / closedLog.length) * 100)
    : null;

  const updateProfile = (patch: Partial<TradingProfile>) => onProfileChange({ ...profile, ...patch });

  const numInput = (
    label: string, tooltip: string, value: number, onChange: (v: number) => void,
    opts?: { min?: number; max?: number; step?: number; suffix?: string }
  ) => (
    <label className="flex flex-col gap-0.5">
      <span className="text-[9px] font-mono text-slate-500 flex items-center gap-1">
        {label} <Tooltip text={tooltip} />
      </span>
      <div className="flex items-center bg-black/30 border border-trade-border rounded-lg px-2 py-1">
        <input
          type="number"
          value={Number.isFinite(value) ? value : ''}
          min={opts?.min}
          max={opts?.max}
          step={opts?.step ?? 1}
          onChange={(e) => onChange(parseFloat(e.target.value))}
          className="w-full bg-transparent text-[11px] font-mono font-semibold text-white outline-none tabular-nums"
        />
        {opts?.suffix && <span className="text-[9px] font-mono text-slate-500 ml-1 shrink-0">{opts.suffix}</span>}
      </div>
    </label>
  );

  const verdictConfig: Record<VerdictType, { label: string; sub: string; cls: string; bg: string }> = {
    CONFIRMED_LONG: {
      label: 'HARGA NAIK',
      sub: confirmed ? `Beli di zona ${formatPlanPrice(confirmed.plan.entryLow)}–${formatPlanPrice(confirmed.plan.entryHigh)}` : '',
      cls: 'text-emerald-300',
      bg: 'bg-emerald-950/50 border-emerald-500/40',
    },
    CONFIRMED_SHORT: {
      label: 'HARGA TURUN',
      sub: confirmed ? `Jual di zona ${formatPlanPrice(confirmed.plan.entryLow)}–${formatPlanPrice(confirmed.plan.entryHigh)}` : '',
      cls: 'text-rose-300',
      bg: 'bg-rose-950/50 border-rose-500/40',
    },
    CANDIDATE: {
      label: 'MENUNGGU KONFIRMASI',
      sub: candidate ? `Arah ${candidate.dir === 'LONG' ? 'naik' : 'turun'} terdeteksi — ${candidate.streak}/3 sesi` : '',
      cls: 'text-amber-300',
      bg: 'bg-amber-950/30 border-amber-500/40',
    },
    INVALIDATED: {
      label: 'SINYAL BATAL',
      sub: signal?.invalidated?.reason ?? '',
      cls: 'text-rose-300',
      bg: 'bg-rose-950/30 border-rose-500/30',
    },
    NONE: {
      label: 'BELUM ADA SINYAL',
      sub: 'Menunggu konfirmasi dari mesin analisis',
      cls: 'text-slate-400',
      bg: 'bg-trade-card border-trade-border',
    },
  };

  const vc = verdictConfig[verdict];

  const Collapsible: React.FC<{
    title: string;
    icon: React.ReactNode;
    open: boolean;
    onToggle: () => void;
    count?: number;
    children: React.ReactNode;
  }> = ({ title, icon, open, onToggle, count, children }) => (
    <div className="mt-2 pt-2 border-t border-white/10">
      <button onClick={onToggle} className="w-full flex items-center justify-between text-left group">
        <span className="flex items-center gap-1.5 text-[10px] font-mono font-bold tracking-wider text-slate-300 group-hover:text-white transition-colors">
          {icon} {title}
          {count !== undefined && count > 0 && (
            <span className="px-1.5 py-0.5 rounded bg-white/5 text-[8px] text-slate-500">{count}</span>
          )}
        </span>
        {open
          ? <ChevronUp className="w-3.5 h-3.5 text-slate-500" />
          : <ChevronDown className="w-3.5 h-3.5 text-slate-500" />}
      </button>
      {open && <div className="mt-2">{children}</div>}
    </div>
  );

  return (
    <div className={`p-4 rounded-2xl border shadow-xl ${vc.bg}`}>

      {/* ── LAYER 1: VERDICT BANNER ── */}
      <div className="flex items-start justify-between gap-2 mb-3">
        <div>
          <div className={`flex items-center gap-1.5 font-mono font-extrabold text-sm ${vc.cls}`}>
            {verdict === 'CONFIRMED_LONG' && <TrendingUp className="w-4 h-4" />}
            {verdict === 'CONFIRMED_SHORT' && <TrendingDown className="w-4 h-4" />}
            {verdict === 'CANDIDATE' && <Clock className="w-4 h-4" />}
            {verdict === 'INVALIDATED' && <ShieldAlert className="w-4 h-4" />}
            {verdict === 'NONE' && <HelpCircle className="w-4 h-4" />}
            {vc.label}
          </div>
          {vc.sub && (
            <p className="text-[11px] text-slate-400 mt-0.5 leading-snug">{vc.sub}</p>
          )}
        </div>
        <div className="flex flex-col items-end gap-1 shrink-0">
          <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-black/40 border border-white/10 uppercase">
            {timeframe}
          </span>
          {consensus?.ai_consensus && (
            <span className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded ${
              consensus.ai_consensus.confidence_score >= 70 ? 'bg-emerald-500/15 text-emerald-300'
                : consensus.ai_consensus.confidence_score >= 45 ? 'bg-amber-500/15 text-amber-300'
                  : 'bg-rose-500/15 text-rose-300'
            }`}>
              AI {consensus.ai_consensus.confidence_score}/100
            </span>
          )}
        </div>
      </div>

      {rrBelowMin && sizing && sizing.ok && (
        <div className="mb-3 flex items-center gap-1.5 rounded-lg bg-rose-950/50 border border-rose-500/40 px-2 py-1.5 text-[10px] font-semibold text-rose-300">
          <Ban className="w-3.5 h-3.5 shrink-0" />
          Potensi untung terlalu kecil dibanding risiko (1:{sizing.rrNeto.toFixed(1)}). Pertimbangan lewati sinyal ini.
        </div>
      )}

      {/* ── LAYER 2: TARGET HARGA ── */}
      {status === 'CONFIRMED' && confirmed && (
        <div className="mb-3">
          <div className="grid grid-cols-2 gap-1.5">
            <div className="col-span-2 bg-black/25 rounded-xl px-3 py-2">
              <div className="text-[9px] font-mono text-slate-500 uppercase tracking-wider mb-0.5 flex items-center gap-1">
                Zona Beli <Tooltip text="Range harga yang disarankan untuk membuka posisi. Harga dibekukan saat sinyal dikonfirmasi." />
              </div>
              <div className="text-sm font-mono font-bold text-sky-300">
                {formatPlanPrice(confirmed.plan.entryLow)} – {formatPlanPrice(confirmed.plan.entryHigh)}
              </div>
            </div>
            <div className="bg-black/25 rounded-xl px-3 py-2">
              <div className="text-[9px] font-mono text-slate-500 uppercase tracking-wider mb-0.5 flex items-center gap-1">
                Target Utama <Tooltip text="Ambil 50% untung di sini, lalu geser batas rugi ke harga beli." />
              </div>
              <div className="text-sm font-mono font-bold text-emerald-400">
                {formatPlanPrice(confirmed.plan.tp1)}
              </div>
            </div>
            <div className="bg-black/25 rounded-xl px-3 py-2">
              <div className="text-[9px] font-mono text-slate-500 uppercase tracking-wider mb-0.5 flex items-center gap-1">
                Target Akhir <Tooltip text="Tujuan akhir untuk sisa posisi setelah target utama tercapai." />
              </div>
              <div className="text-sm font-mono font-bold text-emerald-300">
                {formatPlanPrice(confirmed.plan.tp2)}
              </div>
            </div>
            <div className="bg-black/25 rounded-xl px-3 py-2">
              <div className="text-[9px] font-mono text-slate-500 uppercase tracking-wider mb-0.5 flex items-center gap-1">
                Batas Rugi <Tooltip text="Jika harga menyentuh level ini, tutup semua posisi. Kerugian sudah dibatasi." />
              </div>
              <div className="text-sm font-mono font-bold text-rose-400">
                {formatPlanPrice(confirmed.plan.stopLoss)}
              </div>
            </div>
            <div className="bg-black/25 rounded-xl px-3 py-2">
              <div className="text-[9px] font-mono text-slate-500 uppercase tracking-wider mb-0.5 flex items-center gap-1">
                Potensi : Rugi <Tooltip text="Perbandingan keuntungan vs kerugian. Makin besar, makin layak. Minimal 1:1.5." />
              </div>
              <div className="text-sm font-mono font-bold text-amber-300">
                1 : {confirmed.plan.riskReward.toFixed(1)}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── LAYER 3: UKURAN POSISI ── */}
      {status === 'CONFIRMED' && sizing && sizing.ok && (
        <div className="mb-3">
          <div className="bg-black/25 rounded-xl px-3 py-2.5 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono text-slate-400 flex items-center gap-1">
                Volume <Tooltip text="Ukuran posisi yang disarankan berdasarkan modal dan risiko profil Anda." />
              </span>
              <span className="text-sm font-mono font-extrabold text-white">
                {sizing.lots.toFixed(2)} <span className="text-[10px] font-normal text-slate-400">lot ({profile.accountType})</span>
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono text-slate-400 flex items-center gap-1">
                Rugi jika SL kena <Tooltip text="Kerugian pasti jika harga mencapai batas rugi. Sesuai % risiko profil." />
              </span>
              <span className="text-[11px] font-mono font-semibold text-rose-300">
                −{formatMoney(sizing.lossAtSl, profile)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono text-slate-400">Margin terpakai</span>
              <span className={`text-[11px] font-mono font-semibold ${sizing.marginUsagePct > profile.marginCapPct ? 'text-rose-400' : 'text-cyan-300'}`}>
                {formatMoney(sizing.marginUsed, profile)}
                <span className="text-slate-500 ml-1">({sizing.marginUsagePct.toFixed(0)}%)</span>
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono text-slate-400 flex items-center gap-1">
                Batas rugi hari ini <Tooltip text="Jika total kerugian hari ini melebihi angka ini, berhenti trading." />
              </span>
              <span className="text-[11px] font-mono font-semibold text-amber-300">
                {formatMoney(sizing.dailyStopAmount, profile)}
              </span>
            </div>
          </div>
          {sizing.warnings.map((w, i) => (
            <div key={i} className="mt-1.5 flex items-start gap-1.5 rounded-lg bg-rose-950/60 border border-rose-500/40 px-2 py-1.5 text-[10px] font-semibold text-rose-300">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.1" /> {w}
            </div>
          ))}
        </div>
      )}

      {status === 'CONFIRMED' && sizing && !sizing.ok && sizing.warnings[0] && (
        <div className="mb-3 px-2 py-1.5 text-[10px] font-mono text-slate-500">
          {sizing.warnings[0]}
        </div>
      )}

      {/* ── LAYER 4: ATURAN WAKTU ── */}
      {status === 'CONFIRMED' && confirmed && (
        <div className="mb-1 rounded-xl border border-blue-500/20 bg-blue-950/20 px-3 py-2">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[10px] font-mono font-bold text-blue-200 flex items-center gap-1">
              <Clock className="w-3.5 h-3.5" />
              Tahan maksimal {holdLabel}
            </span>
            {remainingMinutes !== null && (
              <span className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded ${
                remainingMinutes < 60 ? 'bg-amber-500/20 text-amber-300' : 'bg-blue-500/15 text-blue-300'
              }`}>
                sisa ~{formatCountdown(remainingMinutes)}
              </span>
            )}
          </div>
          {buyTimeStr && closeTimeStr && (
            <div className="flex items-center gap-3 mb-1.5 text-[10px] font-mono">
              <span className="text-emerald-300">
                Buka <span className="font-bold">{buyTimeStr}</span>
              </span>
              <span className="text-slate-600">→</span>
              <span className="text-rose-300">
                Tutup paling lambat <span className="font-bold">{closeTimeStr}</span>
              </span>
            </div>
          )}
          <div className="space-y-0.5 text-[10px] text-blue-200/80">
            <p>✓ Target utama tercapai → ambil setengah untung, geser batas rugi ke harga beli</p>
            <p>✗ Batas rugi tersentuh → tutup semua posisi</p>
            <p>⏰ Lewat {closeTimeStr} → tutup posisi pada harga sekarang</p>
          </div>
        </div>
      )}

      {status === 'CANDIDATE' && candidate && (
        <div className="mb-1 p-2.5 rounded-xl bg-amber-950/30 border border-amber-500/30 text-[11px] text-amber-200/90">
          <p className="mb-1">
            Arah <strong className={candidate.dir === 'LONG' ? 'text-emerald-300' : 'text-rose-300'}>{candidate.dir === 'LONG' ? 'naik' : 'turun'}</strong>
            {' '}terdeteksi — konfirmasi <strong className="text-amber-300">{candidate.streak}/3 sesi</strong>.
          </p>
          <p className="text-[10px] text-amber-300/70 flex items-start gap-1.5">
            <Ban className="w-3 h-3 shrink-0 mt-0.5" />
            Belum boleh buka posisi. Menunggu konfirmasi penuh agar tidak bolak-balik.
          </p>
          {keySignal && (
            <p className="mt-1.5 text-[10px] text-slate-400 italic">
              {KEY_SIGNAL_ID[keySignal] ?? keySignal}
            </p>
          )}
        </div>
      )}

      {status === 'INVALIDATED' && (
        <div className="mb-1 flex items-start gap-2 text-xs text-rose-200">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
          <div>
            <p className="font-semibold">Plan dibatalkan otomatis.</p>
            <p className="text-[11px] opacity-80 mt-0.5">
              {signal?.invalidated?.reason}. Jika masih ada posisi terbuka, segera tutup sesuai aturan.
            </p>
          </div>
        </div>
      )}

      {status === 'NONE' && !candidate && (
        <div className="mb-1 flex items-start gap-2 text-xs text-slate-400">
          <HelpCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <p>Menunggu sinyal dari mesin analisis. Sinyal muncul setelah ada konfirmasi yang cukup.</p>
        </div>
      )}

      {/* ── EXPANDABLE: MENGAPA SINYAL INI ── */}
      {status === 'CONFIRMED' && confirmed && confirmed.reasons.length > 0 && (
        <Collapsible
          title="Mengapa sinyal ini muncul?"
          icon={<CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />}
          open={reasonsOpen}
          onToggle={() => setReasonsOpen(!reasonsOpen)}
          count={confirmed.reasons.length}
        >
          <ul className="space-y-1">
            {confirmed.reasons.slice(0, 5).map((r, i) => (
              <li key={i} className="flex items-start gap-1.5 text-[10px] text-slate-300 leading-relaxed">
                <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0 mt-0.5" />
                {translateReason(r)}
              </li>
            ))}
          </ul>
        </Collapsible>
      )}

      {/* CANDIDATE: alasan kandidat */}
      {status === 'CANDIDATE' && signal?.context && (
        <Collapsible
          title="Faktor pendukung"
          icon={<BarChart3 className="w-3.5 h-3.5 text-amber-400" />}
          open={reasonsOpen}
          onToggle={() => setReasonsOpen(!reasonsOpen)}
          count={signal.context.factors.filter((f) => f.met).length}
        >
          <ul className="space-y-1">
            {signal.context.factors.filter((f) => f.met).slice(0, 5).map((f) => (
              <li key={f.id} className="flex items-start gap-1.5 text-[10px] text-slate-300 leading-relaxed">
                <CheckCircle2 className="w-3 h-3 text-amber-400 shrink-0 mt-0.5" />
                {f.label}
              </li>
            ))}
          </ul>
        </Collapsible>
      )}

      {/* ── EXPANDABLE: DETAIL ANALISIS ── */}
      {consensus?.ai_consensus && (
        <Collapsible
          title="Detail analisis AI"
          icon={<BrainCircuit className="w-3.5 h-3.5 text-trade-gold" />}
          open={detailsOpen}
          onToggle={() => setDetailsOpen(!detailsOpen)}
        >
          <div className="space-y-2">
            {/* Breakdown 3 agent */}
            {([
              { label: 'Teknikal (60%)', value: consensus.ai_consensus.breakdown.technical_score, bar: 'bg-trade-accent' },
              { label: 'Sentimen (25%)', value: consensus.ai_consensus.breakdown.sentiment_score, bar: 'bg-cyan-400' },
              { label: 'Risiko (15%)', value: consensus.ai_consensus.breakdown.risk_score, bar: 'bg-amber-400' },
            ] as const).map((a) => (
              <div key={a.label} className="flex items-center gap-2">
                <span className="text-[9px] font-mono text-slate-500 w-24 shrink-0">{a.label}</span>
                <div className="h-1.5 flex-1 rounded-full bg-black/40 overflow-hidden">
                  <div className={`h-full rounded-full ${a.bar}`} style={{ width: `${Math.min(100, a.value)}%` }} />
                </div>
                <span className="text-[9px] font-mono font-bold text-slate-300 w-6 text-right">{a.value}</span>
              </div>
            ))}
            {/* AI reasoning */}
            {consensus.ai_consensus.reasoning_bullet_points.length > 0 && (
              <div className="pt-1 border-t border-white/5">
                <ul className="space-y-0.5">
                  {consensus.ai_consensus.reasoning_bullet_points.map((r, i) => (
                    <li key={i} className="flex items-start gap-1.5 text-[9px] text-slate-400 leading-relaxed">
                      <CheckCircle2 className="w-2.5 h-2.5 text-trade-accent shrink-0 mt-0.5" /> {translateReason(r)}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </Collapsible>
      )}

      {/* ── EXPANDABLE: KONTEKS PASAR ── */}
      {signal?.context && (
        <Collapsible
          title="Konteks pasar"
          icon={<Target className="w-3.5 h-3.5 text-trade-gold" />}
          open={detailsOpen}
          onToggle={() => setDetailsOpen(!detailsOpen)}
          count={signal.context.factors.filter((f) => f.met).length}
        >
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className={`text-[10px] font-mono font-bold ${signal.context.total >= 65 ? 'text-emerald-400' : signal.context.total >= 45 ? 'text-amber-300' : 'text-rose-400'}`}>
                Skor {signal.context.total}/100
              </span>
              <span className="text-[9px] text-slate-500 font-mono">{signal.context.regime}</span>
            </div>
            <div className="h-1.5 rounded-full bg-black/40 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${signal.context.total >= 65 ? 'bg-emerald-500' : signal.context.total >= 45 ? 'bg-amber-400' : 'bg-rose-500'}`}
                style={{ width: `${Math.min(100, signal.context.total)}%` }}
              />
            </div>
            <div className="space-y-1">
              {signal.context.factors.map((f: ContextFactor) => (
                <div key={f.id} className="flex items-start gap-1.5 text-[10px]" title={f.detail}>
                  {f.met
                    ? <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0 mt-0.5" />
                    : <HelpCircle className="w-3 h-3 text-slate-600 shrink-0 mt-0.5" />}
                  <span className={f.met ? 'text-slate-300' : 'text-slate-500'}>
                    {f.label}
                    {f.earned > 0 && <span className="text-slate-600 font-mono ml-1">+{f.earned}</span>}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </Collapsible>
      )}

      {/* ── EXPANDABLE: RIWAYAT SINYAL ── */}
      {activeCode && (
        <Collapsible
          title="Riwayat sinyal"
          icon={<History className="w-3.5 h-3.5 text-trade-gold" />}
          open={logOpen}
          onToggle={() => setLogOpen(!logOpen)}
          count={symbolLog.length}
        >
          {winRate !== null && (
            <div className={`mb-2 inline-flex items-center gap-1 text-[10px] font-mono font-bold px-2 py-0.5 rounded ${
              winRate >= 50 ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/15 text-rose-300'
            }`}>
              Win rate: {winRate}%
            </div>
          )}
          <div className="space-y-1">
            {symbolLog.length > 0 ? (
              symbolLog.map((e) => (
                <div key={e.id} className="flex items-center justify-between text-[10px] font-mono bg-black/25 rounded px-2 py-1">
                  <span className={e.side === 'LONG' ? 'text-emerald-300' : 'text-rose-300'}>
                    {new Date(e.confirmedAtMs).toLocaleString(undefined, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })} {e.side}
                  </span>
                  <OutcomeBadge outcome={e.outcome} />
                </div>
              ))
            ) : (
              <p className="text-[10px] font-mono text-slate-500 px-1 py-1">
                Belum ada sinyal terekam — log terisi otomatis saat sinyal pertama terkonfirmasi.
              </p>
            )}
          </div>
        </Collapsible>
      )}

      {/* ── EXPANDABLE: PROFIL & KALKULATOR ── */}
      {status === 'CONFIRMED' && confirmed && (
        <Collapsible
          title="Ubah profil & kalkulator"
          icon={<Settings className="w-3.5 h-3.5 text-slate-400" />}
          open={settingsOpen}
          onToggle={() => setSettingsOpen(!settingsOpen)}
        >
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-2">
              {numInput('Modal', 'Total balance akun Anda.', profile.capital, (v) => updateProfile({ capital: v }), { min: 0, step: 10 })}
              {numInput('Risiko / posisi', 'Persentase modal yang siap hilang jika SL kena.', profile.riskPct, (v) => updateProfile({ riskPct: v }), { min: 0.1, max: 5, step: 0.1, suffix: '%' })}
              {numInput('Leverage', 'Leverage broker.', profile.leverage, (v) => updateProfile({ leverage: v }), { min: 1, step: 5, suffix: '×' })}
              {numInput('Time-stop', 'Masa berlaku sinyal dalam candle.', profile.defaultHoldCandles, (v) => updateProfile({ defaultHoldCandles: v }), { min: 3, max: 12, step: 1, suffix: 'candle' })}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-0.5">
                <span className="text-[9px] font-mono text-slate-500">Jenis akun</span>
                <select
                  value={profile.accountType}
                  onChange={(e) => updateProfile({ accountType: e.target.value as any })}
                  className="bg-black/30 border border-trade-border rounded-lg px-2 py-1 text-[11px] font-mono font-semibold text-white outline-none"
                >
                  <option value="STANDARD">Standard</option>
                  <option value="CENT">Cent</option>
                  <option value="MICRO">Micro</option>
                </select>
              </label>
              {numInput('Spread (point)', 'Asumsi biaya spread.', profile.spreadPoints, (v) => updateProfile({ spreadPoints: v }), { min: 0, step: 1 })}
            </div>
            {sizing && sizing.notes.map((n, i) => (
              <div key={i} className="text-[9px] text-slate-500 font-mono px-1">ℹ️ {n}</div>
            ))}
          </div>
        </Collapsible>
      )}

      {/* ── DISCLAIMER ── */}
      <p className="mt-3 pt-2 border-t border-white/5 text-[9px] text-slate-600 font-mono leading-relaxed text-center">
        Alat bantu analisis — bukan jaminan profit. Risiko maksimal 1–2% modal per posisi.
      </p>
    </div>
  );
};

const KEY_SIGNAL_ID: Record<string, string> = {
  'Bullish Divergence: RSI Oversold while MACD Histogram is expanding positively.':
    'Indikator harga sudah jenuh jual sementara momentum mulai berbalik naik.',
  'High probability bounce near EMA200 dynamic support.':
    'Peluang pantulan tinggi di sekitar garis tren jangka panjang.',
  'Overbought momentum exhaustion with Bearish MACD Crossover.':
    'Harga sudah terlalu tinggi dan momentum sudah berubah arah ke bawah.',
  'Strong upward trend alignment above EMA 20 & EMA 50 ribbons.':
    'Tren naik kuat — harga konsisten di atas garis tren pendek dan menengah.',
};

const OutcomeBadge: React.FC<{ outcome: LogEntry['outcome'] }> = ({ outcome }) => {
  const map: Record<string, { t: string; c: string }> = {
    OPEN: { t: 'Berlangsung', c: 'bg-blue-500/20 text-blue-300' },
    TP1_HIT: { t: 'Target 1 ✓', c: 'bg-emerald-500/20 text-emerald-300' },
    TP2_HIT: { t: 'Target 2 ✓✓', c: 'bg-emerald-500/30 text-emerald-200 font-bold' },
    SL_HIT: { t: 'Rugi ✗', c: 'bg-rose-500/20 text-rose-300' },
    EXPIRED: { t: 'Waktu habis', c: 'bg-slate-600/40 text-slate-300' },
  };
  const m = map[outcome] ?? map.OPEN;
  return <span className={`px-1.5 py-0.5 rounded ${m.c}`}>{m.t}</span>;
};
