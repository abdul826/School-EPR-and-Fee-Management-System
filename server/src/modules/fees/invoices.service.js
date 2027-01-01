import mongoose from 'mongoose';
import { z } from 'zod';
import { Errors } from '../../lib/errors.js';
import { PERIOD_PATTERN, computeLateFee } from '../../lib/billing.js';
import { objectId, todayIST } from '../../lib/fields.js';
import { parseWith } from '../../lib/validate.js';
import { getFeePolicies } from './feePolicies.service.js';
import { resolveYear } from './generation.service.js';

const listSchema = z.object({
  studentId: objectId.optional(),
  academicYearId: objectId.optional(),
  classId: objectId.optional(),
  sectionId: objectId.optional(),
  period: z.string().regex(PERIOD_PATTERN).optional(),
  status: z.enum(['UNPAID', 'PARTIAL', 'PAID', 'OPEN']).optional(),
  includeCancelled: z.enum(['true', 'false']).default('false'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

/** `OPEN` = anything still owing (unpaid or partly paid). */
const statusFilter = (status) => (status === 'OPEN' ? { status: { $in: ['UNPAID', 'PARTIAL'] } } : status ? { status } : {});

export function invoiceView(i, { student, className, sectionName, lateFee, concessions } = {}) {
  return {
    id: String(i._id),
    invoiceNo: i.invoiceNo,
    kind: i.kind,
    studentId: String(i.studentId),
    student: student ? { name: [student.firstName, student.lastName].filter(Boolean).join(' '), admissionNo: student.admissionNo } : undefined,
    className: className ?? null,
    sectionName: sectionName ?? null,
    billingPeriod: i.billingPeriod,
    dueDate: i.dueDate,
    lines: i.lines.map((l) => ({ headId: l.headId ? String(l.headId) : null, headName: l.headName, type: l.type, amountPaise: l.amountPaise })),
    grossPaise: i.grossPaise,
    concessionPaise: i.concessionPaise,
    netPaise: i.netPaise,
    paidPaise: i.paidPaise,
    balancePaise: i.balancePaise,
    status: i.status,
    // Bill lock (FR-021): a bill with a payment cannot be edited until the payment is voided.
    locked: i.paidPaise > 0,
    lateFeeFrozen: Boolean(i.lateFeeFrozen),
    lateFee: lateFee ?? { daysLate: 0, lateFeePaise: 0 },
    note: i.note ?? null,
    cancelReason: i.cancelReason ?? null,
    concessions,
  };
}

/** Late fee accrued today on the invoice's open balance, under the school's current late-fee policy. */
export const lateFeeOf = (invoice, policies, asOf = todayIST()) =>
  invoice.status === 'CANCELLED' || invoice.lateFeeFrozen ? { daysLate: 0, lateFeePaise: 0 } : computeLateFee({ policy: policies.lateFee, dueDate: invoice.dueDate, balancePaise: invoice.balancePaise, asOf });

export async function listInvoices(tenant, query) {
  const f = parseWith(listSchema, query);
  // A single student's ledger spans sessions unless one is asked for.
  const year = f.studentId && !f.academicYearId ? null : await resolveYear(tenant, f.academicYearId);
  const filter = { ...(f.includeCancelled === 'true' ? {} : { isLive: true }), ...statusFilter(f.status) };
  if (year) filter.academicYearId = year._id;
  for (const key of ['studentId', 'classId', 'sectionId']) if (f[key]) filter[key] = new mongoose.Types.ObjectId(f[key]);
  if (f.period) filter.billingPeriod = f.period;

  const { FeeInvoice, Student, SchoolClass, Section } = tenant.models;
  const [items, total, totals, policies] = await Promise.all([
    FeeInvoice.find(filter).sort({ billingPeriod: 1, invoiceNo: 1 }).skip((f.page - 1) * f.limit).limit(f.limit).lean(),
    FeeInvoice.countDocuments(filter),
    FeeInvoice.aggregate([
      { $match: filter },
      { $group: { _id: null, grossPaise: { $sum: '$grossPaise' }, concessionPaise: { $sum: '$concessionPaise' }, netPaise: { $sum: '$netPaise' }, paidPaise: { $sum: '$paidPaise' }, balancePaise: { $sum: '$balancePaise' } } },
    ]),
    getFeePolicies(tenant),
  ]);
  const [students, classes, sections] = await Promise.all([
    Student.find({ _id: { $in: items.map((i) => i.studentId) } }, { firstName: 1, lastName: 1, admissionNo: 1 }).lean(),
    SchoolClass.find({ _id: { $in: items.map((i) => i.classId) } }, { name: 1 }).lean(),
    Section.find({ _id: { $in: items.map((i) => i.sectionId) } }, { name: 1 }).lean(),
  ]);
  const by = (list) => new Map(list.map((x) => [String(x._id), x]));
  const [studentOf, classOf, sectionOf] = [by(students), by(classes), by(sections)];
  const row = totals[0] ?? {};
  const summary = { grossPaise: row.grossPaise ?? 0, concessionPaise: row.concessionPaise ?? 0, netPaise: row.netPaise ?? 0, paidPaise: row.paidPaise ?? 0, balancePaise: row.balancePaise ?? 0 };
  return {
    items: items.map((i) => invoiceView(i, { student: studentOf.get(String(i.studentId)), className: classOf.get(String(i.classId))?.name, sectionName: sectionOf.get(String(i.sectionId))?.name, lateFee: lateFeeOf(i, policies) })),
    meta: { page: f.page, limit: f.limit, total, summary },
  };
}

export async function getInvoice(tenant, id) {
  if (!/^[a-f0-9]{24}$/i.test(String(id))) throw Errors.notFound('Bill not found');
  const invoice = await tenant.models.FeeInvoice.findById(id).lean();
  if (!invoice) throw Errors.notFound('Bill not found');
  const [policies, concessions] = await Promise.all([getFeePolicies(tenant), tenant.models.Concession.find({ invoiceId: invoice._id }).sort({ createdAt: 1 }).lean()]);
  return invoiceView(invoice, {
    lateFee: lateFeeOf(invoice, policies),
    concessions: concessions.map((c) => ({ id: String(c._id), type: c.type, headName: c.headName ?? null, amountPaise: c.amountPaise, percentBp: c.percentBp ?? null, reason: c.reason ?? null, revoked: Boolean(c.revokedAt), createdAt: c.createdAt })),
  });
}

const ledgerSchema = z.object({ academicYearId: objectId.optional(), upTo: z.string().regex(PERIOD_PATTERN).optional() });

/**
 * One student's fee ledger for a session (the Collect Fee page): every live bill with its late fee and
 * hand-made concessions, and totals "up to" a month (billed till then, paid, remaining).
 */
export async function getStudentLedger(tenant, studentId, query) {
  const f = parseWith(ledgerSchema, query);
  if (!/^[a-f0-9]{24}$/i.test(String(studentId))) throw Errors.notFound('Student not found');
  const { Student, StudentEnrollment, FeeInvoice, Concession, SchoolClass, Section } = tenant.models;
  const student = await Student.findOne({ _id: studentId, deletedAt: null }).lean();
  if (!student) throw Errors.notFound('Student not found');
  const year = await resolveYear(tenant, f.academicYearId);
  const upTo = f.upTo ?? todayIST().slice(0, 7);

  const [enrollment, invoices, policies] = await Promise.all([
    StudentEnrollment.findOne({ studentId: student._id, academicYearId: year._id }).lean(),
    FeeInvoice.find({ studentId: student._id, academicYearId: year._id, isLive: true }).sort({ billingPeriod: 1, invoiceNo: 1 }).lean(),
    getFeePolicies(tenant),
  ]);
  const [cls, section, concessions] = await Promise.all([
    enrollment ? SchoolClass.findById(enrollment.classId, { name: 1 }).lean() : null,
    enrollment ? Section.findById(enrollment.sectionId, { name: 1 }).lean() : null,
    Concession.find({ invoiceId: { $in: invoices.map((i) => i._id) }, revokedAt: null }).sort({ createdAt: 1 }).lean(),
  ]);
  const concessionsOf = new Map();
  for (const c of concessions) {
    const list = concessionsOf.get(String(c.invoiceId)) ?? [];
    list.push({ id: String(c._id), type: c.type, headName: c.headName ?? null, amountPaise: c.amountPaise, percentBp: c.percentBp ?? null, reason: c.reason ?? null, revoked: false, createdAt: c.createdAt });
    concessionsOf.set(String(c.invoiceId), list);
  }

  const items = invoices.map((i) => invoiceView(i, { lateFee: lateFeeOf(i, policies), concessions: concessionsOf.get(String(i._id)) ?? [] }));
  const upToItems = items.filter((i) => i.billingPeriod <= upTo);
  const total = (list, key) => list.reduce((s, i) => s + i[key], 0);
  return {
    student: {
      id: String(student._id),
      name: [student.firstName, student.lastName].filter(Boolean).join(' '),
      admissionNo: student.admissionNo,
      status: student.status,
      guardianName: student.guardian?.name ?? null,
      guardianPhone: student.guardian?.phone ?? null,
      className: cls?.name ?? null,
      sectionName: section?.name ?? null,
    },
    academicYear: { id: String(year._id), name: year.name },
    upTo,
    items,
    totals: {
      billedPaise: total(upToItems, 'grossPaise'),
      concessionPaise: total(upToItems, 'concessionPaise'),
      paidPaise: total(upToItems, 'paidPaise'),
      balancePaise: total(upToItems, 'balancePaise'),
      lateFeePaise: upToItems.reduce((s, i) => s + i.lateFee.lateFeePaise, 0),
      // What a payment would settle today: balance plus late fee, up to the chosen month.
      payablePaise: total(upToItems, 'balancePaise') + upToItems.reduce((s, i) => s + i.lateFee.lateFeePaise, 0),
      outstandingPaise: total(items, 'balancePaise'),
    },
    creditBalancePaise: student.creditBalancePaise ?? 0,
  };
}