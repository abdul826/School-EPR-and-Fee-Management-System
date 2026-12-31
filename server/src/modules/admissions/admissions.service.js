import { z } from 'zod';
import { AppError, Errors } from '../../lib/errors.js';
import { auditTenant } from '../../lib/audit.js';
import { normalizePhone } from '../../lib/phone.js';
import { tenantKey } from '../../lib/redis.js';
import { sha256 } from '../../lib/tokens.js';
import { OBJECT_ID_PATTERN, parseWith } from '../../lib/validate.js';
import { consumeRateLimit } from '../../auth/rateLimiter.js';
import { nextSequence } from '../../db/tenant/models/Counter.js';
import { ADMISSION_STATUSES, GENDERS } from '../../db/tenant/models/AdmissionApplication.js';
import { loadSettings } from '../settings/settings.service.js';

const PUBLIC_SUBMISSIONS_PER_HOUR = 5;

const optionalText = (max) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : undefined));

const isoDate = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? v : undefined))
  .refine((v) => {
    if (v === undefined) return true;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
    const date = new Date(`${v}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === v && date < new Date();
  }, 'Enter a valid past date (YYYY-MM-DD)');

export const publicAdmissionSchema = z.object({
  studentName: z.string().trim().min(2).max(120),
  dateOfBirth: isoDate,
  gender: z
    .union([z.literal(''), z.enum(GENDERS)])
    .optional()
    .transform((v) => (v ? v : undefined)),
  classApplied: z.string().trim().min(1).max(40),
  parentName: z.string().trim().min(2).max(120),
  phone: z
    .string()
    .trim()
    .max(20)
    .transform((value, ctx) => {
      const phone = normalizePhone(value);
      if (!phone) ctx.addIssue({ code: 'custom', message: 'Enter a valid 10-digit Indian mobile number' });
      return phone ?? '';
    }),
  email: z
    .union([z.literal(''), z.email()])
    .optional()
    .transform((v) => (v ? v.toLowerCase() : undefined)),
  address: optionalText(300),
  previousSchool: optionalText(150),
  message: optionalText(1000),
  // Honeypot: hidden from people, filled by naive bots.
  website: z.string().max(500).optional(),
});

const listQuery = z.object({
  status: z.enum(ADMISSION_STATUSES).optional(),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const statusUpdateSchema = z
  .object({
    status: z.enum(ADMISSION_STATUSES),
    note: optionalText(1000),
  })
  .refine((v) => v.status !== 'REJECTED' || v.note, { path: ['note'], message: 'A reason is required when rejecting' });

/** Allowed workflow moves. APPROVED is final here; conversion to a student record arrives in Phase 3. */
const TRANSITIONS = Object.freeze({
  NEW: ['CONTACTED', 'APPROVED', 'REJECTED'],
  CONTACTED: ['APPROVED', 'REJECTED'],
  REJECTED: ['CONTACTED'],
  APPROVED: [],
});

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function istYear(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric' }).format(date);
}

export function applicationView(app) {
  return {
    id: String(app._id),
    applicationNo: app.applicationNo,
    studentName: app.studentName,
    dateOfBirth: app.dateOfBirth ?? null,
    gender: app.gender ?? null,
    classApplied: app.classApplied,
    parentName: app.parentName,
    phone: app.phone,
    email: app.email ?? null,
    address: app.address ?? null,
    previousSchool: app.previousSchool ?? null,
    message: app.message ?? null,
    status: app.status,
    studentId: app.studentId ? String(app.studentId) : null,
    history: (app.history ?? []).map((h) => ({
      status: h.status,
      note: h.note ?? null,
      byUserId: h.byUserId ? String(h.byUserId) : null,
      at: h.at,
    })),
    createdAt: app.createdAt,
    updatedAt: app.updatedAt,
  };
}

export async function submitPublicAdmission(ctx, tenant, input, meta) {
  const ipHash = sha256(meta.ip ?? '-').slice(0, 32);
  await consumeRateLimit(ctx.redis, tenantKey(ctx.config.redis.keyPrefix, tenant.id, 'rl', 'admission', 'ip', ipHash), {
    limit: PUBLIC_SUBMISSIONS_PER_HOUR,
    windowSeconds: 60 * 60,
  });

  const settings = await loadSettings(tenant);
  if (!settings.branding?.admissionsOpen) {
    throw new AppError(409, 'ADMISSIONS_CLOSED', 'Admissions are currently closed. Please contact the school office.');
  }

  const data = parseWith(publicAdmissionSchema, input);
  if (data.website) {
    // Looks successful to the bot; nothing is stored.
    return { applicationNo: null, submittedAt: new Date() };
  }
  delete data.website;

  const year = istYear();
  const seq = await nextSequence(tenant, `admission:${year}`);
  const applicationNo = `APP-${year}-${String(seq).padStart(5, '0')}`;
  const app = await tenant.models.AdmissionApplication.create({
    ...data,
    applicationNo,
    status: 'NEW',
    history: [{ status: 'NEW', note: 'Submitted on the public website' }],
    ipHash,
  });
  return { applicationNo, submittedAt: app.createdAt };
}

export async function listAdmissions(tenant, query) {
  const { status, q, page, limit } = parseWith(listQuery, query);
  const filter = {};
  if (status) filter.status = status;
  if (q) {
    const pattern = new RegExp(escapeRegex(q), 'i');
    const digits = q.replace(/\D/g, '');
    filter.$or = [{ studentName: pattern }, { parentName: pattern }, { applicationNo: pattern }];
    if (digits.length >= 4) filter.$or.push({ phone: new RegExp(escapeRegex(digits)) });
  }
  const { AdmissionApplication } = tenant.models;
  const [items, total, counts] = await Promise.all([
    AdmissionApplication.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    AdmissionApplication.countDocuments(filter),
    AdmissionApplication.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
  ]);
  const byStatus = Object.fromEntries(ADMISSION_STATUSES.map((s) => [s, 0]));
  for (const c of counts) byStatus[c._id] = c.count;
  return { items: items.map(applicationView), meta: { page, limit, total, byStatus } };
}

async function findApplication(tenant, id) {
  if (!OBJECT_ID_PATTERN.test(String(id))) throw Errors.notFound('Application not found');
  const app = await tenant.models.AdmissionApplication.findById(id).lean();
  if (!app) throw Errors.notFound('Application not found');
  return app;
}

export async function getAdmission(tenant, id) {
  return applicationView(await findApplication(tenant, id));
}

export async function updateAdmissionStatus(tenant, actor, id, input, meta) {
  const { status, note } = parseWith(statusUpdateSchema, input);
  const current = await findApplication(tenant, id);
  if (!TRANSITIONS[current.status].includes(status)) {
    throw Errors.conflict(`Cannot move an application from ${current.status} to ${status}`);
  }

  // Conditional on the old status so two staff members cannot apply conflicting moves at once.
  const updated = await tenant.models.AdmissionApplication.findOneAndUpdate(
    { _id: current._id, status: current.status },
    { $set: { status }, $push: { history: { status, note, byUserId: actor.userId, at: new Date() } } },
    { returnDocument: 'after' }
  ).lean();
  if (!updated) throw Errors.conflict('This application was updated by someone else. Please reload.');

  await auditTenant(tenant, meta, {
    action: 'ADMISSION_STATUS_CHANGED',
    actorId: actor.userId,
    actorRole: actor.role,
    entityType: 'AdmissionApplication',
    entityId: current._id,
    metadata: { from: current.status, to: status, applicationNo: current.applicationNo },
    reason: note,
  });
  return applicationView(updated);
}
