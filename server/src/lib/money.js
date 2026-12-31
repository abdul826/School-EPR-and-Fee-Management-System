import { z } from 'zod';

/** Money is always an integer number of paise (ADR-007). ₹10 crore is the sanity ceiling for one amount. */
export const MAX_PAISE = 10_000_000_000;

export const paise = z
  .number({ error: 'Enter an amount' })
  .int('Amount must be a whole number of paise')
  .min(0, 'Amount cannot be negative')
  .max(MAX_PAISE, 'Amount is too large');

export const positivePaise = paise.min(1, 'Amount must be more than zero');

/** Whole-rupee amounts are split in rupees, odd paise amounts in paise, so bills stay tidy. */
const unitOf = (amountPaise) => (amountPaise % 100 === 0 ? 100 : 1);

/**
 * Exact annual spread (ADR-008): base = floor, the remainder is handed out one unit
 * (₹1) to the first months, so the parts always add up to the annual amount.
 * ₹2,500 / 12 → four months of ₹209, eight of ₹208.
 */
export function splitAnnual(annualPaise, parts = 12) {
  const unit = unitOf(annualPaise);
  const units = annualPaise / unit;
  const base = Math.floor(units / parts);
  const remainder = units % parts;
  return Array.from({ length: parts }, (_, i) => (base + (i < remainder ? 1 : 0)) * unit);
}

/** `basisPoints` is a percentage × 100 (12.5% = 1250); rounded to the nearest unit. */
export function percentOf(amountPaise, basisPoints) {
  const unit = unitOf(amountPaise);
  return Math.round((amountPaise * basisPoints) / 10_000 / unit) * unit;
}

/** Part of a month's amount for `days` out of `daysInMonth` days, rounded to the nearest unit. */
export function prorate(amountPaise, days, daysInMonth) {
  const unit = unitOf(amountPaise);
  return Math.round((amountPaise * days) / daysInMonth / unit) * unit;
}

export const sum = (values) => values.reduce((total, v) => total + v, 0);
