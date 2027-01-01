import mongoose from 'mongoose';
import { z } from 'zod';
import { AppError, Errors } from '../../lib/errors.js';
import { auditTenant } from '../../lib/audit.js';
import { PERIOD_PATTERN, daysInMonth, lastPeriodOf, periodIndex, periodsBetween } from '../../lib/billing.js';
import { objectId } from '../../lib/fields.js';
import { percentOf, prorate, sum } from '../../lib/money.js';
import { OBJECT_ID_PATTERN, parseWith } from '../../lib/validate.js';
import { withTransaction } from '../../lib/transaction.js';
import { reserveSequence } from '../../db/tenant/models/Counter.js';
import { getFeePolicies } from './feePolicies.service.js';

const CHUNK = 500;
const periodField = z.string().regex(PERIOD_PATTERN, 'Choose a month (YYYY-MM)');
const pad2 = (n) => String(n).padStart(2, '0');

const generateSchema = z.object({
  academicYearId: objectId.optional(),
  periodFrom: periodField,
  periodTo: periodField,
  classIds: z.array(objectId).max(60).optional(),
  sectionIds: z.array(objectId).max(300).optional(),
  dueDay: z.number().int().min(1).max(28).default(10),
  dryRun: z.boolean().default(true),
});

/**
 * Plans one student's bill for one month from a fee structure. Pure: no database access.
 * Returns null when nothing is chargeable that month.
 *
 * Mid-session admission (Q-09) applies to a student admitted after the session's first month:
 * FULL_ANNUAL bills every month of the session, REMAINING_MONTHS only from the admission month,
 * PRORATED additionally charges the admission month by days (heads spread over 12 months are never
 * prorated by days, they simply start at the admission month).
 * New-admission concessions (Q-07) become concession entries linked to the bill, never a lower price.
 */
export function planInvoice({ structure, student, period, sessionStartPeriod, policies, excludedHeadIds = new Set(), newAdmission }) {
  const idx = periodIndex(sessionStartPeriod, period);
  const admissionPeriod = student.admissionDate?.slice(0, 7);
  const midSession = newAdmission && admissionPeriod > sessionStartPeriod;
  const overrides = new Map(policies.midSessionAdmission.headOverrides.map((o) => [o.feeHeadId, o.policy]));

  const lines = [];
  for (const item of structure.items) {
    if (item.newAdmissionConcessionOnly || excludedHeadIds.has(String(item.feeHeadId))) continue;
    let amount;
    if (item.isTransport) {
      if (!student.transport?.uses) continue;
      amount = student.transport.monthlyFeePaise ?? item.amountPaise;
    } else {
      amount = item.installmentsPaise[idx] ?? 0;
    }
    if (amount <= 0) continue;

    if (midSession) {
      const policy = overrides.get(String(item.feeHeadId)) ?? policies.midSessionAdmission.defaultPolicy;
      if (period < admissionPeriod && policy !== 'FULL_ANNUAL') continue;
      if (period === admissionPeriod && policy === 'PRORATED' && !item.spread) {
        const month = daysInMonth(period);
        amount = prorate(amount, month - Number(student.admissionDate.slice(8, 10)) + 1, month);
        if (amount <= 0) continue;
      }
    }
    lines.push({ headId: item.feeHeadId, headName: item.headName, type: 'REGULAR', amountPaise: amount });
  }
  if (!lines.length) return null;

  const regularPaise = sum(lines.map((l) => l.amountPaise));
  const concessions = [];
  let remaining = regularPaise;
  if (newAdmission) {
    for (const item of structure.items) {
      if (!item.newAdmissionConcessionOnly || excludedHeadIds.has(String(item.feeHeadId))) continue;
      const wanted = item.percentBp ? percentOf(regularPaise, item.percentBp) : (item.installmentsPaise[idx] ?? 0);
      const amount = Math.min(wanted, remaining);
      if (amount <= 0) continue;
      concessions.push({ headId: item.feeHeadId, headName: item.headName, amountPaise: amount, ...(item.percentBp ? { percentBp: item.percentBp } : {}) });
      remaining -= amount;
    }
  }
  return { lines, concessions, regularPaise };
}

/** Totals and status for a bill that has nothing paid yet. */
export function totalsFor(lines, concessions) {
  const grossPaise = sum(lines.map((l) => l.amountPaise));
  const concessionPaise = sum(concessions.map((c) => c.amountPaise));
  const netPaise = grossPaise - concessionPaise;
  return { grossPaise, concessionPaise, netPaise, balancePaise: netPaise, status: netPaise === 0 ? 'PAID' : 'UNPAID' };
}

export async function resolveYear(tenant, academicYearId) {
  const year = academicYearId ? await tenant.models.AcademicYear.findById(academicYearId).lean() : await tenant.models.AcademicYear.findOne({ isCurrent: true }).lean();
  if (!year) throw academicYearId ? Errors.validation([{ path: 'academicYearId', message: 'Choose a session' }]) : new AppError(409, 'NO_CURRENT_SESSION', 'Create a session and make it current first');
  return year;
}

export function validatePeriods(year, from, to) {
  const start = year.startDate.slice(0, 7);
  const end = lastPeriodOf(start);
  if (to < from) throw Errors.validation([{ path: 'periodTo', message: 'The end month cannot be before the start month' }]);
  for (const [path, p] of [['periodFrom', from], ['periodTo', to]]) {
    if (p < start || p > end) throw Errors.validation([{ path, message: `Choose a month inside the session ${year.name}` }]);
  }
  return { start, periods: periodsBetween(from, to) };
}

/** Active, enrolled students of the given classes in a session, with the fee-relevant student fields. */
export async function loadEnrolledStudents(tenant, year, { classIds, sectionIds, studentId }) {
  const match = { academicYearId: year._id, status: 'ENROLLED' };
  if (classIds) match.classId = { $in: classIds.map((id) => new mongoose.Types.ObjectId(id)) };
  if (sectionIds) match.sectionId = { $in: sectionIds.map((id) => new mongoose.Types.ObjectId(id)) };
  if (studentId) match.studentId = new mongoose.Types.ObjectId(studentId);
  const rows = await tenant.models.StudentEnrollment.aggregate([
    { $match: match },
    { $lookup: { from: 'students', localField: 'studentId', foreignField: '_id', as: 's' } },
    { $unwind: '$s' },
    { $match: { 's.deletedAt': null, 's.status': 'ACTIVE' } },
    { $sort: { classId: 1, sectionId: 1, studentId: 1 } },
  ]);
  return rows.map((r) => ({ enrollment: { _id: r._id, classId: r.classId, sectionId: r.sectionId }, student: r.s }));
}

const policySnapshot = (policies) => ({ lateFee: policies.lateFee, midSessionAdmission: policies.midSessionAdmission });

/** Builds the invoice and concession documents for the given plans and writes them inside the caller's transaction. */
export async function writePlans(tenant, session, { year, batchId, actor, plans, dueDay, policies }) {
  const { FeeInvoice, Concession } = tenant.models;
  const first = await reserveSequence(tenant, `invoice:${year.name}`, plans.length, { session });
  const invoices = [];
  const concessions = [];
  plans.forEach((plan, i) => {
    const _id = new mongoose.Types.ObjectId();
    invoices.push({
      _id,
      invoiceNo: `INV-${year.name}-${String(first + i).padStart(6, '0')}`,
      kind: 'MONTHLY',
      studentId: plan.studentId,
      enrollmentId: plan.enrollmentId,
      academicYearId: year._id,
      classId: plan.classId,
      sectionId: plan.sectionId,
      billingPeriod: plan.period,
      dueDate: `${plan.period}-${pad2(dueDay)}`,
      lines: plan.lines,
      hasPrevDue: plan.lines.some((l) => l.type === 'PREV_DUE'),
      ...plan.totals,
      paidPaise: 0,
      generationBatchId: batchId,
      policySnapshot: policySnapshot(policies),
      createdBy: actor.userId,
    });
    for (const c of plan.concessions) {
      concessions.push({ type: 'NEW_ADMISSION', studentId: plan.studentId, invoiceId: _id, generationBatchId: batchId, approvedBy: actor.userId, ...c });
    }
  });
  if (invoices.length) await FeeInvoice.insertMany(invoices, { session });
  if (concessions.length) await Concession.insertMany(concessions, { session });
}

/** Writes many plans in chunked transactions (a bulk run is too big for one). */
export async function insertPlans(ctx, tenant, args) {
  for (let at = 0; at < args.plans.length; at += CHUNK) {
    const plans = args.plans.slice(at, at + CHUNK);
    await withTransaction(ctx, (session) => writePlans(tenant, session, { ...args, plans }));
  }
}

/** Cancels everything a batch wrote (used when a run fails half way). Bills are never deleted. */
export async function compensate(tenant, batchId, reason) {
  const now = new Date();
  await tenant.models.FeeInvoice.updateMany({ generationBatchId: batchId, isLive: true }, { $set: { isLive: false, status: 'CANCELLED', cancelledAt: now, cancelReason: reason } });
  await tenant.models.Concession.updateMany({ generationBatchId: batchId, revokedAt: null }, { $set: { revokedAt: now, revokeReason: reason } });
}

export const isDuplicate = (err) => err?.code === 11000 || err?.writeErrors?.some?.((e) => e.code === 11000) || err?.cause?.code === 11000;

export async function generateFees(ctx, tenant, actor, input, meta) {
  const data = parseWith(generateSchema, input);
  const year = await resolveYear(tenant, data.academicYearId);
  const { start, periods } = validatePeriods(year, data.periodFrom, data.periodTo);
  const policies = await getFeePolicies(tenant);

  const [structures, classes] = await Promise.all([tenant.models.FeeStructure.find({ academicYearId: year._id }).lean(), tenant.models.SchoolClass.find({ isActive: true }).sort({ order: 1 }).lean()]);
  const structureOf = new Map(structures.map((s) => [String(s.classId), s]));
  const scopeClasses = data.classIds ? classes.filter((c) => data.classIds.includes(String(c._id))) : classes;
  if (data.classIds && scopeClasses.length !== new Set(data.classIds).size) throw Errors.validation([{ path: 'classIds', message: 'Choose active classes' }]);

  const enrolled = await loadEnrolledStudents(tenant, year, { classIds: scopeClasses.map((c) => String(c._id)), sectionIds: data.sectionIds });
  const missing = new Set();
  const billable = [];
  for (const row of enrolled) {
    if (structureOf.has(String(row.enrollment.classId))) billable.push(row);
    else missing.add(String(row.enrollment.classId));
  }
  const missingStructures = classes.filter((c) => missing.has(String(c._id))).map((c) => c.name);

  const { FeeInvoice } = tenant.models;
  const studentIds = billable.map((r) => r.student._id);
  const existing = new Set();
  const hasPrevDue = new Set();
  for (let at = 0; at < studentIds.length; at += 2000) {
    const ids = studentIds.slice(at, at + 2000);
    for (const e of await FeeInvoice.find({ studentId: { $in: ids }, billingPeriod: { $in: periods }, kind: 'MONTHLY', isLive: true }, { studentId: 1, billingPeriod: 1 }).lean()) {
      existing.add(`${e.studentId}|${e.billingPeriod}`);
    }
    for (const id of await FeeInvoice.distinct('studentId', { studentId: { $in: ids }, isLive: true, 'lines.type': 'PREV_DUE' })) hasPrevDue.add(String(id));
  }

  const plans = [];
  let alreadyBilled = 0;
  const studentsBilled = new Set();
  for (const { enrollment, student } of billable) {
    const structure = structureOf.get(String(enrollment.classId));
    const newAdmission = String(student.admissionAcademicYearId) === String(year._id);
    let prevDuePending = student.previousDuesPaise > 0 && !hasPrevDue.has(String(student._id));
    for (const period of periods) {
      if (existing.has(`${student._id}|${period}`)) {
        alreadyBilled += 1;
        continue;
      }
      const plan = planInvoice({ structure, student, period, sessionStartPeriod: start, policies, newAdmission });
      if (!plan) continue;
      const lines = [...plan.lines];
      if (prevDuePending) {
        lines.push({ headName: 'Previous dues', type: 'PREV_DUE', amountPaise: student.previousDuesPaise });
        prevDuePending = false;
      }
      plans.push({ studentId: student._id, enrollmentId: enrollment._id, classId: enrollment.classId, sectionId: enrollment.sectionId, period, lines, concessions: plan.concessions, totals: totalsFor(lines, plan.concessions) });
      studentsBilled.add(String(student._id));
    }
  }

  const summary = {
    academicYear: year.name,
    periods,
    students: studentsBilled.size,
    invoices: plans.length,
    alreadyBilled,
    concessions: sum(plans.map((p) => p.concessions.length)),
    grossPaise: sum(plans.map((p) => p.totals.grossPaise)),
    concessionPaise: sum(plans.map((p) => p.totals.concessionPaise)),
    missingStructures,
  };
  if (data.dryRun) return { dryRun: true, ...summary };
  if (!plans.length) throw new AppError(409, 'NOTHING_TO_GENERATE', alreadyBilled ? 'Fees for these months are already generated' : 'No student has anything to be billed for these months', missingStructures.length ? [{ path: 'classIds', message: `No fee structure for: ${missingStructures.join(', ')}` }] : undefined);

  const batch = await tenant.models.FeeGenerationBatch.create({
    kind: 'BULK',
    academicYearId: year._id,
    periods,
    classIds: data.classIds?.map((id) => new mongoose.Types.ObjectId(id)),
    sectionIds: data.sectionIds?.map((id) => new mongoose.Types.ObjectId(id)),
    dueDay: data.dueDay,
    createdBy: actor.userId,
  });
  try {
    await insertPlans(ctx, tenant, { year, batchId: batch._id, actor, plans, dueDay: data.dueDay, policies });
  } catch (err) {
    await compensate(tenant, batch._id, 'Generation failed');
    await tenant.models.FeeGenerationBatch.updateOne({ _id: batch._id }, { $set: { status: 'FAILED', failureReason: String(err.message).slice(0, 300) } });
    if (isDuplicate(err)) throw Errors.conflict('Fees for some of these students were generated at the same moment. Nothing was kept; please try again.');
    throw err;
  }
  await tenant.models.FeeGenerationBatch.updateOne(
    { _id: batch._id },
    { $set: { status: 'COMPLETED', counts: { students: summary.students, invoices: summary.invoices, concessions: summary.concessions, alreadyBilled }, grossPaise: summary.grossPaise, concessionPaise: summary.concessionPaise } }
  );
  await auditTenant(tenant, meta, {
    action: 'FEES_GENERATED',
    actorId: actor.userId,
    actorRole: actor.role,
    entityType: 'FeeGenerationBatch',
    entityId: batch._id,
    metadata: { academicYear: year.name, periods: [periods[0], periods.at(-1)], students: summary.students, invoices: summary.invoices, grossPaise: summary.grossPaise, concessionPaise: summary.concessionPaise },
  });
  return { dryRun: false, batchId: String(batch._id), ...summary };
}

/** A run that started long ago and never finished (the server stopped part way): its bills must be undoable. */
const STALE_RUN_MS = 15 * 60 * 1000;
const isIncomplete = (b) => b.status === 'RUNNING' && Date.now() - new Date(b.createdAt).getTime() > STALE_RUN_MS;

export function batchView(b) {
  const incomplete = isIncomplete(b);
  return {
    id: String(b._id),
    kind: b.kind,
    status: incomplete ? 'INCOMPLETE' : b.status,
    periods: b.periods.length > 1 ? [b.periods[0], b.periods.at(-1)] : b.periods,
    counts: b.counts,
    grossPaise: b.grossPaise ?? 0,
    concessionPaise: b.concessionPaise ?? 0,
    createdAt: b.createdAt,
    undoneAt: b.undoneAt ?? null,
    undoReason: b.undoReason ?? null,
    undoable: b.kind === 'BULK' && (b.status === 'COMPLETED' || incomplete),
  };
}

export async function listBatches(tenant) {
  const batches = await tenant.models.FeeGenerationBatch.find({
    $or: [{ status: { $in: ['COMPLETED', 'UNDONE'] } }, { status: 'RUNNING', createdAt: { $lt: new Date(Date.now() - STALE_RUN_MS) } }],
  })
    .sort({ createdAt: -1 })
    .limit(30)
    .lean();
  return batches.map(batchView);
}

const undoSchema = z.object({ reason: z.string().trim().min(3, 'Enter a reason').max(300) });

/** Bills of a batch that can no longer be cancelled silently: paid, or adjusted by hand (counted on the bill, so no large lookups). */
const blockers = (FeeInvoice, batchId, session) =>
  Promise.all([
    FeeInvoice.countDocuments({ generationBatchId: batchId, isLive: true, paidPaise: { $gt: 0 } }).session(session ?? null),
    FeeInvoice.countDocuments({ generationBatchId: batchId, isLive: true, manualConcessionCount: { $gt: 0 } }).session(session ?? null),
  ]);

/** Undo Last Generation: only while nothing in the batch has been paid or adjusted by hand. An unfinished run can be cleaned up the same way. */
export async function undoGeneration(ctx, tenant, actor, id, input, meta) {
  const { reason } = parseWith(undoSchema, input);
  if (!OBJECT_ID_PATTERN.test(String(id))) throw Errors.notFound('Generation not found');
  const { FeeGenerationBatch, FeeInvoice, Concession } = tenant.models;
  const batch = await FeeGenerationBatch.findById(id).lean();
  if (!batch) throw Errors.notFound('Generation not found');
  if (batch.status === 'UNDONE') throw Errors.conflict('This generation was already undone');
  if (batch.kind !== 'BULK' || !(batch.status === 'COMPLETED' || isIncomplete(batch))) throw Errors.conflict('Only a completed bulk generation can be undone');
  const claimFrom = batch.status;

  const describe = ([paid, adjusted]) => [...(paid ? [`${paid} bill(s) already have a payment`] : []), ...(adjusted ? [`${adjusted} bill(s) have a write-off or concession added by hand`] : [])];
  const problems = describe(await blockers(FeeInvoice, batch._id));
  if (problems.length) throw new AppError(409, 'UNDO_BLOCKED', 'This generation can no longer be undone', problems);

  const now = new Date();
  await withTransaction(ctx, async (session) => {
    const claimed = await FeeGenerationBatch.updateOne({ _id: batch._id, status: claimFrom }, { $set: { status: 'UNDONE', undoneAt: now, undoneBy: actor.userId, undoReason: reason } }, { session });
    if (claimed.modifiedCount !== 1) throw Errors.conflict('This generation was already undone');
    // Checked again inside the transaction: a payment or write-off may have arrived since the first check.
    const late = describe(await blockers(FeeInvoice, batch._id, session));
    if (late.length) throw new AppError(409, 'UNDO_BLOCKED', 'This generation can no longer be undone', late);
    await FeeInvoice.updateMany({ generationBatchId: batch._id, isLive: true }, { $set: { isLive: false, status: 'CANCELLED', cancelledAt: now, cancelledBy: actor.userId, cancelReason: `Generation undone: ${reason}` }, $inc: { version: 1 } }, { session });
    await Concession.updateMany({ generationBatchId: batch._id, revokedAt: null }, { $set: { revokedAt: now, revokedBy: actor.userId, revokeReason: `Generation undone: ${reason}` } }, { session });
  });
  await auditTenant(tenant, meta, { action: 'FEES_GENERATION_UNDONE', actorId: actor.userId, actorRole: actor.role, entityType: 'FeeGenerationBatch', entityId: batch._id, reason, metadata: batch.counts });
  return batchView({ ...batch, status: 'UNDONE', undoneAt: now, undoReason: reason });
}