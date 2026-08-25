// Auto Order Parameter Filler strategies (REQ-3.2)
// Selector map berlapis per host + fallback generik pencarian input-by-label.
// Semua selector dikonsentrasikan di sini agar mudah diperbaiki saat struktur
// situs berubah. Gunakan debugFormStructure() untuk inspeksi live via console.

export type FieldKind = 'price' | 'qty' | 'sl' | 'tp';

export interface ScannedForm {
  price?: HTMLInputElement;
  qty?: HTMLInputElement;
  sl?: HTMLInputElement;
  tp?: HTMLInputElement;
  notes: string[];
}

function visible(el: Element): boolean {
  const he = el as HTMLElement;
  if (!he.offsetParent && getComputedStyle(he).position !== 'fixed') return false;
  if (he.offsetWidth < 10 || he.offsetHeight < 8) return false;
  const cs = getComputedStyle(he);
  return cs.visibility !== 'hidden' && cs.display !== 'none';
}

function isFillableInput(el: Element): el is HTMLInputElement {
  return (
    el instanceof HTMLInputElement &&
    !el.disabled &&
    !el.readOnly &&
    ['text', 'number', 'tel', ''].includes(el.type)
  );
}

/** Cari input berdasarkan teks label/placeholder di sekitarnya (fallback generik). */
function findByLabel(keywords: string[]): HTMLInputElement | undefined {
  const kw = keywords.map((k) => k.toLowerCase());
  // 1. Placeholder langsung
  for (const input of Array.from(document.querySelectorAll('input'))) {
    if (!isFillableInput(input) || !visible(input)) continue;
    const ph = (input.placeholder || '').toLowerCase();
    const aria = (input.getAttribute('aria-label') || '').toLowerCase();
    if (kw.some((k) => ph === k || aria === k)) return input;
  }
  // 2. Label element -> cari input pada kontainer terdekat
  for (const labelEl of Array.from(document.querySelectorAll('label, span, div, th, td, p'))) {
    if (!(labelEl instanceof HTMLElement) || !visible(labelEl)) continue;
    const text = (labelEl.textContent || '').trim().toLowerCase();
    if (!text || text.length > 24) continue;
    if (!kw.some((k) => text === k || text.startsWith(k))) continue;

    const container =
      labelEl.closest('div[class], td, th, fieldset')?.parentElement ?? labelEl.parentElement;
    if (!container) continue;

    for (const input of Array.from(container.querySelectorAll('input'))) {
      if (isFillableInput(input) && visible(input)) return input;
    }
  }
  return undefined;
}

interface HostStrategy {
  fields: Partial<Record<FieldKind, string[]>>;
  labels: Partial<Record<FieldKind, string[]>>;
  /** Catatan keterbatasan platform. */
  limitations: string[];
}

const STRATEGIES: Partial<Record<string, HostStrategy>> = {
  binance: {
    fields: {
      price: [
        'input[placeholder="Price"]',
        'input[placeholder="Harga"]',
        'input[name="price"]',
        'input[data-testid="orderform-price-input"]',
      ],
      qty: [
        'input[placeholder="Amount"]',
        'input[placeholder="Quantity"]',
        'input[placeholder="Jumlah"]',
        'input[name="quantity"]',
        'input[data-testid="orderform-quantity-input"]',
      ],
    },
    labels: {
      price: ['price', 'harga'],
      qty: ['amount', 'quantity', 'jumlah', 'qty'],
    },
    limitations: [
      'SL/TP tidak tersedia pada form Limit sederhana — atur manual lewat fitur Stop-Limit atau OCO.',
    ],
  },
  indodax: {
    fields: {
      price: ['#price', 'input[name="price"]', '#buysell-price'],
      qty: ['#amount', 'input[name="amount"]', '#buysell-amount'],
    },
    labels: {
      price: ['harga', 'price'],
      qty: ['amount', 'jumlah'],
    },
    limitations: [
      'Indodax tidak menyediakan field SL/TP native — level SL/TP dipakai sebagai panduan eksekusi manual.',
    ],
  },
  stockbit: {
    fields: {
      price: [
        'input[name="price"]',
        'input[placeholder*="Harga" i]',
        'input[data-action-input="price"]',
      ],
      qty: [
        'input[name="lot"]',
        'input[placeholder*="Lot" i]',
        'input[data-action-input="lot"]',
      ],
    },
    labels: {
      price: ['harga', 'price'],
      qty: ['lot', 'lembar', 'volume'],
    },
    limitations: ['SL/TP harus diset lewat fitur order bursa masing-masing (absolut/AMEND).'],
  },
};

/**
 * Pindai form order host aktif. Tidak melempar error — selalu mengembalikan
 * objek dengan notes yang menjelaskan apa yang ditemukan/tidak.
 */
export function scanOrderForm(hostId: string): ScannedForm {
  const result: ScannedForm = { notes: [] };
  const strategy = STRATEGIES[hostId];
  if (!strategy) {
    result.notes.push('Host tidak memiliki strategi autofill.');
    return result;
  }

  const kinds: FieldKind[] = ['price', 'qty', 'sl', 'tp'];
  for (const kind of kinds) {
    let found: HTMLInputElement | undefined;
    for (const sel of strategy.fields[kind] ?? []) {
      try {
        for (const el of document.querySelectorAll(sel)) {
          if (isFillableInput(el) && visible(el)) {
            found = el;
            break;
          }
        }
        if (found) break;
      } catch {}
    }
    if (!found && kind !== 'sl' && kind !== 'tp') {
      found = findByLabel(strategy.labels[kind] ?? []);
    }
    if (found) (result as any)[kind] = found;
  }

  if (!result.price) result.notes.push('Field harga tidak ditemukan — pastikan form order terbuka.');
  if (!result.qty) result.notes.push('Field jumlah/lot tidak ditemukan.');
  if (!result.sl && !result.tp) result.notes.push(...strategy.limitations);
  return result;
}

/**
 * Isi satu field secara React-safe (native setter + event input/change).
 */
export function fillField(input: HTMLInputElement, value: number | string): boolean {
  try {
    const setter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      'value'
    )?.set;
    input.focus();
    if (setter) setter.call(input, String(value));
    else input.value = String(value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    input.blur();
    return true;
  } catch {
    return false;
  }
}

export function autofillSupported(hostId: string): boolean {
  return !!STRATEGIES[hostId];
}

/** Debugging: log ringkas semua input terlihat untuk memperbaiki selector. */
export function debugFormStructure(): void {
  const rows: string[] = [];
  for (const input of Array.from(document.querySelectorAll('input'))) {
    if (!visible(input)) continue;
    rows.push(
      JSON.stringify({
        type: input.type,
        placeholder: input.placeholder,
        name: input.name,
        id: input.id,
        cls: (input.className || '').slice(0, 60),
      })
    );
  }
  console.log('[TradeIntel] Visible inputs:\n' + rows.join('\n'));
}
