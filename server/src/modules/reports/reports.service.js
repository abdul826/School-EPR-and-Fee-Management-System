import mongoose from 'mongoose';
import { z } from 'zod';
import { Errors } from '../../lib/errors.js';
import { PERIOD_PATTERN, computeLateFee } from '../../lib/billing.js';
import { escapeRegex, isoDate, objectId, todayIST } from '../../lib/fields.js';
import { sum } from '../../lib/money.js';
import { parseWith } from '../../lib/validate.js';
import { getFeePolicies } from '../fees/feePolicies.service.js';
import { resolveYear } from '../fees/generation.service.js';

const oid = (v) => new mongoose.Types.ObjectId(String(v));
const MAX_PDF_ROWS = 5000;
const METHODS = ['CASH', 'UPI', 'CHEQUE', 'CREDIT', 'RAZORPAY'];

const page = { page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(200).default(50) };

// ---------- payments ----------

const paymentsSchema = z.object({
  academicYearId: objectId.optional(),
  dateFrom: isoDate.optional(),
  dateTo: isoDate.optional(),
  method: z.enum([...METHODS, 'ALL']).default('ALL'),
  status: z.enum(['SUCCESS', 'PENDING_CLEARANCE', 'VOIDED', 'BOUNCED', 'REFUNDED', 'ALL']).default('ALL'),
  classId: objectId.optional(),
  receiptFrom: z.coerce.number().int().min(1).optional(),
  receiptTo: z.coerce.number().int().min(1).optional(),
  sort: z.enum(['date', 'serial']).default('date'),
  search: z.string().trim().max(100).optional(),
  ...page,
});

/** Aggregation shared by the payments list and the collection PDF. */
async function paymentsPipeline(tenant, f) {
  const year = await resolveYear(tenant, f.academicYearId);
  if (f.dateFrom && f.dateTo && f.dateTo < f.dateFrom) throw Errors.validation([{ path: 'dateTo', message: 'The end date cannot be before the start date' }]);
  if (f.receiptFrom && f.receiptTo && f.receiptTo < f.receiptFrom) throw Errors.validation([{ path: 'receiptTo', message: 'The last receipt number cannot be before the first' }]);

  const match = { academicYearId: year._id };
  if (f.dateFrom || f.dateTo) match.paymentDate = { ...(f.dateFrom ? { $gte: f.dateFrom } : {}), ...(f.dateTo ? { $lte: f.dateTo } : {}) };
  if (f.method !== 'ALL') match.method = f.method;
  if (f.status !== 'ALL') match.status = f.status;
  if (f.receiptFrom || f.receiptTo) match.receiptSerial = { ...(f.receiptFrom ? { $gte: f.receiptFrom } : {}), ...(f.receiptTo ? { $lte: f.receiptTo } : {}) };

  const pipeline = [
    { $match: match },
    { $lookup: { from: 'students', localField: 'studentId', foreignField: '_id', as: 's' } },
    { $unwind: '$s' },
    {
      $lookup: {
        from: 'student_enrollments',
        let: { sid: '$studentId', yid: '$academicYearId' },
        pipeline: [{ $match: { $expr: { $and: [{ $eq: ['$studentId', '$$sid'] }, { $eq: ['$academicYearId', '$$yid'] }] } } }],
        as: 'e',
      },
    },
    { $unwind: { path: '$e', preserveNullAndEmptyArrays: true } },
  ];
  if (f.classId) pipeline.push({ $match: { 'e.classId': oid(f.classId) } });
  if (f.search) {
    const rx = new RegExp(escapeRegex(f.search), 'i');
    pipeline.push({ $match: { $or: [{ receiptNo: rx }, { 's.admissionNo': rx }, { 's.firstName': rx }, { 's.lastName': rx }, { $expr: { $regexMatch: { input: { $concat: ['$s.firstName', ' ', { $ifNull: ['$s.lastName', ''] }] }, regex: rx.source, options: 'i' } } }] } });
  }
  // Keep only what a row needs: a 5000-row PDF must stay far below the 16 MB limit of one $facet document.
  pipeline.push({
    $project: {
      receiptId: 1, receiptNo: 1, receiptSerial: 1, paymentDate: 1, studentId: 1, method: 1, status: 1, amountPaise: 1, creditUsedPaise: 1, utr: 1, 'cheque.number': 1, collectedByName: 1, 'razorpay.paymentId': 1, 'razorpay.orderId': 1,
      's.firstName': 1, 's.lastName': 1, 's.admissionNo': 1, 'e.classId': 1, 'e.sectionId': 1,
    },
  });
  return { pipeline, year };
}

function paymentRow(p, names) {
  return {
    id: String(p._id),
    receiptId: p.receiptId ? String(p.receiptId) : null,
    receiptNo: p.receiptNo ?? null,
    receiptSerial: p.receiptSerial ?? null,
    paymentDate: p.paymentDate,
    student: { id: String(p.studentId), name: [p.s.firstName, p.s.lastName].filter(Boolean).join(' '), admissionNo: p.s.admissionNo },
    className: p.e ? (names.classes.get(String(p.e.classId)) ?? null) : null,
    sectionName: p.e ? (names.sections.get(String(p.e.sectionId)) ?? null) : null,
    method: p.method,
    status: p.status,
    amountPaise: p.amountPaise,
    creditUsedPaise: p.creditUsedPaise ?? 0,
    utr: p.utr ?? null,
    cheque: p.cheque?.number ? p.cheque.number : null,
    collectedByName: p.collectedByName ?? null,
    razorpayPaymentId: p.razorpay?.paymentId ?? null,
  };
}

async function nameMaps(tenant) {
  const [classes, sections] = await Promise.all([tenant.models.SchoolClass.find({}, { name: 1 }).lean(), tenant.models.Section.find({}, { name: 1 }).lean()]);
  return { classes: new Map(classes.map((c) => [String(c._id), c.name])), sections: new Map(sections.map((s) => [String(s._id), s.name])) };
}

/** Money summary of a payments report: what was collected per mode (voided and waiting cheques are shown apart). */
function summarize(groups) {
  const byMethod = { CASH: 0, UPI: 0, CHEQUE: 0, RAZORPAY: 0 };
  let refunded = { count: 0, amountPaise: 0 };
  let creditUsedPaise = 0;
  let voided = { count: 0, amountPaise: 0 };
  let pendingCheques = { count: 0, amountPaise: 0 };
  let count = 0;
  for (const g of groups) {
    if (g._id.status === 'SUCCESS') {
      count += g.n;
      if (g._id.method in byMethod) byMethod[g._id.method] += g.amount;
      creditUsedPaise += g.credit;
    } else if (g._id.status === 'VOIDED') voided = { count: voided.count + g.n, amountPaise: voided.amountPaise + g.amount };
    else if (g._id.status === 'REFUNDED') refunded = { count: refunded.count + g.n, amountPaise: refunded.amountPaise + g.amount };
    else if (g._id.status === 'PENDING_CLEARANCE') pendingCheques = { count: pendingCheques.count + g.n, amountPaise: pendingCheques.amountPaise + g.amount };
  }
  return { count, collectedPaise: sum(Object.values(byMethod)), byMethod, creditUsedPaise, voided, refunded, pendingCheques };
}

export async function paymentsReport(tenant, query, { all = false } = {}) {
  const f = parseWith(paymentsSchema, query);
  const { pipeline } = await paymentsPipeline(tenant, f);
  const sort = f.sort === 'serial' ? { receiptSerial: 1, _id: 1 } : { paymentDate: -1, receiptSerial: -1, _id: -1 };
  const limit = all ? MAX_PDF_ROWS : f.limit;
  const [result] = await tenant.models.Payment.aggregate([
    ...pipeline,
    {
      $facet: {
        items: [{ $sort: sort }, { $skip: all ? 0 : (f.page - 1) * f.limit }, { $limit: limit }],
        total: [{ $count: 'n' }],
        groups: [{ $group: { _id: { method: '$method', status: '$status' }, n: { $sum: 1 }, amount: { $sum: '$amountPaise' }, credit: { $sum: '$creditUsedPaise' } } }],
      },
    },
  ]);
  const names = await nameMaps(tenant);
  const total = result.total[0]?.n ?? 0;
  if (all && total > MAX_PDF_ROWS) throw Errors.validation([{ path: '', message: `Narrow the filters: a PDF holds at most ${MAX_PDF_ROWS} payments` }]);
  return { items: result.items.map((p) => paymentRow(p, names)), meta: { page: f.page, limit: f.limit, total, summary: summarize(result.groups) }, filters: f };
}

// ---------- online payments ----------

/** Razorpay payments of a session with what is still open: orders waiting for payment and refunds that need a look. */
export async function onlinePaymentsReport(tenant, query) {
  const base = await paymentsReport(tenant, { ...query, method: 'RAZORPAY' });
  const year = await resolveYear(tenant, base.filters.academicYearId);
  const { PaymentIntent, Refund, Payment } = tenant.models;
  const [groups, refunds] = await Promise.all([
    PaymentIntent.aggregate([{ $match: { academicYearId: year._id } }, { $group: { _id: '$status', count: { $sum: 1 }, amountPaise: { $sum: '$amountPaise' } } }]),
    Refund.find({}).sort({ createdAt: -1 }).limit(50).lean(),
  ]);
  const intents = Object.fromEntries(['CREATED', 'PAID', 'FAILED', 'EXPIRED', 'NEEDS_ATTENTION'].map((k) => [k, { count: 0, amountPaise: 0 }]));
  for (const g of groups) intents[g._id] = { count: g.count, amountPaise: g.amountPaise };
  const payments = await Payment.find({ _id: { $in: refunds.map((r) => r.paymentId) } }, { receiptNo: 1, studentId: 1 }).lean();
  const receiptOf = new Map(payments.map((p) => [String(p._id), p.receiptNo]));
  return {
    items: base.items,
    meta: base.meta,
    intents,
    refunds: refunds.map((r) => ({ id: String(r._id), paymentId: String(r.paymentId), receiptNo: receiptOf.get(String(r.paymentId)) ?? null, amountPaise: r.amountPaise, status: r.status, source: r.source, reason: r.reason ?? null, error: r.error ?? null, createdAt: r.createdAt })),
  };
}

// ---------- defaulters ----------

const defaultersSchema = z.object({
  upTo: z.string().regex(PERIOD_PATTERN, 'Choose a month (YYYY-MM)').optional(),
  classId: objectId.optional(),
  sectionId: objectId.optional(),
});

/** Students with open bills up to a month, class by class, with the late fee accrued today. */
export async function defaultersReport(tenant, query) {
  const f = parseWith(defaultersSchema, query);
  const upTo = f.upTo ?? todayIST().slice(0, 7);
  const policies = await getFeePolicies(tenant);
  const today = todayIST();
  const { FeeInvoice, Student, SchoolClass, Section } = tenant.models;

  const match = { isLive: true, status: { $in: ['UNPAID', 'PARTIAL'] }, billingPeriod: { $lte: upTo } };
  if (f.classId) match.classId = oid(f.classId);
  if (f.sectionId) match.sectionId = oid(f.sectionId);
  const invoices = await FeeInvoice.find(match, { studentId: 1, classId: 1, sectionId: 1, balancePaise: 1, dueDate: 1, lateFeeFrozen: 1, status: 1 }).lean();

  const byStudent = new Map();
  for (const i of invoices) {
    const late = i.lateFeeFrozen ? 0 : computeLateFee({ policy: policies.lateFee, dueDate: i.dueDate, balancePaise: i.balancePaise, asOf: today }).lateFeePaise;
    const row = byStudent.get(String(i.studentId)) ?? { studentId: i.studentId, classId: i.classId, sectionId: i.sectionId, months: 0, duePaise: 0, lateFeePaise: 0 };
    row.months += 1;
    row.duePaise += i.balancePaise;
    row.lateFeePaise += late;
    byStudent.set(String(i.studentId), row);
  }

  const [students, classes, sections] = await Promise.all([
    Student.find({ _id: { $in: [...byStudent.values()].map((r) => r.studentId) }, deletedAt: null, status: 'ACTIVE' }, { firstName: 1, lastName: 1, admissionNo: 1, guardian: 1 }).lean(),
    SchoolClass.find({}, { name: 1, order: 1 }).lean(),
    Section.find({}, { name: 1 }).lean(),
  ]);
  const studentOf = new Map(students.map((s) => [String(s._id), s]));
  const classOf = new Map(classes.map((c) => [String(c._id), c]));
  const sectionOf = new Map(sections.map((s) => [String(s._id), s.name]));

  const items = [...byStudent.values()]
    .filter((r) => studentOf.has(String(r.studentId)))
    .map((r) => {
      const s = studentOf.get(String(r.studentId));
      return {
        studentId: String(r.studentId),
        name: [s.firstName, s.lastName].filter(Boolean).join(' '),
        admissionNo: s.admissionNo,
        classId: String(r.classId),
        className: classOf.get(String(r.classId))?.name ?? null,
        classOrder: classOf.get(String(r.classId))?.order ?? 0,
        sectionName: sectionOf.get(String(r.sectionId)) ?? null,
        guardianName: s.guardian?.name ?? null,
        guardianPhone: s.guardian?.phone ?? null,
        months: r.months,
        duePaise: r.duePaise,
        lateFeePaise: r.lateFeePaise,
        payablePaise: r.duePaise + r.lateFeePaise,
      };
    })
    .sort((a, b) => a.classOrder - b.classOrder || (a.sectionName ?? '').localeCompare(b.sectionName ?? '') || b.payablePaise - a.payablePaise)
    .map(({ classOrder, ...row }) => row);
  const classesSummary = [];
  for (const row of items) {
    const last = classesSummary.at(-1);
    if (last?.className === row.className) {
      last.students += 1;
      last.payablePaise += row.payablePaise;
    } else classesSummary.push({ className: row.className, students: 1, payablePaise: row.payablePaise });
  }
  return { upTo, items, classes: classesSummary, totals: { students: items.length, duePaise: sum(items.map((i) => i.duePaise)), lateFeePaise: sum(items.map((i) => i.lateFeePaise)), payablePaise: sum(items.map((i) => i.payablePaise)) } };
}

// ---------- items sold ----------

const itemsSchema = z.object({ academicYearId: objectId.optional(), dateFrom: isoDate.optional(), dateTo: isoDate.optional() });

/** One-off charges (tie, belt, registration…) sold: how many, billed and collected, per item. */
export async function itemsSoldReport(tenant, query) {
  const f = parseWith(itemsSchema, query);
  const year = await resolveYear(tenant, f.academicYearId);
  if (f.dateFrom && f.dateTo && f.dateTo < f.dateFrom) throw Errors.validation([{ path: 'dateTo', message: 'The end date cannot be before the start date' }]);
  const match = { academicYearId: year._id, kind: 'EXTRA', isLive: true };
  if (f.dateFrom || f.dateTo) match.createdAt = { ...(f.dateFrom ? { $gte: new Date(`${f.dateFrom}T00:00:00+05:30`) } : {}), ...(f.dateTo ? { $lte: new Date(`${f.dateTo}T23:59:59.999+05:30`) } : {}) };
  const rows = await tenant.models.FeeInvoice.aggregate([
    { $match: match },
    // One row per bill: what the item cost, and what was paid towards it (a late fee added at payment time is not part of the item).
    {
      $project: {
        item: { $arrayElemAt: [{ $map: { input: { $filter: { input: '$lines', cond: { $eq: ['$$this.type', 'EXTRA'] } } }, in: '$$this.headName' } }, 0] },
        billedPaise: { $sum: { $map: { input: { $filter: { input: '$lines', cond: { $eq: ['$$this.type', 'EXTRA'] } } }, in: '$$this.amountPaise' } } },
        lateFeePaise: { $sum: { $map: { input: { $filter: { input: '$lines', cond: { $eq: ['$$this.type', 'LATE_FEE'] } } }, in: '$$this.amountPaise' } } },
        paidPaise: 1,
        concessionPaise: 1,
      },
    },
    { $match: { item: { $ne: null } } },
    { $group: { _id: { $toLower: '$item' }, item: { $first: '$item' }, count: { $sum: 1 }, billedPaise: { $sum: '$billedPaise' }, collectedPaise: { $sum: { $max: [0, { $subtract: ['$paidPaise', '$lateFeePaise'] }] } }, concessionPaise: { $sum: '$concessionPaise' } } },
    { $sort: { billedPaise: -1, item: 1 } },
  ]);
  const items = rows.map((r) => ({ item: r.item, count: r.count, billedPaise: r.billedPaise, concessionPaise: r.concessionPaise, collectedPaise: r.collectedPaise, duePaise: r.billedPaise - r.concessionPaise - r.collectedPaise }));
  return { academicYear: year.name, items, totals: { count: sum(items.map((i) => i.count)), billedPaise: sum(items.map((i) => i.billedPaise)), collectedPaise: sum(items.map((i) => i.collectedPaise)) } };
}

// ---------- concessions ----------

const concessionsSchema = z.object({
  dateFrom: isoDate.optional(),
  dateTo: isoDate.optional(),
  type: z.enum(['NEW_ADMISSION', 'WRITE_OFF', 'MANUAL', 'ALL']).default('ALL'),
  classId: objectId.optional(),
  includeReversed: z.enum(['true', 'false']).default('false'),
  ...page,
});

/** Every concession and write-off with the bill it belongs to (FR: Detailed Concession Report). */
export async function concessionsReport(tenant, query) {
  const f = parseWith(concessionsSchema, query);
  if (f.dateFrom && f.dateTo && f.dateTo < f.dateFrom) throw Errors.validation([{ path: 'dateTo', message: 'The end date cannot be before the start date' }]);
  const match = {};
  if (f.type !== 'ALL') match.type = f.type;
  if (f.includeReversed !== 'true') match.revokedAt = null;
  if (f.dateFrom || f.dateTo) match.createdAt = { ...(f.dateFrom ? { $gte: new Date(`${f.dateFrom}T00:00:00+05:30`) } : {}), ...(f.dateTo ? { $lte: new Date(`${f.dateTo}T23:59:59.999+05:30`) } : {}) };
  const pipeline = [
    { $match: match },
    { $lookup: { from: 'fee_invoices', localField: 'invoiceId', foreignField: '_id', as: 'i' } },
    { $unwind: '$i' },
    { $lookup: { from: 'students', localField: 'studentId', foreignField: '_id', as: 's' } },
    { $unwind: '$s' },
  ];
  if (f.classId) pipeline.push({ $match: { 'i.classId': oid(f.classId) } });
  const [result] = await tenant.models.Concession.aggregate([
    ...pipeline,
    {
      $facet: {
        items: [{ $sort: { createdAt: -1, _id: -1 } }, { $skip: (f.page - 1) * f.limit }, { $limit: f.limit }],
        total: [{ $count: 'n' }],
        groups: [{ $group: { _id: '$type', n: { $sum: 1 }, amount: { $sum: '$amountPaise' } } }],
      },
    },
  ]);
  const [names, approvers] = await Promise.all([nameMaps(tenant), tenant.models.User.find({ _id: { $in: result.items.map((c) => c.approvedBy).filter(Boolean) } }, { fullName: 1 }).lean()]);
  const approverOf = new Map(approvers.map((u) => [String(u._id), u.fullName]));
  const byType = Object.fromEntries(['NEW_ADMISSION', 'WRITE_OFF', 'MANUAL'].map((t) => [t, { count: 0, amountPaise: 0 }]));
  for (const g of result.groups) byType[g._id] = { count: g.n, amountPaise: g.amount };
  return {
    items: result.items.map((c) => ({
      id: String(c._id),
      type: c.type,
      date: c.createdAt,
      student: { id: String(c.studentId), name: [c.s.firstName, c.s.lastName].filter(Boolean).join(' '), admissionNo: c.s.admissionNo },
      className: names.classes.get(String(c.i.classId)) ?? null,
      sectionName: names.sections.get(String(c.i.sectionId)) ?? null,
      invoiceNo: c.i.invoiceNo,
      billingPeriod: c.i.billingPeriod,
      headName: c.headName ?? null,
      amountPaise: c.amountPaise,
      percentBp: c.percentBp ?? null,
      reason: c.reason ?? null,
      approvedBy: approverOf.get(String(c.approvedBy)) ?? null,
      reversed: Boolean(c.revokedAt),
    })),
    meta: { page: f.page, limit: f.limit, total: result.total[0]?.n ?? 0, summary: { byType, totalPaise: sum(Object.values(byType).map((t) => t.amountPaise)) } },
  };
}
