const inrWhole = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

const inrPaise = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/**
 * Formats an integer paise amount with Indian grouping (₹14,37,554).
 * Whole rupees are shown without decimals; paise are shown only when non-zero.
 */
export function formatINR(paise) {
  if (!Number.isSafeInteger(paise)) return '—';
  return paise % 100 === 0 ? inrWhole.format(paise / 100) : inrPaise.format(paise / 100);
}

/** Two-letter monogram for a school/user name, e.g. "School Three" → "ST". */
export function initials(name, fallback = '?') {
  const parts = String(name ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return fallback;
  const letters = parts.length === 1 ? parts[0].slice(0, 2) : parts[0][0] + parts[parts.length - 1][0];
  return letters.toUpperCase();
}

/** "35,000.50" → 3500050 paise; '' → undefined; invalid → NaN. */
export function rupeesToPaise(value) {
  const text = String(value ?? '').replace(/[,\s₹]/g, '');
  if (!text) return undefined;
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return Number.NaN;
  const [whole, fraction = ''] = text.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}

export function paiseToRupeesInput(paise) {
  if (!Number.isSafeInteger(paise)) return '';
  return paise % 100 === 0 ? String(paise / 100) : (paise / 100).toFixed(2);
}