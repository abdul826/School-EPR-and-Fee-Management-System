import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { z } from 'zod';
import { AppError, Errors } from '../../lib/errors.js';
import { auditTenant } from '../../lib/audit.js';
import { PERIOD_PATTERN, computeLateFee } from '../../lib/billing.js';
import { isoDate, objectId, optionalText, requiredText, todayIST } from '../../lib/fields.js';
import { positivePaise, sum } from '../../lib/money.js';
import { OBJECT_ID_PATTERN, parseWith } from '../../lib/validate.js';
import { withTransaction } from '../../lib/transaction.js';
import { nextSequence } from '../../db/tenant/models/Counter.js';
import { getFeePolicies } from '../fees/feePolicies.service.js';
import { resolveYear } from '../fees/generation.service.js';
import { readReceiptToken, receiptToken } from './receiptToken.js';

const DAY_MS = 86_400_000;

export const paymentSettingsView = (p = {}) => ({ upiVpa: p.upiVpa ?? null, upiPayeeName: p.upiPayeeName ?? null, receiptPrefix: p.receiptPrefix ?? 'RCP' });

const statusOf = (paidPaise, balancePaise) => (balancePaise === 0 ? 'PAID' : paidPaise > 0 ? 'PARTIAL' : 'UNPAID');

/**
 * FIFO allocation (FR-022). The credit wallet is used first, then the cash received; the oldest dues are settled
 * first. Any cash left over becomes advance credit. A bill's late fee is frozen onto it by the payment that
 * first settles it (computed on the payment date), so a backdated payment gets the late fee of that date.
 * Pure: no database access.
 */
export function planAllocation({ invoices, cashPaise, creditPaise, lateFeePolicy, paymentDate }) {
  let pool = cashPaise + creditPaise;
  const allocations = [];
  for (const invoice of invoices) {
    if (pool <= 0) break;
    const lateFeePaise = invoice.lateFeeFrozen ? 0 : computeLateFee({ policy: lateFeePolicy, dueDate: invoice.dueDate, balancePaise: invoice.balancePaise, asOf: paymentDate }).lateFeePaise;
    const due = invoice.balancePaise + lateFeePaise;
    const appliedPaise = Math.min(due, pool);
    if (appliedPaise <= 0) continue;
    pool -= appliedPaise;
    allocations.push({ invoice, lateFeeAddedPaise: lateFeePaise, appliedPaise, balanceAfterPaise: due - appliedPaise });
  }
  const totalApplied = sum(allocations.map((a) => a.appliedPaise));
  const creditUsedPaise = Math.min(creditPaise, totalApplied);
  const creditAddedPaise = cashPaise - (totalApplied - creditUsedPaise);
  return { allocations, totalApplied, creditUsedPaise, creditAddedPaise };
}

// ---------- idempotency (ADR-009) ----------

const hashOf = (value) => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');

/** Students created before Phase 5 have no wallet field yet; a missing field counts as 0 in the optimistic-lock filter. */
const walletGuard = (balance) => (balance === 0 ? { $in: [0, null] } : balance);

/** Stores the finished response (inside the money transaction) so a failure after the commit can never release the key and allow a second payment. */
const markDone = (tenant, key, scope, response, session) =>
  tenant.models.IdempotencyKey.updateOne({ key, scope }, { $set: { status: 'DONE', response: JSON.parse(JSON.stringify(response)) } }, session ? { session } : {});

async function claimKey(tenant, key, scope, requestHash) {
  const { IdempotencyKey } = tenant.models;
  try {
    await IdempotencyKey.create({ key, scope, requestHash, expiresAt: new Date(Date.now() + 2 * DAY_MS) });
    return { claimed: true };
  } catch (err) {
    if (err?.code !== 11000) throw err;
  }
  const existing = await IdempotencyKey.findOne({ key, scope }).lean();
  if (!existing) return claimKey(tenant, key, scope, requestHash);
  if (existing.requestHash !== requestHash) throw new AppError(422, 'IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was already used for a different request');
  if (existing.status === 'DONE') return { claimed: false, response: existing.response };
  throw new AppError(409, 'REQUEST_IN_PROGRESS', 'The same request is still being processed. Please wait a moment.');
}

/** Runs `work` once per key; a repeat returns the first response (marked `replayed`). */
export async function idempotent(tenant, key, scope, body, work) {
  if (!key || !/^[A-Za-z0-9_-]{8,100}$/.test(key)) throw Errors.validation([{ path: 'Idempotency-Key', message: 'Send an Idempotency-Key header of 8–100 letters, digits, _ or -' }]);
  const claim = await claimKey(tenant, key, scope, hashOf(body));
  if (!claim.claimed) return { ...claim.response, replayed: true };
  try {
    const response = await work();
    await tenant.models.IdempotencyKey.updateOne({ key, scope }, { $set: { status: 'DONE', response: JSON.parse(JSON.stringify(response)) } });
    return response;
  } catch (err) {
    await tenant.models.IdempotencyKey.deleteOne({ key, scope, status: 'IN_PROGRESS' });
    throw err;
  }
}

// ---------- views ----------

export const paymentView = (p) => ({
  id: String(p._id),
  studentId: String(p.studentId),
  method: p.method,
  status: p.status,
  amountPaise: p.amountPaise,
  paymentDate: p.paymentDate,
  utr: p.utr ?? null,
  cheque: p.cheque?.number ? { number: p.cheque.number, bank: p.cheque.bank ?? null, chequeDate: p.cheque.chequeDate ?? null } : null,
  note: p.note ?? null,
  allocations: (p.allocations ?? []).map((a) => ({ invoiceId: String(a.invoiceId), invoiceNo: a.invoiceNo, billingPeriod: a.billingPeriod, label: a.label, appliedPaise: a.appliedPaise, lateFeeAddedPaise: a.lateFeeAddedPaise, balanceAfterPaise: a.balanceAfterPaise })),
  creditAddedPaise: p.creditAddedPaise ?? 0,
  creditUsedPaise: p.creditUsedPaise ?? 0,
  receiptId: p.receiptId ? String(p.receiptId) : null,
  receiptNo: p.receiptNo ?? null,
  collectedByName: p.collectedByName ?? null,
  void: p.void?.at ? { at: p.void.at, reason: p.void.reason } : null,
  online: p.razorpay?.paymentId ? { orderId: p.razorpay.orderId, paymentId: p.razorpay.paymentId } : null,
  refund: p.refund?.at ? { at: p.refund.at, reason: p.refund.reason } : null,
  bounce: p.bounce?.at ? { at: p.bounce.at, reason: p.bounce.reason } : null,
  createdAt: p.createdAt,
});

const billLabel = (invoice) => (invoice.kind === 'EXTRA' ? (invoice.lines[0]?.headName ?? 'Charge') : invoice.billingPeriod);

// ---------- collecting ----------

const collectSchema = z
  .object({
    studentId: objectId,
    amountPaise: positivePaise,
    method: z.enum(['CASH', 'UPI', 'CHEQUE']),
    paymentDate: isoDate.optional(),
    upTo: z.string().regex(PERIOD_PATTERN, 'Choose a month (YYYY-MM)').optional(),
    utr: optionalText(60),
    note: optionalText(300),
    cheque: z.object({ number: requiredText(30, 'Enter the cheque number'), bank: optionalText(60), chequeDate: isoDate.optional() }).optional(),
  })
  .superRefine((v, ctx) => {
    if (v.method === 'CHEQUE' && !v.cheque) ctx.addIssue({ code: 'custom', path: ['cheque', 'number'], message: 'Enter the cheque number' });
    if (v.method !== 'CHEQUE' && v.cheque) ctx.addIssue({ code: 'custom', path: ['cheque'], message: 'Cheque details are only for a cheque payment' });
    if (v.method === 'CASH' && v.utr) ctx.addIssue({ code: 'custom', path: ['utr'], message: 'A reference number is only for UPI or cheque payments' });
  });

/** Everything a payment needs to know about a student, loaded once. */
export async function loadContext(tenant, studentId, year) {
  const { Student, StudentEnrollment, SchoolClass, Section } = tenant.models;
  const student = await Student.findOne({ _id: studentId, deletedAt: null }).lean();
  if (!student) throw Errors.notFound('Student not found');
  const enrollment = (await StudentEnrollment.findOne({ studentId: student._id, academicYearId: year._id }).lean()) ?? (await StudentEnrollment.findOne({ studentId: student._id }).sort({ createdAt: -1 }).lean());
  const [cls, section] = enrollment ? await Promise.all([SchoolClass.findById(enrollment.classId, { name: 1 }).lean(), Section.findById(enrollment.sectionId, { name: 1 }).lean()]) : [null, null];
  return { student, enrollment, className: cls?.name ?? null, sectionName: section?.name ?? null };
}

export async function openInvoices(tenant, studentId, session) {
  return tenant.models.FeeInvoice.find({ studentId, isLive: true, status: { $in: ['UNPAID', 'PARTIAL'] } })
    .sort({ billingPeriod: 1, invoiceNo: 1 })
    .session(session ?? null)
    .lean();
}

/** Applies the plan to the bills, the wallet and the ledger, and issues the receipt. Runs inside the caller's transaction. */
export async function settleInTransaction(tenant, session, { payment, plan, student, year, studentContext, actor, open, policies }) {
  const { FeeInvoice, Student, CreditLedger, Receipt, Payment } = tenant.models;
  if (plan.allocations.length) {
    const ops = plan.allocations.map(({ invoice, lateFeeAddedPaise, appliedPaise }) => {
      const balancePaise = invoice.balancePaise + lateFeeAddedPaise - appliedPaise;
      const paidPaise = invoice.paidPaise + appliedPaise;
      return {
        updateOne: {
          filter: { _id: invoice._id, version: invoice.version ?? 0, isLive: true, balancePaise: invoice.balancePaise },
          update: {
            $set: {
              grossPaise: invoice.grossPaise + lateFeeAddedPaise,
              netPaise: invoice.netPaise + lateFeeAddedPaise,
              balancePaise,
              paidPaise,
              status: statusOf(paidPaise, balancePaise),
              lateFeeFrozen: Boolean(invoice.lateFeeFrozen) || lateFeeAddedPaise > 0,
            },
            ...(lateFeeAddedPaise > 0 ? { $push: { lines: { headName: 'Late fee', type: 'LATE_FEE', amountPaise: lateFeeAddedPaise } } } : {}),
            $inc: { version: 1 },
          },
        },
      };
    });
    const done = await FeeInvoice.bulkWrite(ops, { session, ordered: true });
    if (done.modifiedCount !== ops.length) throw Errors.conflict('The bills of this student were changed at the same moment. Nothing was saved; please try again.');
  }

  const walletChange = plan.creditAddedPaise - plan.creditUsedPaise;
  const before = student.creditBalancePaise ?? 0;
  if (walletChange !== 0) {
    const moved = await Student.updateOne({ _id: student._id, creditBalancePaise: walletGuard(before) }, { $inc: { creditBalancePaise: walletChange } }, { session });
    if (moved.modifiedCount !== 1) throw Errors.conflict('The advance credit of this student changed at the same moment. Please try again.');
  }
  let balance = before;
  const entries = [];
  if (plan.creditUsedPaise > 0) entries.push({ type: 'USED', amountPaise: plan.creditUsedPaise, balanceAfterPaise: (balance -= plan.creditUsedPaise) });
  if (plan.creditAddedPaise > 0) entries.push({ type: 'ADDED', amountPaise: plan.creditAddedPaise, balanceAfterPaise: (balance += plan.creditAddedPaise) });
  if (entries.length) await CreditLedger.insertMany(entries.map((e) => ({ ...e, studentId: student._id, paymentId: payment._id, createdBy: actor.userId })), { session });

  const outstandingAfter = sum(open.map((i) => i.balancePaise)) + sum(plan.allocations.map((a) => a.lateFeeAddedPaise)) - plan.totalApplied;
  const settings = (await tenant.models.SchoolSettings.findOne({ singletonKey: 'settings' }, { payments: 1, branding: 1 }).session(session).lean()) ?? {};
  const serial = await nextSequence(tenant, `receipt:${year.name}`, { session });
  const receiptNo = `${settings.payments?.receiptPrefix ?? 'RCP'}-${String(serial).padStart(5, '0')}`;
  const allocations = plan.allocations.map((a) => ({ invoiceId: a.invoice._id, invoiceNo: a.invoice.invoiceNo, billingPeriod: a.invoice.billingPeriod, label: billLabel(a.invoice), appliedPaise: a.appliedPaise, lateFeeAddedPaise: a.lateFeeAddedPaise, balanceAfterPaise: a.balanceAfterPaise }));
  const branding = settings.branding ?? {};
  const [receipt] = await Receipt.create(
    [
      {
        academicYearId: year._id,
        receiptSerial: serial,
        receiptNo,
        paymentId: payment._id,
        studentId: student._id,
        issuedBy: actor.userId,
        snapshot: {
          school: { name: branding.name, address: branding.address, phone: branding.phone, logoUrl: branding.logoUrl },
          student: { name: [student.firstName, student.lastName].filter(Boolean).join(' '), admissionNo: student.admissionNo, fatherName: student.guardian?.fatherName ?? student.guardian?.name ?? null, className: studentContext.className, sectionName: studentContext.sectionName },
          academicYear: year.name,
          method: payment.method,
          paymentDate: payment.paymentDate,
          utr: payment.utr ?? null,
          cheque: payment.cheque?.number ? payment.cheque : null,
          note: payment.note ?? null,
          cashier: payment.method === 'RAZORPAY' ? 'Online payment (Razorpay)' : (actor.user?.fullName ?? 'Office'),
          amountPaise: payment.amountPaise,
          creditUsedPaise: plan.creditUsedPaise,
          creditAddedPaise: plan.creditAddedPaise,
          settlement: allocations.map((a) => ({ label: a.label, invoiceNo: a.invoiceNo, appliedPaise: a.appliedPaise, lateFeeAddedPaise: a.lateFeeAddedPaise, balanceAfterPaise: a.balanceAfterPaise })),
          balanceDuePaise: outstandingAfter,
        },
      },
    ],
    { session }
  );
  await Payment.updateOne(
    { _id: payment._id },
    { $set: { allocations, creditAddedPaise: plan.creditAddedPaise, creditUsedPaise: plan.creditUsedPaise, receiptId: receipt._id, receiptNo, receiptSerial: serial, status: 'SUCCESS' } },
    { session }
  );
  return { receipt, receiptNo, outstandingAfter, allocations };
}

const newPayment = (data, actor, year, extra = {}) => ({
  _id: new mongoose.Types.ObjectId(),
  studentId: data.studentId,
  academicYearId: year._id,
  method: data.method,
  amountPaise: data.amountPaise,
  paymentDate: data.paymentDate,
  utr: data.utr,
  cheque: data.cheque,
  note: data.note,
  collectedBy: actor.userId,
  collectedByName: actor.user?.fullName,
  ...extra,
});

/** Collects Cash / UPI now, or records a cheque that waits for clearance (Q-05). */
export async function collectPayment(ctx, tenant, actor, input, idempotencyKey, meta) {
  const data = parseWith(collectSchema, input);
  const today = todayIST();
  data.paymentDate ??= today;
  if (data.paymentDate > today) throw Errors.validation([{ path: 'paymentDate', message: 'The payment date cannot be in the future' }]);
  return idempotent(tenant, idempotencyKey, 'payments.collect', input, async () => {
    const year = await resolveYear(tenant);
    const studentContext = await loadContext(tenant, data.studentId, year);
    const { student } = studentContext;
    const policies = await getFeePolicies(tenant);

    if (data.method === 'CHEQUE') {
      const payment = await tenant.models.Payment.create(newPayment(data, actor, year, { status: 'PENDING_CLEARANCE', idempotencyKey }));
      const response = { payment: paymentView(payment.toObject()) };
      await markDone(tenant, idempotencyKey, 'payments.collect', response);
      await auditTenant(tenant, meta, { action: 'CHEQUE_RECORDED', actorId: actor.userId, actorRole: actor.role, entityType: 'Payment', entityId: payment._id, metadata: { studentId: String(student._id), amountPaise: data.amountPaise, cheque: data.cheque?.number } });
      return response;
    }

    const open = await openInvoices(tenant, student._id);
    const dueNow = open.filter((i) => i.billingPeriod <= (data.upTo ?? today.slice(0, 7)));
    const plan = planAllocation({ invoices: dueNow, cashPaise: data.amountPaise, creditPaise: student.creditBalancePaise ?? 0, lateFeePolicy: policies.lateFee, paymentDate: data.paymentDate });
    const result = await withTransaction(ctx, async (session) => {
      const [payment] = await tenant.models.Payment.create([newPayment(data, actor, year, { status: 'SUCCESS', idempotencyKey })], { session });
      const settled = await settleInTransaction(tenant, session, { payment: payment.toObject(), plan, student, year, studentContext, actor, open, policies });
      const saved = await tenant.models.Payment.findById(payment._id).session(session).lean();
      const response = { payment: paymentView(saved), receiptId: String(saved.receiptId), balanceDuePaise: settled.outstandingAfter };
      await markDone(tenant, idempotencyKey, 'payments.collect', response, session);
      return { paymentId: payment._id, response, ...settled };
    });
    await auditTenant(tenant, meta, {
      action: 'PAYMENT_COLLECTED',
      actorId: actor.userId,
      actorRole: actor.role,
      entityType: 'Payment',
      entityId: result.paymentId,
      metadata: { studentId: String(student._id), method: data.method, amountPaise: data.amountPaise, receiptNo: result.receiptNo, applied: plan.totalApplied, creditAddedPaise: plan.creditAddedPaise, creditUsedPaise: plan.creditUsedPaise, paymentDate: data.paymentDate },
    });
    return result.response;
  });
}

// ---------- void, cheque clearance, credit settlement ----------

const reasonSchema = z.object({ reason: z.string().trim().min(3, 'Enter a reason').max(300) });
const clearSchema = z.object({ clearedDate: isoDate.optional(), upTo: z.string().regex(PERIOD_PATTERN).optional() });

export async function loadPayment(tenant, id) {
  if (!OBJECT_ID_PATTERN.test(String(id))) throw Errors.notFound('Payment not found');
  const payment = await tenant.models.Payment.findById(id).lean();
  if (!payment) throw Errors.notFound('Payment not found');
  return payment;
}

/**
 * Void (FR-026): the payment stays on record as VOIDED and everything it did is reversed in one transaction:
 * bills get their balance back (and lose the late fee this payment froze onto them), the advance-credit wallet is
 * corrected with REVERSED ledger entries, and the receipt is stamped VOID. Payments on the same bills must be
 * voided newest first; credit that was already spent cannot be taken back.
 */
/** A payment can be taken back only if nothing later depends on it (newest first) and the credit it added is still unspent. */
export async function assertReversible(tenant, payment) {
  const { Payment, Student } = tenant.models;
  const invoiceIds = payment.allocations.map((a) => a.invoiceId);
  if (invoiceIds.length && (await Payment.exists({ _id: { $gt: payment._id }, status: 'SUCCESS', 'allocations.invoiceId': { $in: invoiceIds } }))) {
    throw new AppError(409, 'VOID_BLOCKED', 'A later payment was made against the same bills. Void the later payment first.');
  }
  if (payment.creditAddedPaise > 0) {
    const student = await Student.findById(payment.studentId, { creditBalancePaise: 1 }).lean();
    if ((student?.creditBalancePaise ?? 0) < payment.creditAddedPaise) throw new AppError(409, 'VOID_BLOCKED', 'The advance credit from this payment has already been used. Void the payments that used it first.');
  }
}

/**
 * Takes a payment's effects back in one transaction: bills (and the late fee it froze), advance credit, ledger and
 * receipt. The payment stays on record as VOIDED (staff) or REFUNDED (money returned through the gateway).
 */
export async function reversePayment(ctx, tenant, actor, payment, { status, reason, refundId }) {
  const { Payment, FeeInvoice, Student, CreditLedger, Receipt } = tenant.models;
  const now = new Date();
  const refunded = status === 'REFUNDED';
  const mark = refunded ? { status, refund: { at: now, by: actor.userId, reason, refundId } } : { status, void: { at: now, by: actor.userId, reason } };
  const word = refunded ? 'refunded' : 'voided';

  await withTransaction(ctx, async (session) => {
    const claimed = await Payment.updateOne({ _id: payment._id, status: 'SUCCESS' }, { $set: mark }, { session });
    if (claimed.modifiedCount !== 1) throw Errors.conflict(`This payment is already ${word}`);

    for (const a of payment.allocations) {
      const invoice = await FeeInvoice.findById(a.invoiceId).session(session).lean();
      if (!invoice) continue;
      const paidPaise = invoice.paidPaise - a.appliedPaise;
      const balancePaise = invoice.balancePaise + a.appliedPaise - a.lateFeeAddedPaise;
      if (paidPaise < 0 || balancePaise < 0) throw Errors.conflict(`A bill changed after this payment, so it cannot be ${word} automatically`);
      const res = await FeeInvoice.updateOne(
        { _id: invoice._id, version: invoice.version ?? 0 },
        {
          $set: {
            paidPaise,
            balancePaise,
            grossPaise: invoice.grossPaise - a.lateFeeAddedPaise,
            netPaise: invoice.netPaise - a.lateFeeAddedPaise,
            status: statusOf(paidPaise, balancePaise),
            ...(a.lateFeeAddedPaise > 0 ? { lateFeeFrozen: false } : {}),
          },
          ...(a.lateFeeAddedPaise > 0 ? { $pull: { lines: { type: 'LATE_FEE' } } } : {}),
          $inc: { version: 1 },
        },
        { session }
      );
      if (res.modifiedCount !== 1) throw Errors.conflict('A bill was changed at the same moment. Please try again.');
    }

    const student = await Student.findById(payment.studentId, { creditBalancePaise: 1 }).session(session).lean();
    const before = student?.creditBalancePaise ?? 0;
    if (before < payment.creditAddedPaise) throw new AppError(409, 'VOID_BLOCKED', 'The advance credit from this payment has already been used. Void the payments that used it first.');
    const delta = payment.creditUsedPaise - payment.creditAddedPaise;
    if (delta !== 0) {
      const moved = await Student.updateOne({ _id: payment.studentId, creditBalancePaise: walletGuard(before) }, { $inc: { creditBalancePaise: delta } }, { session });
      if (moved.modifiedCount !== 1) throw Errors.conflict('The advance credit changed at the same moment. Please try again.');
    }
    let balance = before;
    const entries = [];
    if (payment.creditAddedPaise > 0) entries.push({ amountPaise: payment.creditAddedPaise, balanceAfterPaise: (balance -= payment.creditAddedPaise), note: `Credit from a ${word} payment removed` });
    if (payment.creditUsedPaise > 0) entries.push({ amountPaise: payment.creditUsedPaise, balanceAfterPaise: (balance += payment.creditUsedPaise), note: `Credit used by a ${word} payment restored` });
    if (entries.length) await CreditLedger.insertMany(entries.map((e) => ({ ...e, type: 'REVERSED', studentId: payment.studentId, paymentId: payment._id, createdBy: actor.userId })), { session });
    if (payment.receiptId) await Receipt.updateOne({ _id: payment.receiptId }, { $set: { status: 'VOID', voidedAt: now } }, { session });
  });
}

export async function voidPayment(ctx, tenant, actor, id, input, meta) {
  const { reason } = parseWith(reasonSchema, input);
  const payment = await loadPayment(tenant, id);
  if (payment.status !== 'SUCCESS') throw Errors.conflict(payment.status === 'VOIDED' ? 'This payment is already voided' : 'Only a completed payment can be voided');
  if (payment.method === 'RAZORPAY') throw new AppError(409, 'USE_REFUND', 'An online payment is returned to the parent with a refund; it cannot be voided');
  await assertReversible(tenant, payment);
  await reversePayment(ctx, tenant, actor, payment, { status: 'VOIDED', reason });
  await auditTenant(tenant, meta, { action: 'PAYMENT_VOIDED', actorId: actor.userId, actorRole: actor.role, entityType: 'Payment', entityId: payment._id, reason, metadata: { studentId: String(payment.studentId), amountPaise: payment.amountPaise, receiptNo: payment.receiptNo, creditAddedPaise: payment.creditAddedPaise, creditUsedPaise: payment.creditUsedPaise } });
  return paymentView(await tenant.models.Payment.findById(payment._id).lean());
}

/** A cheque has cleared: now it is applied FIFO like cash, on the clearance date, and the receipt is issued (Q-05, ADR-019). */
export async function clearCheque(ctx, tenant, actor, id, input, meta) {
  const data = parseWith(clearSchema, input ?? {});
  const today = todayIST();
  const clearedDate = data.clearedDate ?? today;
  if (clearedDate > today) throw Errors.validation([{ path: 'clearedDate', message: 'The clearance date cannot be in the future' }]);
  const payment = await loadPayment(tenant, id);
  if (payment.method !== 'CHEQUE' || payment.status !== 'PENDING_CLEARANCE') throw Errors.conflict('Only a cheque that is waiting for clearance can be cleared');

  const year = await resolveYear(tenant);
  const studentContext = await loadContext(tenant, payment.studentId, year);
  const { student } = studentContext;
  const policies = await getFeePolicies(tenant);
  const open = await openInvoices(tenant, student._id);
  const dueNow = open.filter((i) => i.billingPeriod <= (data.upTo ?? clearedDate.slice(0, 7)));
  const plan = planAllocation({ invoices: dueNow, cashPaise: payment.amountPaise, creditPaise: student.creditBalancePaise ?? 0, lateFeePolicy: policies.lateFee, paymentDate: clearedDate });
  const result = await withTransaction(ctx, async (session) => {
    const claimed = await tenant.models.Payment.findOneAndUpdate(
      { _id: payment._id, status: 'PENDING_CLEARANCE' },
      { $set: { paymentDate: clearedDate, clearedAt: new Date(), clearedBy: actor.userId } },
      { session, returnDocument: 'after' }
    ).lean();
    if (!claimed) throw Errors.conflict('This cheque was already cleared or bounced');
    return settleInTransaction(tenant, session, { payment: claimed, plan, student, year, studentContext, actor, open, policies });
  });
  await auditTenant(tenant, meta, { action: 'CHEQUE_CLEARED', actorId: actor.userId, actorRole: actor.role, entityType: 'Payment', entityId: payment._id, metadata: { studentId: String(student._id), amountPaise: payment.amountPaise, receiptNo: result.receiptNo, clearedDate, creditAddedPaise: plan.creditAddedPaise } });
  return { payment: paymentView(await tenant.models.Payment.findById(payment._id).lean()), receiptId: String(result.receipt._id), balanceDuePaise: result.outstandingAfter };
}

/** A bounced cheque changes nothing on the bills; it is only marked (Q-05). */
export async function bounceCheque(tenant, actor, id, input, meta) {
  const { reason } = parseWith(reasonSchema, input);
  const payment = await loadPayment(tenant, id);
  if (payment.method !== 'CHEQUE' || payment.status !== 'PENDING_CLEARANCE') throw Errors.conflict('Only a cheque that is waiting for clearance can be marked as bounced');
  const done = await tenant.models.Payment.updateOne({ _id: payment._id, status: 'PENDING_CLEARANCE' }, { $set: { status: 'BOUNCED', bounce: { at: new Date(), by: actor.userId, reason } } });
  if (done.modifiedCount !== 1) throw Errors.conflict('This cheque was already cleared or bounced');
  await auditTenant(tenant, meta, { action: 'CHEQUE_BOUNCED', actorId: actor.userId, actorRole: actor.role, entityType: 'Payment', entityId: payment._id, reason, metadata: { studentId: String(payment.studentId), amountPaise: payment.amountPaise, cheque: payment.cheque?.number } });
  return paymentView(await tenant.models.Payment.findById(payment._id).lean());
}

/**
 * Advance credit settles the dues that are already payable (up to the current month) by itself, for one student
 * or for everyone who holds credit. A settlement is a CREDIT payment with its own receipt, so it is traceable and can be voided.
 * Called after fees are generated; returns how many students were settled.
 */
export async function settleCredit(ctx, tenant, actor, { studentId } = {}, meta) {
  const holders = await tenant.models.Student.find({ creditBalancePaise: { $gt: 0 }, deletedAt: null, ...(studentId ? { _id: studentId } : {}) }, { _id: 1 }).lean();
  if (!holders.length) return { settled: 0 };
  const year = await resolveYear(tenant);
  const policies = await getFeePolicies(tenant);
  const today = todayIST();
  let settled = 0;
  for (const holder of holders) {
    const studentContext = await loadContext(tenant, holder._id, year);
    const { student } = studentContext;
    const open = await openInvoices(tenant, student._id);
    const plan = planAllocation({ invoices: open.filter((i) => i.billingPeriod <= today.slice(0, 7)), cashPaise: 0, creditPaise: student.creditBalancePaise ?? 0, lateFeePolicy: policies.lateFee, paymentDate: today });
    if (!plan.allocations.length) continue;
    try {
      const paymentId = await withTransaction(ctx, async (session) => {
        const [payment] = await tenant.models.Payment.create([newPayment({ studentId: student._id, method: 'CREDIT', amountPaise: 0, paymentDate: today, note: 'Advance credit applied automatically' }, actor, year, { status: 'SUCCESS' })], { session });
        await settleInTransaction(tenant, session, { payment: payment.toObject(), plan, student, year, studentContext, actor, open, policies });
        return payment._id;
      });
      settled += 1;
      await auditTenant(tenant, meta, { action: 'CREDIT_SETTLED', actorId: actor.userId, actorRole: actor.role, entityType: 'Payment', entityId: paymentId, metadata: { studentId: String(student._id), creditUsedPaise: plan.creditUsedPaise } });
    } catch (err) {
      if (err?.statusCode !== 409 && err?.status !== 409) throw err; // a concurrent change: the next run settles it
    }
  }
  return { settled };
}
// ---------- reading ----------

export async function getPayment(tenant, id) {
  if (!OBJECT_ID_PATTERN.test(String(id))) throw Errors.notFound('Payment not found');
  const payment = await tenant.models.Payment.findById(id).lean();
  if (!payment) throw Errors.notFound('Payment not found');
  return paymentView(payment);
}

export async function listStudentPayments(tenant, studentId) {
  if (!OBJECT_ID_PATTERN.test(String(studentId))) throw Errors.notFound('Student not found');
  if (!(await tenant.models.Student.exists({ _id: studentId, deletedAt: null }))) throw Errors.notFound('Student not found');
  const payments = await tenant.models.Payment.find({ studentId }).sort({ createdAt: -1 }).limit(200).lean();
  return payments.map(paymentView);
}

export async function getCreditLedger(tenant, studentId) {
  if (!OBJECT_ID_PATTERN.test(String(studentId))) throw Errors.notFound('Student not found');
  const student = await tenant.models.Student.findOne({ _id: studentId, deletedAt: null }, { creditBalancePaise: 1 }).lean();
  if (!student) throw Errors.notFound('Student not found');
  const entries = await tenant.models.CreditLedger.find({ studentId }).sort({ createdAt: -1 }).limit(200).lean();
  return {
    balancePaise: student.creditBalancePaise ?? 0,
    entries: entries.map((e) => ({ id: String(e._id), type: e.type, amountPaise: e.amountPaise, balanceAfterPaise: e.balanceAfterPaise, paymentId: String(e.paymentId), note: e.note ?? null, createdAt: e.createdAt })),
  };
}

// ---------- receipts ----------

export const receiptView = (r) => ({ id: String(r._id), receiptNo: r.receiptNo, receiptSerial: r.receiptSerial, paymentId: String(r.paymentId), studentId: String(r.studentId), status: r.status, issuedAt: r.issuedAt, snapshot: r.snapshot });

export async function loadReceipt(tenant, id) {
  if (!OBJECT_ID_PATTERN.test(String(id))) throw Errors.notFound('Receipt not found');
  const receipt = await tenant.models.Receipt.findById(id).lean();
  if (!receipt) throw Errors.notFound('Receipt not found');
  return receipt;
}

/** The receipt with the signed token that its QR code carries. */
export async function getReceipt(tenant, id, secret) {
  const receipt = await loadReceipt(tenant, id);
  return { ...receiptView(receipt), verifyToken: receiptToken(secret, receipt._id) };
}

/** Public check behind the QR code: says only whether the receipt is genuine and its basic facts (no student details). */
export async function verifyReceipt(tenant, secret, token) {
  const id = readReceiptToken(secret, token);
  const receipt = id ? await tenant.models.Receipt.findById(id).lean() : null;
  if (!receipt) throw Errors.notFound('This receipt could not be verified');
  const s = receipt.snapshot;
  return { valid: receipt.status === 'VALID', status: receipt.status, receiptNo: receipt.receiptNo, paymentDate: s.paymentDate, amountPaise: s.method === 'CREDIT' ? s.creditUsedPaise : s.amountPaise, method: s.method, schoolName: s.school?.name ?? null };
}

// ---------- UPI QR ----------

/** `upi://pay` link for the chosen amount, from the school's own UPI ID (Settings), or null when none is set. */
export async function upiLink(tenant, { studentId, amountPaise }) {
  const amount = Number(amountPaise);
  if (!Number.isSafeInteger(amount) || amount < 1) throw Errors.validation([{ path: 'amountPaise', message: 'Enter the amount' }]);
  const student = OBJECT_ID_PATTERN.test(String(studentId)) ? await tenant.models.Student.findOne({ _id: studentId, deletedAt: null }, { admissionNo: 1 }).lean() : null;
  if (!student) throw Errors.notFound('Student not found');
  const settings = await getPaymentSettings(tenant);
  if (!settings.upiVpa) return { configured: false, uri: null };
  // The UPI ID is validated to letters, digits and . _ - @, so it goes in as is; the free text is percent-encoded.
  const uri = `upi://pay?pa=${settings.upiVpa}&pn=${encodeURIComponent(settings.upiPayeeName ?? 'School')}&am=${(amount / 100).toFixed(2)}&cu=INR&tn=${encodeURIComponent(`Fee ${student.admissionNo}`)}`;
  return { configured: true, uri, payee: settings.upiPayeeName ?? null };
}

// ---------- payment settings (UPI QR payee, receipt prefix) ----------

const settingsSchema = z.object({
  upiVpa: z
    .string()
    .trim()
    .max(100)
    .nullish()
    .transform((v) => (v ? v : undefined))
    .refine((v) => v === undefined || /^[A-Za-z0-9._-]{2,64}@[A-Za-z][A-Za-z0-9]{1,30}$/.test(v), 'Enter a UPI ID like school@okbank'),
  upiPayeeName: optionalText(100),
  receiptPrefix: z
    .string()
    .trim()
    .min(1)
    .max(8)
    .regex(/^[A-Za-z0-9]+$/, 'Letters and digits only')
    .transform((v) => v.toUpperCase())
    .default('RCP'),
});

export async function getPaymentSettings(tenant) {
  const settings = await tenant.models.SchoolSettings.findOne({ singletonKey: 'settings' }, { payments: 1 }).lean();
  return paymentSettingsView(settings?.payments);
}

export async function updatePaymentSettings(tenant, actor, input, meta) {
  const data = parseWith(settingsSchema, input);
  const before = await getPaymentSettings(tenant);
  await tenant.models.SchoolSettings.updateOne(
    { singletonKey: 'settings' },
    {
      $set: { 'payments.receiptPrefix': data.receiptPrefix, ...(data.upiVpa ? { 'payments.upiVpa': data.upiVpa } : {}), ...(data.upiPayeeName ? { 'payments.upiPayeeName': data.upiPayeeName } : {}) },
      $unset: { ...(data.upiVpa ? {} : { 'payments.upiVpa': 1 }), ...(data.upiPayeeName ? {} : { 'payments.upiPayeeName': 1 }) },
    }
  );
  const after = await getPaymentSettings(tenant);
  await auditTenant(tenant, meta, { action: 'SETTINGS_PAYMENTS_UPDATED', actorId: actor.userId, actorRole: actor.role, entityType: 'SchoolSettings', metadata: { before, after } });
  return after;
}
