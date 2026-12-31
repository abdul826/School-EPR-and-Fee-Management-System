import { z } from 'zod';
import { normalizePhone } from './phone.js';
import { OBJECT_ID_PATTERN } from './validate.js';

/** Reusable Zod fields. '' and null become undefined so forms can clear optional values. */

export const objectId = z.string().regex(OBJECT_ID_PATTERN, 'Invalid id');

export const optionalText = (max) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : undefined));

export const requiredText = (max, message = 'This field is required') => z.string().trim().min(1, message).max(max);

export const indianMobile = z
  .string()
  .trim()
  .max(20)
  .transform((value, ctx) => {
    const phone = normalizePhone(value);
    if (!phone) ctx.addIssue({ code: 'custom', message: 'Enter a valid 10-digit mobile number' });
    return phone ?? '';
  });

export const optionalMobile = z
  .string()
  .trim()
  .max(20)
  .nullish()
  .transform((value, ctx) => {
    if (!value) return undefined;
    const phone = normalizePhone(value);
    if (!phone) ctx.addIssue({ code: 'custom', message: 'Enter a valid 10-digit mobile number' });
    return phone ?? undefined;
  });

export const optionalEmail = z
  .union([z.literal(''), z.email('Enter a valid email address')])
  .nullish()
  .transform((v) => (v ? v.toLowerCase() : undefined));

function validDate(v) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

export const isoDate = z.string().trim().refine(validDate, 'Enter a valid date (YYYY-MM-DD)');

export const optionalIsoDate = z
  .string()
  .trim()
  .nullish()
  .transform((v) => (v ? v : undefined))
  .refine((v) => v === undefined || validDate(v), 'Enter a valid date (YYYY-MM-DD)');

/** Today's date in the school business timezone (ADR-010). */
export function todayIST(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now);
}

export const optionalPaise = z
  .union([z.number(), z.string().trim()])
  .nullish()
  .transform((v, ctx) => {
    if (v === undefined || v === null || v === '') return undefined;
    const n = Number(v);
    if (!Number.isSafeInteger(n) || n < 0) {
      ctx.addIssue({ code: 'custom', message: 'Amount must be a whole number of paise (0 or more)' });
      return undefined;
    }
    return n;
  });

export const GENDERS = Object.freeze(['MALE', 'FEMALE', 'OTHER']);
export const optionalGender = z
  .union([z.literal(''), z.enum(GENDERS)])
  .nullish()
  .transform((v) => (v ? v : undefined));

export const keyOf = (value) => String(value).trim().replace(/\s+/g, ' ').toLowerCase();

export const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
