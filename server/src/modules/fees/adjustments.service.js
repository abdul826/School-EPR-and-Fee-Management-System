import { z } from 'zod';
import { AppError, Errors } from '../../lib/errors.js';
import { auditTenant } from '../../lib/audit.js';
import { daysInMonth } from '../../lib/billing.js';
import { isoDate, objectId, requiredText, todayIST } from '../../lib/fields.js';
import { paise, percentOf, positivePaise } from '../../lib/money.js';
import { OBJECT_ID_PATTERN, parseWith } from '../../lib/validate.js';
import { withTransaction } from '../../lib/transaction.js';
import { nextSequence } from '../../db/tenant/models/Counter.js';
import { assertEditable } from './billLock.js';
import { resolveYear } from './generation.service.js';

const audit = (tenant, actor, meta, action, entityType, entityId, metadata, reason) =>
  auditTenant(tenant, meta, { action, actorId: actor.userId, actorRole: actor.role, entityType, entityId, metadata, reason });

const statusOf = (paidPaise, balancePaise) => (balancePaise === 0 ? 'PAID' : paidPaise > 0 ? 'PARTIAL' : 'UNPAID');

async function loadInvoice(tenant, id) {
  if (!OBJECT_ID_PATTERN.test(String(id))) throw Errors.notFound('Bill not found');
  const invoice = await tenant.models.FeeInvoice.findById(id).lean();
  if (!invoice) throw Errors.notFound('Bill not found');
  return invoice;
}

// ---------- extra charges (FR-020) ----------

const extraSchema = z.object({
  studentId: objectId,
  description: requiredText(80, 'Enter what the charge is for').refine((v) => v.length >= 2, 'Enter what the charge is for'),
  feeHeadId: objectId.optional(),
  amountPaise: positivePaise,
  dueDate: isoDate.optional(),
  note: z.string().trim().max(300).optional(),
});

/** A one-off charge (tie, belt, registration fee…) becomes its own bill, so paid monthly bills are never touched. */
export async function addExtraCharge(ctx, tenant, actor, input, meta) {
  const data = parseWith(extraSchema, input);
  const { Student, StudentEnrollment, FeeHead, FeeInvoice } = tenant.models;
  const student = await Student.findOne({ _id: data.studentId, deletedAt: null }).lean();
  if (!student) throw Errors.notFound('Student not found');
  if (student.status !== 'ACTIVE') throw Errors.conflict('Charges can be added only for current students');
  const year = await resolveYear(tenant);
  const enrollment = await StudentEnrollment.findOne({ studentId: student._id, academicYearId: year._id, status: 'ENROLLED' }).lean();
  if (!enrollment) throw Errors.conflict('The student is not enrolled in the current session');
  const head = data.feeHeadId ? await FeeHead.findOne({ _id: data.feeHeadId, isActive: true }).lean() : null;
  if (data.feeHeadId && !head) throw Errors.validation([{ path: 'feeHeadId', message: 'Choose an active fee head' }]);

  const period = todayIST().slice(0, 7);
  const dueDate = data.dueDate ?? `${period}-${String(daysInMonth(period)).padStart(2, '0')}`;
  const seq = await nextSequence(tenant, `invoice:${year.name}`);
  const invoice = await FeeInvoice.create({
    invoiceNo: `INV-${year.name}-${String(seq).padStart(6, '0')}`,
    kind: 'EXTRA',
    studentId: student._id,
    enrollmentId: enrollment._id,
    academicYearId: year._id,
    classId: enrollment.classId,
    sectionId: enrollment.sectionId,
    billingPeriod: period,
    dueDate,
    lines: [{ headId: head?._id, headName: data.description, type: 'EXTRA', amountPaise: data.amountPaise }],
    grossPaise: data.amountPaise,
    concessionPaise: 0,
    netPaise: data.amountPaise,
    paidPaise: 0,
    balancePaise: data.amountPaise,
    status: 'UNPAID',
    note: data.note,
    createdBy: actor.userId,
  });
  await audit(tenant, actor, meta, 'EXTRA_CHARGE_ADDED', 'FeeInvoice', invoice._id, { studentId: String(student._id), description: data.description, amountPaise: data.amountPaise, invoiceNo: invoice.invoiceNo }, data.note);
  return { id: String(invoice._id), invoiceNo: invoice.invoiceNo, billingPeriod: period, dueDate, amountPaise: data.amountPaise };
}

// ---------- write-off and concessions (FR-022) ----------

const concessionSchema = z
  .object({
    type: z.enum(['WRITE_OFF', 'MANUAL']),
    amountPaise: paise.optional(),
    percentBp: z.number().int().min(1).max(10_000).optional(),
    reason: z.string().trim().min(3, 'Enter a reason').max(300),
  })
  .refine((v) => v.amountPaise === undefined || v.percentBp === undefined, { path: ['percentBp'], message: 'Give either an amount or a percentage' })
  .refine((v) => v.type === 'WRITE_OFF' || v.amountPaise !== undefined || v.percentBp !== undefined, { path: ['amountPaise'], message: 'Enter an amount or a percentage' });

/**
 * Takes an amount off what is still owed on a bill, as a recorded concession (never a silent price change).
 * "Write off" without an amount clears the whole balance; a percentage applies to the balance. Lines and
 * payments are untouched, so this is allowed on a part-paid bill too.
 */
export async function addConcession(ctx, tenant, actor, invoiceId, input, meta) {
  const data = parseWith(concessionSchema, input);
  const invoice = await loadInvoice(tenant, invoiceId);
  if (!invoice.isLive) throw Errors.conflict('This bill is cancelled');
  if (invoice.balancePaise <= 0) throw Errors.conflict('Nothing is owed on this bill');

  const amount = data.percentBp ? percentOf(invoice.balancePaise, data.percentBp) : (data.amountPaise ?? invoice.balancePaise);
  if (amount < 1) throw Errors.validation([{ path: 'amountPaise', message: 'The concession is less than ₹1' }]);
  if (amount > invoice.balancePaise) throw Errors.validation([{ path: 'amountPaise', message: 'The concession is more than what is owed on this bill' }]);

  const concession = await withTransaction(ctx, async (session) => {
    const balancePaise = invoice.balancePaise - amount;
    const updated = await tenant.models.FeeInvoice.updateOne(
      { _id: invoice._id, version: invoice.version, isLive: true },
      { $set: { balancePaise, netPaise: invoice.netPaise - amount, concessionPaise: invoice.concessionPaise + amount, status: statusOf(invoice.paidPaise, balancePaise) }, $inc: { version: 1, manualConcessionCount: 1 } },
      { session }
    );
    if (updated.modifiedCount !== 1) throw Errors.conflict('The bill was changed at the same time. Reload and try again.');
    const [created] = await tenant.models.Concession.create(
      [{ type: data.type, studentId: invoice.studentId, invoiceId: invoice._id, amountPaise: amount, percentBp: data.percentBp, reason: data.reason, approvedBy: actor.userId }],
      { session }
    );
    return created;
  });
  await audit(tenant, actor, meta, data.type === 'WRITE_OFF' ? 'FEE_WRITTEN_OFF' : 'FEE_CONCESSION_ADDED', 'FeeInvoice', invoice._id, { invoiceNo: invoice.invoiceNo, amountPaise: amount, percentBp: data.percentBp ?? null, balanceBefore: invoice.balancePaise }, data.reason);
  return { id: String(concession._id), type: data.type, amountPaise: amount, balancePaise: invoice.balancePaise - amount, status: statusOf(invoice.paidPaise, invoice.balancePaise - amount) };
}

const revokeSchema = z.object({ reason: z.string().trim().min(3, 'Enter a reason').max(300) });

/** Reverses a hand-made concession or write-off. New-admission concessions follow their bill (regenerate or undo). */
export async function revokeConcession(ctx, tenant, actor, id, input, meta) {
  const { reason } = parseWith(revokeSchema, input);
  if (!OBJECT_ID_PATTERN.test(String(id))) throw Errors.notFound('Concession not found');
  const concession = await tenant.models.Concession.findById(id).lean();
  if (!concession) throw Errors.notFound('Concession not found');
  if (concession.revokedAt) throw Errors.conflict('This concession was already reversed');
  if (concession.type === 'NEW_ADMISSION') throw Errors.conflict('A new-admission concession is removed by regenerating or undoing the bill');
  const invoice = await loadInvoice(tenant, concession.invoiceId);
  if (!invoice.isLive) throw Errors.conflict('This bill is cancelled');

  await withTransaction(ctx, async (session) => {
    const claimed = await tenant.models.Concession.updateOne({ _id: concession._id, revokedAt: null }, { $set: { revokedAt: new Date(), revokedBy: actor.userId, revokeReason: reason } }, { session });
    if (claimed.modifiedCount !== 1) throw Errors.conflict('This concession was already reversed');
    const balancePaise = invoice.balancePaise + concession.amountPaise;
    const updated = await tenant.models.FeeInvoice.updateOne(
      { _id: invoice._id, version: invoice.version },
      { $set: { balancePaise, netPaise: invoice.netPaise + concession.amountPaise, concessionPaise: invoice.concessionPaise - concession.amountPaise, status: statusOf(invoice.paidPaise, balancePaise) }, $inc: { version: 1, manualConcessionCount: -1 } },
      { session }
    );
    if (updated.modifiedCount !== 1) throw Errors.conflict('The bill was changed at the same time. Reload and try again.');
  });
  await audit(tenant, actor, meta, 'FEE_CONCESSION_REVOKED', 'FeeInvoice', invoice._id, { invoiceNo: invoice.invoiceNo, amountPaise: concession.amountPaise, type: concession.type }, reason);
  return { revoked: true, balancePaise: invoice.balancePaise + concession.amountPaise };
}

// ---------- cancelling a bill ----------

/** Cancels a bill raised by mistake. Refused while it has a payment (bill lock). */
export async function cancelInvoice(ctx, tenant, actor, id, input, meta) {
  const { reason } = parseWith(revokeSchema, input);
  const invoice = await loadInvoice(tenant, id);
  assertEditable(invoice);
  const now = new Date();
  await withTransaction(ctx, async (session) => {
    const done = await tenant.models.FeeInvoice.updateOne(
      { _id: invoice._id, isLive: true, paidPaise: 0 },
      { $set: { isLive: false, status: 'CANCELLED', cancelledAt: now, cancelledBy: actor.userId, cancelReason: reason }, $inc: { version: 1 } },
      { session }
    );
    if (done.modifiedCount !== 1) throw new AppError(409, 'BILL_LOCKED', 'This bill has a payment. Void the payment first to change it.');
    await tenant.models.Concession.updateMany({ invoiceId: invoice._id, revokedAt: null }, { $set: { revokedAt: now, revokedBy: actor.userId, revokeReason: `Bill cancelled: ${reason}` } }, { session });
  });
  await audit(tenant, actor, meta, 'FEE_INVOICE_CANCELLED', 'FeeInvoice', invoice._id, { invoiceNo: invoice.invoiceNo, kind: invoice.kind, netPaise: invoice.netPaise }, reason);
  return { cancelled: true };
}
