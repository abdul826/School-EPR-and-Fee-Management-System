/**
 * Same exact spread as the server (ADR-008): rupees are shared out so the 12 parts add up to the annual
 * amount, the extra rupees going to the first months. The server is authoritative; this only previews.
 */
export function splitAnnual(annualPaise, parts = 12) {
  const unit = annualPaise % 100 === 0 ? 100 : 1;
  const units = annualPaise / unit;
  const base = Math.floor(units / parts);
  const remainder = units % parts;
  return Array.from({ length: parts }, (_, i) => (base + (i < remainder ? 1 : 0)) * unit);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The 12 billing periods ("YYYY-MM") of a session, from its start date. */
export function sessionPeriods(startDate) {
  const [year, month] = startDate.split('-').map(Number);
  return Array.from({ length: 12 }, (_, i) => {
    const n = year * 12 + (month - 1) + i;
    return `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}`;
  });
}

/** "2026-04" → "Apr 2026". */
export function formatPeriod(period) {
  const [year, month] = String(period).split('-');
  return MONTHS[Number(month) - 1] ? `${MONTHS[Number(month) - 1]} ${year}` : String(period);
}
