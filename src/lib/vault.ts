/**
 * Encrypted Security Vault (REQ-4.3)
 * AES-GCM 256-bit via Web Crypto API + PBKDF2 key derivation.
 * Seluruh data tersimpan di chrome.storage.local dalam bentuk terenkripsi.
 * Zero external storage — strictly local.
 */

import type { VaultEntry, VaultServiceId } from '../types';

const VAULT_ENTRIES_KEY = 'tradeintel_vault_entries';
const VAULT_SALT_KEY = 'tradeintel_vault_salt';
const VAULT_VERIFY_KEY = 'tradeintel_vault_verify';
const PBKDF2_ITERATIONS = 310_000;

// ── Helpers ──────────────────────────────────────────────────────────────────

function b64encode(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function b64decode(b64: string): ArrayBuffer {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

// ── Storage (chrome.storage.local) ──────────────────────────────────────────

async function vaultGet<T>(key: string): Promise<T | undefined> {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const res = await chrome.storage.local.get(key);
      return res[key] as T | undefined;
    }
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : undefined;
  } catch {
    return undefined;
  }
}

async function vaultSet(key: string, value: unknown): Promise<void> {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await chrome.storage.local.set({ [key]: value });
    } else {
      window.localStorage.setItem(key, JSON.stringify(value));
    }
  } catch {}
}

// ── Key Derivation (PBKDF2 → AES-GCM-256) ──────────────────────────────────

async function deriveKey(password: string, salt: ArrayBuffer): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

// ── Encrypt / Decrypt ───────────────────────────────────────────────────────

async function encryptString(plaintext: string, key: CryptoKey): Promise<{ iv: string; ct: string }> {
  const enc = new TextEncoder();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(plaintext));
  return { iv: b64encode(iv.buffer), ct: b64encode(ct) };
}

async function decryptString(ivB64: string, ctB64: string, key: CryptoKey): Promise<string> {
  const iv = new Uint8Array(b64decode(ivB64));
  const ct = b64decode(ctB64);
  const dec = new TextDecoder();
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct);
  return dec.decode(plain);
}

// ── Public API ──────────────────────────────────────────────────────────────

/** Inisialisasi vault: set salt + verifikasi password. */
export async function initVault(password: string): Promise<boolean> {
  const salt = crypto.getRandomValues(new Uint8Array(16)).buffer;
  const key = await deriveKey(password, salt);
  const verify = await encryptString('tradeintel_vault_ok', key);
  await vaultSet(VAULT_SALT_KEY, b64encode(salt));
  await vaultSet(VAULT_VERIFY_KEY, verify);
  await vaultSet(VAULT_ENTRIES_KEY, []);
  return true;
}

/** Buka vault dengan password. Mengembalikan true jika password benar. */
export async function unlockVault(password: string): Promise<boolean> {
  const saltB64 = await vaultGet<string>(VAULT_SALT_KEY);
  const verify = await vaultGet<{ iv: string; ct: string }>(VAULT_VERIFY_KEY);
  if (!saltB64 || !verify) return false;
  try {
    const key = await deriveKey(password, b64decode(saltB64));
    const result = await decryptString(verify.iv, verify.ct, key);
    return result === 'tradeintel_vault_ok';
  } catch {
    return false;
  }
}

/** Cek apakah vault sudah diinisialisasi (ada salt tersimpan). */
export async function isVaultInitialized(): Promise<boolean> {
  const salt = await vaultGet<string>(VAULT_SALT_KEY);
  return !!salt;
}

/** Tambah entry ke vault (api key terenkripsi). */
export async function addVaultEntry(
  password: string,
  service: VaultServiceId,
  label: string,
  apiKey: string,
): Promise<VaultEntry | null> {
  const saltB64 = await vaultGet<string>(VAULT_SALT_KEY);
  if (!saltB64) return null;
  const key = await deriveKey(password, b64decode(saltB64));
  const enc = await encryptString(apiKey, key);
  const entry: VaultEntry = {
    id: `${service}-${Date.now()}`,
    service,
    label,
    apiKey: JSON.stringify(enc), // stored encrypted
    createdAtMs: Date.now(),
  };
  const entries = await loadVaultEntries();
  entries.push(entry);
  await vaultSet(VAULT_ENTRIES_KEY, entries);
  return entry;
}

/** Ambil semua entries (terenkripsi — perlu decrypt per-entry). */
export async function loadVaultEntries(): Promise<VaultEntry[]> {
  const list = await vaultGet<VaultEntry[]>(VAULT_ENTRIES_KEY);
  return Array.isArray(list) ? list : [];
}

/** Dekripsi API key dari entry. */
export async function decryptVaultApiKey(password: string, entry: VaultEntry): Promise<string | null> {
  const saltB64 = await vaultGet<string>(VAULT_SALT_KEY);
  if (!saltB64) return null;
  try {
    const key = await deriveKey(password, b64decode(saltB64));
    const enc = JSON.parse(entry.apiKey) as { iv: string; ct: string };
    return await decryptString(enc.iv, enc.ct, key);
  } catch {
    return null;
  }
}

/** Hapus entry dari vault. */
export async function removeVaultEntry(id: string): Promise<boolean> {
  const entries = await loadVaultEntries();
  const filtered = entries.filter((e) => e.id !== id);
  if (filtered.length === entries.length) return false;
  await vaultSet(VAULT_ENTRIES_KEY, filtered);
  return true;
}

/** Reset vault (hapus semua data enkripsi). */
export async function resetVault(): Promise<void> {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await chrome.storage.local.remove([VAULT_ENTRIES_KEY, VAULT_SALT_KEY, VAULT_VERIFY_KEY]);
    } else {
      window.localStorage.removeItem(VAULT_ENTRIES_KEY);
      window.localStorage.removeItem(VAULT_SALT_KEY);
      window.localStorage.removeItem(VAULT_VERIFY_KEY);
    }
  } catch {}
}
