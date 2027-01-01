import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { z } from 'zod';
import { AppError, Errors } from '../../lib/errors.js';
import { auditTenant } from '../../lib/audit.js';
import { PERIOD_PATTERN, computeLateFee } from '../../lib/billing.js';
import { objectId, todayIST } from '../../lib/fields.js';
import { sum } from '../../lib/money.js';
import { safeEqual } from '../../lib/tokens.js';
import { OBJECT_ID_PATTERN, parseWith } from '../../lib/validate.js';
import { withTransaction } from '../../lib/transaction.js';
import { getFeePolicies } from '../fees/feePolicies.service.js';
import { resolveYear } from '../fees/generation.service.js';
import { loadGateway, onlinePaymentsEnabled } from '../integrations/gateway.service.js';
import { loadContext, openInvoices, paymentView, planAllocation, settleInTransaction } from './payments.service.js';

const HOUR_MS = 3_600_000;
const MIN_ORDER_PAISE = 100; // Razorpay does not accept less than Rs 1

const orderSchema = z.object({ studentId: objectId, upTo: z.string().regex(PERIOD_PATTERN, 'Choose a month (YYYY-MM)').optional() });
const verifySchema = z.object({
  razorpay_order_id: z.string().trim().regex(/^order_[A-Za-z0-9]{6,40}$/, 'Invalid order'),
  razorpay_payment_id: z.string().trim().regex(/^pay_[A-Za-z0-9]{6,40}$/, 'Invalid payment'),
  razorpay_signature: z.string().trim().max(200).optional(),
});

/** A parent can only act for the children linked to their own login; anyone else's child simply "does not exist". */
export function assertLinked(actor, studentId) {
  const linked = (actor.user?.linkedStudentIds ?? []).map(String);
  if (!OBJECT_ID_PATTERN.test(String(studentId)) || !linked.includes(String(studentId))) throw Errors.notFound('Student not found');
}

/** What a student owes up to a month, as of today: bills plus the late fee that would be added, less the advance credit. */
export async function duesFor(tenant, student, upTo, today = todayIST()) {
  const [policies, open] = await Promise.all([getFeePolicies(tenant), openInvoices(tenant, student._id)]);
  const dueNow = open.filter((i) => i.billingPeriod <= upTo);
  const duePaise = sum(dueNow.map((i) => i.balancePaise + (i.lateFeeFrozen ? 0 : computeLateFee({ policy: policies.lateFee, dueDate: i.dueDate, balancePaise: i.balancePaise, asOf: today }).lateFeePaise)));
  return { policies, open, dueNow, duePaise, cashNeededPaise: Math.max(0, duePaise - (student.creditBalancePaise ?? 0)) };
}

const orderView = (intent, gw, { studentName, schoolName }) => ({
  intentId: String(intent._id),
  orderId: intent.razorpayOrderId,
  keyId: gw.keyId,
  amountPaise: intent.amountPaise,
  currency: 'INR',
  studentName,
  schoolName,
  upTo: intent.upTo,
});

/** Step 1 of paying online: the SERVER works out the amount and creates the order at the school's own Razorpay account. */
export async function createOnlineOrder(ctx, tenant, actor, input) {
  const data = parseWith(orderSchema, input);
  assertLinked(actor, data.studentId);
  if (!(await onlinePaymentsEnabled(ctx, tenant))) throw new AppError(409, 'ONLINE_PAYMENTS_OFF', 'Online payments are not available for this school right now');
  const year = await resolveYear(tenant);
  const { student, className, sectionName } = await loadContext(tenant, data.studentId, year);
  if (student.status !== 'ACTIVE') throw Errors.conflict('Fees of a student who has left cannot be paid online');
  const upTo = data.upTo ?? todayIST().slice(0, 7);
  const { cashNeededPaise } = await duesFor(tenant, student, upTo);
  if (cashNeededPaise <= 0) throw new AppError(409, 'NOTHING_TO_PAY', 'Nothing is due up to this month');
  if (cashNeededPaise < MIN_ORDER_PAISE) throw new AppError(409, 'AMOUNT_TOO_SMALL', 'The amount due is less than Rs 1 and cannot be paid online. Please pay it at the school office.');

  const gw = await loadGateway(ctx, tenant);
  const names = { studentName: [student.firstName, student.lastName].filter(Boolean).join(' '), schoolName: (await tenant.models.SchoolSettings.findOne({ singletonKey: 'settings' }, { 'branding.name': 1 }).lean())?.branding?.name ?? '' };
  const { PaymentIntent } = tenant.models;

  // A parent who taps "Pay" twice gets the same open order instead of a new one each time.
  const reusable = await PaymentIntent.findOne({ studentId: student._id, upTo, amountPaise: cashNeededPaise, status: 'CREATED', createdBy: actor.userId, expiresAt: { $gt: new Date() }, createdAt: { $gt: new Date(Date.now() - HOUR_MS / 2) } }).lean();
  if (reusable) return orderView(reusable, gw, names);

  const intentId = new mongoose.Types.ObjectId();
  const order = await ctx.razorpay.createOrder(gw.credentials, {
    amountPaise: cashNeededPaise,
    receipt: String(intentId),
    notes: { tenantId: tenant.id, studentId: String(student._id), intentId: String(intentId), admissionNo: student.admissionNo, class: [className, sectionName].filter(Boolean).join('-') },
  });
  if (!order?.id || order.amount !== cashNeededPaise) throw new AppError(502, 'GATEWAY_ERROR', 'Razorpay created an unexpected order. Please try again.');
  const intent = await PaymentIntent.create({ _id: intentId, studentId: student._id, academicYearId: year._id, upTo, amountPaise: cashNeededPaise, razorpayOrderId: order.id, accountId: gw.accountId, createdBy: actor.userId, expiresAt: new Date(Date.now() + 24 * HOUR_MS) });
  return orderView(intent.toObject(), gw, names);
}

const replayOf = (payment) => ({ replayed: true, payment: paymentView(payment), receiptId: payment.receiptId ? String(payment.receiptId) : null });

/**
 * Turns a captured Razorpay payment into a fee payment with a receipt. Called by the checkout "verify" step, the webhook
 * and the reconciliation job; whichever arrives first wins and the others get the same payment back (unique
 * Razorpay payment id). What Razorpay says it captured is what is settled, not what the browser says.
 */
export async function settleOnlinePayment(ctx, tenant, { orderId, razorpayPaymentId, source, signatureVerified = false, meta }) {
  const { Payment, PaymentIntent } = tenant.models;
  const existing = await Payment.findOne({ 'razorpay.paymentId': razorpayPaymentId }).lean();
  if (existing) return replayOf(existing);

  const intent = await PaymentIntent.findOne({ razorpayOrderId: orderId }).lean();
  if (!intent) throw Errors.notFound('This online payment was not started here');
  const gw = await loadGateway(ctx, tenant);
  let rp = await ctx.razorpay.fetchPayment(gw.credentials, razorpayPaymentId);
  if (rp.order_id !== orderId) throw new AppError(409, 'PAYMENT_ORDER_MISMATCH', 'This payment belongs to a different order');
  if (rp.status === 'authorized') rp = await ctx.razorpay.capturePayment(gw.credentials, razorpayPaymentId, rp.amount);
  if (rp.status !== 'captured') return { captured: false, razorpayStatus: rp.status };
  if (!Number.isSafeInteger(rp.amount) || rp.amount <= 0) throw new AppError(502, 'GATEWAY_ERROR', 'Razorpay reported an invalid amount');

  const today = todayIST();
  const year = await resolveYear(tenant, intent.academicYearId);
  const studentContext = await loadContext(tenant, intent.studentId, year);
  const { student } = studentContext;
  const policies = await getFeePolicies(tenant);
  const open = await openInvoices(tenant, student._id);
  const plan = planAllocation({ invoices: open.filter((i) => i.billingPeriod <= intent.upTo), cashPaise: rp.amount, creditPaise: student.creditBalancePaise ?? 0, lateFeePolicy: policies.lateFee, paymentDate: today });
  const actor = { userId: intent.createdBy, role: 'PARENT', user: null };

  let result;
  try {
    result = await withTransaction(ctx, async (session) => {
      const [payment] = await Payment.create(
        [
          {
            studentId: student._id,
            academicYearId: year._id,
            method: 'RAZORPAY',
            status: 'SUCCESS',
            amountPaise: rp.amount,
            paymentDate: today,
            utr: razorpayPaymentId,
            note: 'Paid online',
            collectedBy: intent.createdBy,
            collectedByName: 'Online payment',
            idempotencyKey: `rzp:${razorpayPaymentId}`,
            razorpay: { orderId, paymentId: razorpayPaymentId, accountId: gw.accountId, intentId: intent._id, signatureVerified },
          },
        ],
        { session }
      );
      const settled = await settleInTransaction(tenant, session, { payment: payment.toObject(), plan, student, year, studentContext, actor, open, policies });
      await PaymentIntent.updateOne({ _id: intent._id }, { $set: { status: 'PAID', paymentId: payment._id, razorpayPaymentId }, $unset: { failure: 1 } }, { session });
      const saved = await Payment.findById(payment._id).session(session).lean();
      return { payment: paymentView(saved), receiptId: String(saved.receiptId), balanceDuePaise: settled.outstandingAfter, paymentId: payment._id };
    });
  } catch (err) {
    // Another path settled the same Razorpay payment a moment earlier: hand back its result.
    const winner = await Payment.findOne({ 'razorpay.paymentId': razorpayPaymentId }).lean();
    if (winner) return replayOf(winner);
    throw err;
  }
  await auditTenant(tenant, meta ?? {}, {
    action: 'ONLINE_PAYMENT_RECEIVED',
    actorId: intent.createdBy,
    actorRole: 'PARENT',
    entityType: 'Payment',
    entityId: result.paymentId,
    metadata: { studentId: String(student._id), amountPaise: rp.amount, expectedPaise: intent.amountPaise, razorpayPaymentId, orderId, source, creditAddedPaise: plan.creditAddedPaise, creditUsedPaise: plan.creditUsedPaise },
  });
  const { paymentId: _id, ...response } = result;
  return response;
}

/** Step 2 (browser): Checkout returned a payment; confirm it with Razorpay and issue the receipt. */
export async function verifyOnlinePayment(ctx, tenant, actor, input, meta) {
  const data = parseWith(verifySchema, input);
  const intent = await tenant.models.PaymentIntent.findOne({ razorpayOrderId: data.razorpay_order_id }).lean();
  if (!intent) throw Errors.notFound('This online payment was not started here');
  assertLinked(actor, intent.studentId);
  const gw = await loadGateway(ctx, tenant);
  let signatureVerified = false;
  if (gw.keySecret) {
    const expected = crypto.createHmac('sha256', gw.keySecret).update(`${data.razorpay_order_id}|${data.razorpay_payment_id}`).digest('hex');
    if (!data.razorpay_signature || !safeEqual(expected, data.razorpay_signature)) throw new AppError(400, 'SIGNATURE_INVALID', 'The payment could not be verified');
    signatureVerified = true;
  }
  const result = await settleOnlinePayment(ctx, tenant, { orderId: data.razorpay_order_id, razorpayPaymentId: data.razorpay_payment_id, source: 'verify', signatureVerified, meta });
  if (result.captured === false) throw new AppError(409, 'PAYMENT_NOT_CAPTURED', `Razorpay has not confirmed this payment yet (status: ${result.razorpayStatus}). If money was deducted it will be updated shortly.`);
  return result;
}

/** The parent's screen polls this after closing Checkout: it becomes PAID when verify, the webhook or reconciliation settles it. */
export async function getOnlineIntent(tenant, actor, id) {
  if (!OBJECT_ID_PATTERN.test(String(id))) throw Errors.notFound('Payment not found');
  const intent = await tenant.models.PaymentIntent.findById(id).lean();
  if (!intent) throw Errors.notFound('Payment not found');
  assertLinked(actor, intent.studentId);
  const payment = intent.paymentId ? await tenant.models.Payment.findById(intent.paymentId, { receiptId: 1, receiptNo: 1 }).lean() : null;
  return { id: String(intent._id), status: intent.status, amountPaise: intent.amountPaise, receiptId: payment?.receiptId ? String(payment.receiptId) : null, receiptNo: payment?.receiptNo ?? null };
}
