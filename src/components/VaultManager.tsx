import React, { useState, useEffect, useCallback } from 'react';
import {
  isVaultInitialized,
  initVault,
  unlockVault,
  addVaultEntry,
  loadVaultEntries,
  decryptVaultApiKey,
  removeVaultEntry,
  resetVault,
} from '../lib/vault';
import type { VaultEntry, VaultServiceId } from '../types';
import { Lock, Unlock, Key, Plus, Trash2, Eye, EyeOff, Shield } from 'lucide-react';

const SERVICE_META: Record<VaultServiceId, { label: string; placeholder: string }> = {
  tradingview: { label: 'TradingView', placeholder: 'tv_xxxxxxxxxxxxxxxxxxxx' },
  llm: { label: 'LLM API Key', placeholder: 'sk-...' },
  custom: { label: 'Custom Service', placeholder: 'your-api-key' },
};

interface Props {
  className?: string;
}

export const VaultManager: React.FC<Props> = ({ className = '' }) => {
  const [initialized, setInitialized] = useState(false);
  const [locked, setLocked] = useState(true);
  const [password, setPassword] = useState('');
  const [entries, setEntries] = useState<VaultEntry[]>([]);
  const [decryptedKeys, setDecryptedKeys] = useState<Record<string, string>>({});
  const [showKey, setShowKey] = useState<Record<string, boolean>>({});

  // Tambah form
  const [addOpen, setAddOpen] = useState(false);
  const [addService, setAddService] = useState<VaultServiceId>('tradingview');
  const [addLabel, setAddLabel] = useState('');
  const [addKey, setAddKey] = useState('');

  // Status
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);

  useEffect(() => {
    void (async () => {
      const init = await isVaultInitialized();
      setInitialized(init);
      if (!init) setLocked(true);
    })();
  }, []);

  const flash = useCallback((text: string, ok: boolean) => {
    setMsg({ text, ok });
    setTimeout(() => setMsg(null), 3500);
  }, []);

  const handleInit = async () => {
    if (password.length < 6) { flash('Password minimal 6 karakter', false); return; }
    await initVault(password);
    setInitialized(true);
    setLocked(false);
    flash('Vault berhasil dibuat & terenkripsi AES-GCM-256', true);
  };

  const handleUnlock = async () => {
    const ok = await unlockVault(password);
    if (!ok) { flash('Password salah', false); return; }
    setLocked(false);
    const list = await loadVaultEntries();
    setEntries(list);
    flash('Vault terbuka', true);
  };

  const handleLock = () => {
    setLocked(true);
    setPassword('');
    setEntries([]);
    setDecryptedKeys({});
    setShowKey({});
    setAddOpen(false);
  };

  const handleAdd = async () => {
    if (!addLabel.trim() || !addKey.trim()) { flash('Label dan API Key wajib diisi', false); return; }
    const entry = await addVaultEntry(password, addService, addLabel.trim(), addKey.trim());
    if (!entry) { flash('Gagal menyimpan entry', false); return; }
    setEntries((prev) => [...prev, entry]);
    setAddOpen(false);
    setAddLabel('');
    setAddKey('');
    flash('API Key tersimpan terenkripsi', true);
  };

  const handleDecrypt = async (entry: VaultEntry) => {
    if (decryptedKeys[entry.id]) {
      setDecryptedKeys((prev) => { const n = { ...prev }; delete n[entry.id]; return n; });
      setShowKey((prev) => { const n = { ...prev }; delete n[entry.id]; return n; });
      return;
    }
    const key = await decryptVaultApiKey(password, entry);
    if (!key) { flash('Gagal mendekripsi — password mungkin salah', false); return; }
    setDecryptedKeys((prev) => ({ ...prev, [entry.id]: key }));
    setShowKey((prev) => ({ ...prev, [entry.id]: false }));
  };

  const handleToggleShow = (id: string) => {
    setShowKey((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleRemove = async (id: string) => {
    await removeVaultEntry(id);
    setEntries((prev) => prev.filter((e) => e.id !== id));
    setDecryptedKeys((prev) => { const n = { ...prev }; delete n[id]; return n; });
    flash('Entry dihapus', true);
  };

  const handleReset = async () => {
    if (!confirm('Reset vault? Semua API key terenkripsi akan hilang permanen.')) return;
    await resetVault();
    setInitialized(false);
    setLocked(true);
    setPassword('');
    setEntries([]);
    setDecryptedKeys({});
    flash('Vault direset', true);
  };

  // ── Render ─────────────────────────────────────────────────────────────────

  if (!initialized || locked) {
    return (
      <div className={`bg-trade-card border border-trade-border rounded-2xl p-6 shadow-xl ${className}`}>
        <div className="flex items-center space-x-2 text-sm font-bold text-white mb-4">
          <Lock className="w-5 h-5 text-cyan-400" />
          <span>Encrypted Security Vault (Phase 4)</span>
        </div>

        <p className="text-xs text-slate-400 mb-4 leading-relaxed">
          API Key disimpan dengan enkripsi <strong>AES-GCM 256-bit</strong> (PBKDF2 310k iterasi).
          Seluruh data hanya tersimpan di perangkat — zero external storage.
        </p>

        <div className="space-y-3">
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={initialized ? 'Masukkan master password...' : 'Buat master password (min 6 karakter)...'}
            onKeyDown={(e) => { if (e.key === 'Enter') initialized ? handleUnlock() : handleInit(); }}
            className="w-full px-4 py-2.5 rounded-xl bg-trade-surface border border-trade-border text-white text-xs placeholder-slate-500 focus:outline-none focus:border-cyan-500/50"
          />

          {initialized ? (
            <button
              onClick={() => void handleUnlock()}
              className="w-full py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold transition-all"
            >
              Buka Vault
            </button>
          ) : (
            <button
              onClick={() => void handleInit()}
              className="w-full py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold transition-all"
            >
              Buat Vault Baru
            </button>
          )}
        </div>

        {msg && (
          <div className={`mt-3 p-2.5 rounded-xl text-[11px] text-center ${msg.ok ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/15 text-rose-300'}`}>
            {msg.text}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={`bg-trade-card border border-trade-border rounded-2xl p-6 shadow-xl ${className}`}>
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center space-x-2 text-sm font-bold text-white">
          <Unlock className="w-5 h-5 text-emerald-400" />
          <span>Vault — {entries.length} API Key</span>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={handleLock}
            className="p-1.5 rounded-lg border border-trade-border hover:border-cyan-500 text-slate-400 hover:text-cyan-400 transition-all"
            title="Kunci vault"
          >
            <Lock className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => void handleReset()}
            className="p-1.5 rounded-lg border border-trade-border hover:border-rose-500 text-slate-400 hover:text-rose-400 transition-all"
            title="Reset vault (hapus semua)"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <p className="text-xs text-slate-400 mb-4 leading-relaxed">
        Simpan API Key untuk TradingView, LLM, atau layanan lain. Key didekripsi hanya saat Anda aktif menggunakan fitur ini.
      </p>

      {/* Entry list */}
      <div className="space-y-2 mb-4">
        {entries.length === 0 && (
          <div className="p-4 rounded-xl border border-dashed border-trade-border text-center text-xs text-slate-500">
            Belum ada API Key tersimpan. Klik + untuk menambah.
          </div>
        )}
        {entries.map((it) => {
          const meta = SERVICE_META[it.service];
          const dec = decryptedKeys[it.id];
          const visible = showKey[it.id];
          return (
            <div key={it.id} className="p-3 rounded-xl bg-trade-surface/60 border border-trade-border">
              <div className="flex items-center justify-between mb-1.5">
                <div className="flex items-center gap-1.5">
                  <Key className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                  <span className="text-xs font-semibold text-white">{it.label}</span>
                  <span className="text-[8px] px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 font-mono">
                    {meta.label}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => void handleDecrypt(it)}
                    className="p-1 rounded-lg border border-trade-border hover:border-cyan-500 text-slate-400 hover:text-cyan-400 transition-all"
                    title={dec ? 'Sembunyikan key' : 'Dekripsi & tampilkan key'}
                  >
                    <Shield className="w-3 h-3" />
                  </button>
                  <button
                    onClick={() => void handleRemove(it.id)}
                    className="p-1 rounded-lg border border-trade-border hover:border-rose-500 text-slate-400 hover:text-rose-400 transition-all"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
              {dec && (
                <div className="flex items-center gap-2 mt-1.5">
                  <code className="flex-1 text-[10px] font-mono text-slate-300 bg-trade-card rounded-lg px-2.5 py-1.5 truncate">
                    {visible ? dec : '••••••••' + dec.slice(-6)}
                  </code>
                  <button
                    onClick={() => handleToggleShow(it.id)}
                    className="text-slate-400 hover:text-white transition-colors"
                  >
                    {visible ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Add new */}
      {addOpen ? (
        <div className="p-4 rounded-xl bg-trade-surface/60 border border-cyan-500/30 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-white">Tambah API Key</span>
            <button onClick={() => setAddOpen(false)} className="text-slate-400 hover:text-white text-xs">✕</button>
          </div>
          <select
            value={addService}
            onChange={(e) => setAddService(e.target.value as VaultServiceId)}
            className="w-full px-3 py-2 rounded-lg bg-trade-card border border-trade-border text-white text-xs"
          >
            {Object.entries(SERVICE_META).map(([k, v]) => (
              <option key={k} value={k}>{v.label}</option>
            ))}
          </select>
          <input
            value={addLabel}
            onChange={(e) => setAddLabel(e.target.value)}
            placeholder="Label (misal: TV Pro)"
            className="w-full px-3 py-2 rounded-lg bg-trade-card border border-trade-border text-white text-xs placeholder-slate-500 focus:outline-none focus:border-cyan-500/50"
          />
          <input
            value={addKey}
            onChange={(e) => setAddKey(e.target.value)}
            placeholder={SERVICE_META[addService].placeholder}
            className="w-full px-3 py-2 rounded-lg bg-trade-card border border-trade-border text-white text-xs font-mono placeholder-slate-500 focus:outline-none focus:border-cyan-500/50"
          />
          <button
            onClick={() => void handleAdd()}
            className="w-full py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold transition-all"
          >
            Simpan Terenkripsi
          </button>
        </div>
      ) : (
        <button
          onClick={() => setAddOpen(true)}
          className="w-full py-2.5 rounded-xl border border-dashed border-cyan-500/30 text-cyan-400 text-xs font-semibold hover:border-cyan-500/60 hover:bg-cyan-500/5 transition-all flex items-center justify-center gap-1.5"
        >
          <Plus className="w-3.5 h-3.5" />
          Tambah API Key
        </button>
      )}

      {msg && (
        <div className={`mt-3 p-2.5 rounded-xl text-[11px] text-center ${msg.ok ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/15 text-rose-300'}`}>
          {msg.text}
        </div>
      )}
    </div>
  );
};
