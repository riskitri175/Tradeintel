// TradeIntel Smart Assistant — Floating Overlay Widget (REQ-3.1 / REQ-3.2)
// Shadow DOM terisolasi penuh (style & DOM tidak saling polusi dengan host).
// Vanilla TypeScript tanpa React agar bundle content script tetap ringan.

import type { ConsensusAnalysis } from '../../types';
import type { HostProfile } from '../hostDetector';
import { fillField, scanOrderForm } from '../autofill/strategies';
import type { ScannedForm } from '../autofill/strategies';

export interface WidgetCallbacks {
  fetchConsensus(): Promise<ConsensusAnalysis | null>;
  isWatched(): Promise<boolean>;
  /** Toggle watchlist; menerima konsensus untuk membekukan rules level. */
  toggleWatchlist(consensus: ConsensusAnalysis | null): Promise<boolean>;
  openDashboard(symbol: string): void;
}

const STYLES = `
:host { all: initial; }
* { box-sizing: border-box; margin: 0; padding: 0; font-family: ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; }
.ti-root { position: fixed; z-index: 2147483646; top: 84px; right: 18px; }
.ti-bubble {
  width: 46px; height: 46px; border-radius: 14px; border: 1px solid rgba(56,189,248,.45);
  background: linear-gradient(135deg,#0ea5e9,#d4a017); color:#fff; font-weight:800; font-size:14px;
  cursor: grab; display:flex; align-items:center; justify-content:center;
  box-shadow: 0 8px 28px rgba(2,8,23,.55); user-select:none; touch-action:none;
}
.ti-bubble:hover { filter: brightness(1.12); }
.ti-dot { position:absolute; top:-3px; right:-3px; width:11px; height:11px; border-radius:50%;
  background:#34d399; border:2px solid #0f172a; display:none; }
.ti-dot.sell { background:#fb7185; }
.panel {
  width: 292px; background: rgba(10,16,30,.97); border:1px solid rgba(51,65,85,.9);
  border-radius:16px; box-shadow:0 20px 50px rgba(0,0,0,.55); overflow:hidden; color:#e2e8f0;
}
.hd { display:flex; align-items:center; gap:8px; padding:10px 12px; background:rgba(15,23,42,.92);
  border-bottom:1px solid rgba(51,65,85,.7); cursor:grab; user-select:none; touch-action:none; }
.hd .logo { width:22px; height:22px; border-radius:7px; flex:none;
  background:linear-gradient(135deg,#0ea5e9,#d4a017); display:flex; align-items:center; justify-content:center;
  font-size:10px; font-weight:800; color:#fff; }
.hd .ttl { font-size:12px; font-weight:700; letter-spacing:.02em; }
.hd .sub { font-size:9px; color:#94a3b8; font-family:ui-monospace,monospace; }
.hd .x { margin-left:auto; background:rgba(148,163,184,.12); color:#94a3b8; border:0; width:22px; height:22px;
  border-radius:7px; cursor:pointer; font-size:12px; line-height:1; }
.hd .x:hover { color:#fff; background:rgba(148,163,184,.25); }
.body { padding:10px 12px 12px; }
.pxrow { display:flex; align-items:baseline; gap:8px; margin-bottom:8px; }
.px { font-size:19px; font-weight:800; font-family:ui-monospace,monospace; }
.chg { font-size:11px; font-weight:700; font-family:ui-monospace,monospace; }
.up { color:#34d399; } .dn { color:#fb7185; }
.badge-row { display:flex; align-items:center; gap:8px; margin-bottom:8px; }
.badge { font-size:10px; font-weight:800; padding:4px 8px; border-radius:8px; letter-spacing:.04em;
  font-family:ui-monospace,monospace; }
.b-buy { background:rgba(52,211,153,.18); color:#6ee7b7; }
.b-sbuy { background:#10b981; color:#052e21; }
.b-sell { background:rgba(251,113,133,.18); color:#fda4af; }
.b-ssell { background:#f43f5e; color:#fff; }
.b-neutral { background:rgba(100,116,139,.3); color:#cbd5e1; }
.conf { flex:1; }
.conf .bar { height:5px; border-radius:99px; background:rgba(2,6,23,.8); overflow:hidden; }
.conf .fill { height:100%; border-radius:99px; background:linear-gradient(90deg,#38bdf8,#34d399); transition:width .5s ease; }
.conf .num { font-size:9px; color:#94a3b8; text-align:right; margin-top:2px; font-family:ui-monospace,monospace; }
.lvls { display:grid; grid-template-columns:1fr 1fr; gap:4px 8px; margin-bottom:8px; }
.lvl { display:flex; justify-content:space-between; align-items:center; background:rgba(2,6,23,.5);
  border-radius:8px; padding:4px 8px; font-size:10px; font-family:ui-monospace,monospace; }
.lvl span.k { color:#94a3b8; } .lvl span.v { font-weight:700; }
.v-entry { color:#7dd3fc; } .v-tp { color:#4ade80; } .v-sl { color:#fb7185; } .v-rr { color:#facc15; }
.reasons { margin-bottom:9px; }
.reasons li { list-style:none; font-size:9.5px; color:#94a3b8; line-height:1.45; padding-left:12px; position:relative; }
.reasons li:before { content:''; position:absolute; left:2px; top:5px; width:4px; height:4px; border-radius:50%; background:#38bdf8; }
.btns { display:flex; gap:6px; }
.bt { flex:1; border:1px solid rgba(51,65,85,.9); background:rgba(15,23,42,.8); color:#cbd5e1;
  border-radius:10px; padding:7px 4px; font-size:10px; font-weight:700; cursor:pointer; }
.bt:hover { border-color:#38bdf8; color:#fff; }
.bt.primary { background:linear-gradient(135deg,#0284c7,#0891b2); color:#fff; border-color:transparent; }
.bt.primary:hover { filter:brightness(1.15); }
.bt.watched { border-color:#d4a017; color:#fde047; }
.empty { font-size:11px; color:#94a3b8; line-height:1.5; padding:6px 0 10px; }
.spin { display:inline-block; width:11px; height:11px; border:2px solid rgba(148,163,184,.35);
  border-top-color:#38bdf8; border-radius:50%; animation:tis .8s linear infinite; vertical-align:-2px; }
@keyframes tis { to { transform:rotate(360deg); } }

.modal { position:fixed; inset:0; z-index:2147483647; background:rgba(2,6,23,.66);
  display:flex; align-items:center; justify-content:center; }
.mcard { width:320px; background:#0d1526; border:1px solid rgba(51,65,85,.95); border-radius:16px;
  box-shadow:0 24px 60px rgba(0,0,0,.6); overflow:hidden; color:#e2e8f0; }
.mhd { padding:11px 14px; font-size:12px; font-weight:800; border-bottom:1px solid rgba(51,65,85,.75);
  background:rgba(15,23,42,.9); display:flex; align-items:center; gap:8px; }
.mbody { padding:12px 14px; max-height:300px; overflow:auto; }
.mrow { display:flex; justify-content:space-between; gap:10px; padding:6px 9px; border-radius:9px;
  background:rgba(2,6,23,.55); margin-bottom:5px; font-size:11px; font-family:ui-monospace,monospace; }
.mrow .k { color:#94a3b8; } .mrow .v { font-weight:700; color:#7dd3fc; }
.mnote { font-size:9.5px; color:#f59e0b; line-height:1.45; margin:4px 0 2px; }
.mfoot { display:flex; gap:8px; padding:0 14px 13px; }
.mfoot .bt { padding:8px; }
.toasts { position:fixed; z-index:2147483647; bottom:18px; right:18px; display:flex; flex-direction:column; gap:7px; }
.toast { min-width:210px; max-width:330px; background:rgba(10,16,30,.98); border:1px solid rgba(51,65,85,.95);
  border-left:3px solid #38bdf8; border-radius:12px; padding:9px 12px; color:#e2e8f0;
  font-size:11px; line-height:1.45; box-shadow:0 12px 32px rgba(0,0,0,.5);
  opacity:0; transform:translateY(6px); transition:all .25s ease; }
.toast.show { opacity:1; transform:none; }
.toast.ok { border-left-color:#34d399; } .toast.err { border-left-color:#fb7185; }
.hidden { display:none !important; }
`;

function fmtPrice(v?: number | null): string {
  if (typeof v !== 'number' || !Number.isFinite(v)) return '-';
  if (Math.abs(v) >= 10000) return Math.round(v).toLocaleString('en-US');
  if (Math.abs(v) >= 100) return v.toFixed(2);
  return v.toPrecision(4).replace(/0+$/, '').replace(/\.$/, '');
}

function badgeClass(action: string): string {
  if (action === 'STRONG_BUY') return 'badge b-sbuy';
  if (action.includes('BUY')) return 'badge b-buy';
  if (action === 'STRONG_SELL') return 'badge b-ssell';
  if (action.includes('SELL')) return 'badge b-sell';
  return 'badge b-neutral';
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export interface AssistantController {
  setConsensus(c: ConsensusAnalysis | null): void;
  setWatched(w: boolean): void;
  destroy(): void;
}

export function mountAssistantWidget(host: HostProfile, cbs: WidgetCallbacks): AssistantController {
  const mountPoint = document.createElement('div');
  mountPoint.id = 'tradeintel-assistant-root';
  const root = mountPoint.attachShadow({ mode: 'open' });
  const styleEl = document.createElement('style');
  styleEl.textContent = STYLES;
  root.appendChild(styleEl);

  root.innerHTML = `
    <div class="ti-root">
      <button class="ti-bubble" part="bubble">TI<span class="ti-dot"></span></button>
      <div class="panel hidden">
        <div class="hd">
          <div class="logo">TI</div>
          <div><div class="ttl">Smart Assistant</div><div class="sub js-host"></div></div>
          <button class="x js-close" title="Tutup panel">✕</button>
        </div>
        <div class="body">
          <div class="pxrow"><span class="px js-price">—</span><span class="chg js-chg"></span></div>
          <div class="js-consensus"></div>
          <div class="btns">
            <button class="bt primary js-fill">⚡ Auto Fill</button>
            <button class="bt js-watch">☆ Watch</button>
            <button class="bt js-dash">↗ Dashboard</button>
          </div>
        </div>
      </div>
    </div>
    <div class="toasts"></div>
    <div class="modal hidden">
      <div class="mcard">
        <div class="mhd">🧾 Pratinjau Isi Order</div>
        <div class="mbody js-mbody"></div>
        <div class="mfoot">
          <button class="bt js-mcancel">Batal</button>
          <button class="bt primary js-mapply">Konfirmasi Isi</button>
        </div>
      </div>
    </div>
  `;
  document.documentElement.appendChild(mountPoint);

  const $ = <T extends HTMLElement>(sel: string): T => {
    const el = root.querySelector(sel);
    if (!el) throw new Error('widget missing ' + sel);
    return el as T;
  };

  const bubble = $<HTMLButtonElement>('.ti-bubble');
  const dot = $<HTMLSpanElement>('.ti-dot');
  const panel = $<HTMLDivElement>('.panel');
  const hostLabel = $<HTMLDivElement>('.js-host');
  const priceEl = $<HTMLSpanElement>('.js-price');
  const chgEl = $<HTMLSpanElement>('.js-chg');
  const consBox = $<HTMLDivElement>('.js-consensus');
  const watchBtn = $<HTMLButtonElement>('.js-watch');
  const modal = $<HTMLDivElement>('.modal');
  const modalBody = $<HTMLDivElement>('.js-mbody');

  hostLabel.textContent = `${host.name} · memuat…`;
  let currentSymbol = '';
  let consensus: ConsensusAnalysis | null = null;
  let watched = false;
  let loading = false;

  // ── Toast ──────────────────────────────────────────────────────────────────
  function toast(msg: string, kind: '' | 'ok' | 'err' = ''): void {
    const t = document.createElement('div');
    t.className = `toast ${kind}`;
    t.textContent = msg;
    $<HTMLDivElement>('.toasts').appendChild(t);
    requestAnimationFrame(() => t.classList.add('show'));
    setTimeout(() => {
      t.classList.remove('show');
      setTimeout(() => t.remove(), 300);
    }, 4200);
  }

  // ── Render konsensus ───────────────────────────────────────────────────────
  function renderConsensus(): void {
    if (!consensus || !consensus.ai_consensus) {
      consBox.innerHTML =
        '<p class="empty">Tidak ada data konsensus untuk simbol ini.<br/>Pastikan MCP Server lokal aktif.</p>';
      return;
    }
    const ai = consensus.ai_consensus;
    const [el, eh] = ai.trade_parameters.entry_zone;
    const reasons = ai.reasoning_bullet_points.slice(0, 3);
    const symbolName = esc(consensus.asset_info?.name || currentSymbol);

    consBox.innerHTML = `
      <div class="badge-row">
        <span class="${badgeClass(ai.action)}">${esc(ai.action.replace(/_/g, ' '))}</span>
        <div class="conf">
          <div class="bar"><div class="fill" style="width:${Math.min(100, ai.confidence_score)}%"></div></div>
          <div class="num">Confidence ${ai.confidence_score}/100</div>
        </div>
      </div>
      <div class="lvls">
        <div class="lvl"><span class="k">Entry</span><span class="v v-entry">${fmtPrice(el)}–${fmtPrice(eh)}</span></div>
        <div class="lvl"><span class="k">R:R</span><span class="v v-rr">1:${ai.trade_parameters.risk_reward_ratio.toFixed(1)}</span></div>
        <div class="lvl"><span class="k">TP1</span><span class="v v-tp">${fmtPrice(ai.trade_parameters.take_profit_1)}</span></div>
        <div class="lvl"><span class="k">TP2</span><span class="v v-tp">${fmtPrice(ai.trade_parameters.take_profit_2)}</span></div>
        <div class="lvl"><span class="k">Stop Loss</span><span class="v v-sl">${fmtPrice(ai.trade_parameters.stop_loss)}</span></div>
        <div class="lvl"><span class="k">RSI</span><span class="v">${consensus.indicators_summary ? consensus.indicators_summary.rsi_14.toFixed(0) : '-'}</span></div>
      </div>
      ${reasons.length ? `<ul class="reasons">${reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>` : ''}
    `;
    // Simpan nama simbol di header subtitle
    if (currentSymbol) hostLabel.textContent = `${host.name} · ${symbolName}`.slice(0, 40);
  }

  function renderPrice(): void {
    const info = consensus?.asset_info;
    if (!info) return;
    priceEl.textContent = fmtPrice(info.current_price);
    const pct = info.change_percent_24h;
    chgEl.textContent = `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`;
    chgEl.className = `chg ${pct >= 0 ? 'up' : 'dn'}`;
  }

  async function refresh(showSpin = true): Promise<void> {
    if (loading) return;
    loading = true;
    if (showSpin && !currentSymbol) hostLabel.textContent = `${host.name} · memuat…`;
    try {
      const c = await cbs.fetchConsensus();
      if (c) {
        consensus = c;
        currentSymbol = c.asset_info?.symbol || currentSymbol;
        renderPrice();
        renderConsensus();
        const act = c.ai_consensus.action;
        dot.className = 'ti-dot' + (act.includes('SELL') ? ' sell' : '');
        dot.style.display = act.includes('STRONG') ? 'block' : 'none';
      } else if (!consensus) {
        renderConsensus();
      }
    } finally {
      loading = false;
    }
  }

  // ── Watchlist ──────────────────────────────────────────────────────────────
  function renderWatchBtn(): void {
    watchBtn.textContent = watched ? '★ Watching' : '☆ Watch';
    watchBtn.classList.toggle('watched', watched);
  }

  watchBtn.addEventListener('click', async () => {
    watchBtn.disabled = true;
    try {
      watched = await cbs.toggleWatchlist(consensus);
      renderWatchBtn();
      toast(watched ? `${currentSymbol} ditambahkan ke watchlist alert.` : `${currentSymbol} dihapus dari watchlist.`, watched ? 'ok' : '');
    } catch {
      toast('Gagal mengubah watchlist.', 'err');
    } finally {
      watchBtn.disabled = false;
    }
  });

  // ── Drag (bubble & header panel) ───────────────────────────────────────────
  const tiRoot = $<HTMLDivElement>('.ti-root');
  let dragTarget: HTMLElement | null = null;
  let dragStart: { x: number; y: number; ox: number; oy: number } | null = null;
  let moved = false;

  function startDrag(target: HTMLElement, e: PointerEvent): void {
    const r = tiRoot.getBoundingClientRect();
    dragTarget = target;
    moved = false;
    dragStart = { x: e.clientX, y: e.clientY, ox: r.left, oy: r.top };
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
  }

  function onMove(e: PointerEvent): void {
    if (!dragTarget || !dragStart) return;
    const dx = e.clientX - dragStart.x;
    const dy = e.clientY - dragStart.y;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) moved = true;
    const maxX = window.innerWidth - tiRoot.offsetWidth - 8;
    const maxY = window.innerHeight - tiRoot.offsetHeight - 8;
    tiRoot.style.left = Math.max(8, Math.min(maxX, dragStart.ox + dx)) + 'px';
    tiRoot.style.top = Math.max(8, Math.min(maxY, dragStart.oy + dy)) + 'px';
    tiRoot.style.right = 'auto';
  }

  function endDrag(): void {
    dragTarget = null;
    dragStart = null;
  }

  bubble.addEventListener('pointerdown', (e) => startDrag(bubble, e));
  $<HTMLDivElement>('.hd').addEventListener('pointerdown', (e) => {
    if ((e.target as HTMLElement).closest('.x')) return;
    startDrag($<HTMLDivElement>('.hd'), e);
  });
  root.addEventListener('pointermove', onMove as EventListener);
  root.addEventListener('pointerup', endDrag as EventListener);

  // ── Expand / collapse ──────────────────────────────────────────────────────
  bubble.addEventListener('click', () => {
    if (moved) return;
    panel.classList.remove('hidden');
    bubble.classList.add('hidden');
    refresh(false);
  });
  $<HTMLButtonElement>('.js-close').addEventListener('click', (e) => {
    e.stopPropagation();
    panel.classList.add('hidden');
    bubble.classList.remove('hidden');
  });
  $<HTMLButtonElement>('.js-dash').addEventListener('click', () => cbs.openDashboard(currentSymbol));

  // ── Auto Fill (preview-first) ──────────────────────────────────────────────
  let pendingFill: { form: ScannedForm; limitPrice: number } | null = null;

  $<HTMLButtonElement>('.js-fill').addEventListener('click', () => {
    if (!consensus?.ai_consensus) {
      toast('Belum ada rencana trade untuk diisi.', 'err');
      return;
    }
    if (!host.supportsAutofill) {
      toast(`Auto fill tidak tersedia di ${host.name} — gunakan overlay sebagai panduan level.`, 'err');
      return;
    }
    const form = scanOrderForm(host.id);
    const [el, eh] = consensus.ai_consensus.trade_parameters.entry_zone;
    const limitPrice = Number(((el + eh) / 2).toFixed(Math.abs(el) >= 1000 ? 0 : 2));

    if (!form.price) {
      toast('Form order tidak ditemukan. Buka panel order dulu, lalu ulangi.' + (form.notes[0] ? ` (${form.notes[0]})` : ''), 'err');
      return;
    }

    pendingFill = { form, limitPrice };
    const rows: string[] = [];
    rows.push(`<div class="mrow"><span class="k">Harga Limit (Entry Mid)</span><span class="v">${fmtPrice(limitPrice)}</span></div>`);
    rows.push(
      form.qty
        ? `<div class="mrow"><span class="k">Jumlah/Lot</span><span class="v" style="color:#94a3b8">tidak diubah (isi manual)</span></div>`
        : ''
    );
    for (const n of form.notes.slice(0, 3)) {
      rows.push(`<p class="mnote">⚠ ${esc(n)}</p>`);
    }
    rows.push(`<p class="mnote" style="color:#94a3b8">TradeIntel hanya MENGISI form — order tidak dikirim otomatis.</p>`);
    modalBody.innerHTML = rows.join('');
    modal.classList.remove('hidden');
  });

  $<HTMLButtonElement>('.js-mcancel').addEventListener('click', () => {
    modal.classList.add('hidden');
    pendingFill = null;
  });

  $<HTMLButtonElement>('.js-mapply').addEventListener('click', () => {
    if (!pendingFill) return;
    const ok = fillField(pendingFill.form.price!, pendingFill.limitPrice);
    modal.classList.add('hidden');
    toast(
      ok
        ? `Harga limit ${fmtPrice(pendingFill.limitPrice)} terisi — periksa & kirim order secara manual.`
        : 'Gagal mengisi form — struktur halaman mungkin berubah.',
      ok ? 'ok' : 'err'
    );
    pendingFill = null;
  });

  // ── Init ───────────────────────────────────────────────────────────────────
  cbs.isWatched().then((w) => {
    watched = w;
    renderWatchBtn();
  }).catch(() => renderWatchBtn());
  void refresh(true);
  const pollTimer = window.setInterval(() => {
    if (!panel.classList.contains('hidden')) void refresh(false);
  }, 30000);

  return {
    setConsensus(c) {
      consensus = c;
      if (c?.asset_info) {
        currentSymbol = c.asset_info.symbol;
        renderPrice();
      }
      renderConsensus();
    },
    setWatched(w) {
      watched = w;
      renderWatchBtn();
    },
    destroy() {
      window.clearInterval(pollTimer);
      mountPoint.remove();
    },
  };
}
