/**
 * Normalises an Indian mobile number to E.164 (`+91XXXXXXXXXX`).
 * Accepts `98xxxxxxxx`, `098xxxxxxxx`, `9198xxxxxxxx`, `+91 98xxx-xxxxx`.
 * Returns null when the value is not a valid Indian mobile number.
 */
export function normalizePhone(input) {
  if (input === undefined || input === null) return null;
  const raw = String(input).trim();
  if (!/^\+?[0-9 ()-]{10,20}$/.test(raw)) return null;
  let digits = raw.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  if (!/^[6-9][0-9]{9}$/.test(digits)) return null;
  return `+91${digits}`;
}
