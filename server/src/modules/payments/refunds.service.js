import { z } from 'zod';
import { AppError, Errors } from '../../lib/errors.js';
import { auditTenant } from '../../lib/audit.js';
import { parseWith } from '../../lib/validate.js';
import { GatewayError } from '../../integrations/razorpay/client.js';
import { loadGateway } from '../integrations/gateway.service.js';
import { assertReversible, loadPayment, paymentView, reversePayment } from './payments.service.js';

const refundSchema = z.object({ reason: z.string().trim().min(3, 'Enter a reason').max(300) });
const SYSTEM = Object.freeze({ userId: undefined, role: 'SYSTEM' });

/** Books a refund that Razorpay has already made: takes the payment's effects off the bills and marks it REFUNDED. */
export async function completeRefund(ctx, tenant, refund, actor = SYSTEM) {
  const { Payment, Refund } = tenant.models;
  const payment = await Payment.findById(refund.paymentId).lean();
  try {
    if (payment.status === 'SUCCESS') await reversePayment(ctx, tenant, actor, payment, { status: 'REFUNDED', reason: refund.reason ?? 'Refunded through Razorpay', refundId: refund.razorpayRefundId });
    else if (payment.status !== 'REFUNDED') throw Errors.conflict(`This payment is ${payment.status.toLowerCase()}, so the refund cannot be booked`);
  } catch (err) {
    // Another path (our refund call and Razorpay's webhook race) may have booked it a moment earlier.
    if ((await Payment.findById(payment._id, { status: 1 }).lean())?.status !== 'REFUNDED') {
      await Refund.updateOne({ _id: refund._id }, { $set: { status: 'REVERSAL_FAILED', error: String(err.message).slice(0, 300) } });
      throw err;
    }
  }
  await Refund.updateOne({ _id: refund._id }, { $set: { status: 'COMPLETE' }, $unset: { error: 1 } });
  return paymentView(await Payment.findById(payment._id).lean());
}

/**
 * Returns an online payment to the parent (full amount). Everything that can be checked is checked BEFORE money
 * moves; after Razorpay has refunded, a failure to update the bills leaves a visible REVERSAL_FAILED record
 * that the reconciliation job completes.
 */
export async function refundOnlinePayment(ctx, tenant, actor, id, input, meta) {
  const { reason } = parseWith(refundSchema, input);
  const { Refund } = tenant.models;
  const payment = await loadPayment(tenant, id);
  if (payment.method !== 'RAZORPAY') throw new AppError(409, 'NOT_ONLINE', 'Only online payments are refunded through the gateway');
  if (payment.status === 'REFUNDED') throw Errors.conflict('This payment is already refunded');
  if (payment.status !== 'SUCCESS') throw Errors.conflict('Only a completed payment can be refunded');
  await assertReversible(tenant, payment);

  let refund;
  try {
    refund = (await Refund.create({ paymentId: payment._id, razorpayPaymentId: payment.razorpay.paymentId, amountPaise: payment.amountPaise, reason, createdBy: actor.userId, source: 'STAFF' })).toObject();
  } catch (err) {
    if (err?.code !== 11000) throw err;
    throw Errors.conflict('A refund for this payment is already in progress or done');
  }

  const gw = await loadGateway(ctx, tenant);
  let razorpayRefund;
  try {
    razorpayRefund = await ctx.razorpay.refundPayment(gw.credentials, payment.razorpay.paymentId, { amountPaise: payment.amountPaise, notes: { reason, paymentId: String(payment._id), tenantId: tenant.id }, idempotencyKey: `refund-${refund._id}` });
  } catch (err) {
    const rejected = err instanceof GatewayError && err.gatewayStatus >= 400 && err.gatewayStatus < 500;
    if (rejected) {
      await Refund.updateOne({ _id: refund._id }, { $set: { status: 'FAILED', error: String(err.message).slice(0, 300) } });
      throw err;
    }
    // Timeout, network or server error: Razorpay may have refunded anyway. The refund stays PENDING (which also blocks a
    // second attempt) and the reconciliation job asks Razorpay what happened.
    await Refund.updateOne({ _id: refund._id }, { $set: { error: String(err.message).slice(0, 300) } });
    throw new AppError(502, 'REFUND_UNCONFIRMED', 'Razorpay did not confirm the refund. Please do not try again: the result is checked automatically and shown in Reports \u2192 Online payments.');
  }
  await Refund.updateOne({ _id: refund._id }, { $set: { razorpayRefundId: razorpayRefund.id } });
  refund = { ...refund, razorpayRefundId: razorpayRefund.id };

  let result;
  try {
    result = await completeRefund(ctx, tenant, refund, actor);
  } catch (err) {
    throw new AppError(500, 'REFUND_NOT_BOOKED', 'The refund was sent to the parent, but the bills could not be updated yet. It will be completed automatically; check Reports → Online payments.', [{ message: err.message }]);
  }
  await auditTenant(tenant, meta, { action: 'PAYMENT_REFUNDED', actorId: actor.userId, actorRole: actor.role, entityType: 'Payment', entityId: payment._id, reason, metadata: { studentId: String(payment.studentId), amountPaise: payment.amountPaise, receiptNo: payment.receiptNo, razorpayRefundId: razorpayRefund.id } });
  return result;
}

/** `refund.processed` from Razorpay: a refund made in the Razorpay dashboard is booked here too (full refunds only). */
export async function handleExternalRefund(ctx, tenant, entity, meta) {
  const { Payment, Refund } = tenant.models;
  const payment = entity?.payment_id ? await Payment.findOne({ 'razorpay.paymentId': entity.payment_id }).lean() : null;
  if (!payment) return 'IGNORED_UNKNOWN_PAYMENT';
  if (payment.status === 'REFUNDED') return 'ALREADY_REFUNDED';
  if (payment.status !== 'SUCCESS') return 'IGNORED_NOT_SETTLED';

  // Money is never booked from the webhook body alone: ask Razorpay what was really refunded in total.
  const gw = await loadGateway(ctx, tenant);
  let verified;
  try {
    const [rf, rp] = await Promise.all([ctx.razorpay.fetchRefund(gw.credentials, entity.id), ctx.razorpay.fetchPayment(gw.credentials, entity.payment_id)]);
    verified = rf.payment_id === entity.payment_id && rf.status === 'processed' ? { refund: rf, refundedPaise: rp.amount_refunded ?? 0 } : null;
  } catch (err) {
    if (err instanceof GatewayError && err.gatewayStatus >= 400 && err.gatewayStatus < 500) return 'IGNORED_UNVERIFIED';
    throw err; // Razorpay is having trouble: let it retry the webhook
  }
  if (!verified) return 'IGNORED_UNVERIFIED';
  entity = { ...entity, amount: verified.refund.amount };
  if (verified.refundedPaise < payment.amountPaise) {
    await auditTenant(tenant, meta ?? {}, { action: 'PARTIAL_REFUND_EXTERNAL', entityType: 'Payment', entityId: payment._id, metadata: { refundId: entity.id, refundedPaise: verified.refundedPaise, paymentPaise: payment.amountPaise } });
    return 'PARTIAL_REFUND_NOTED';
  }
  entity = { ...entity, amount: payment.amountPaise };
  let refund = await Refund.findOne({ paymentId: payment._id, status: { $in: ['PENDING', 'COMPLETE', 'REVERSAL_FAILED'] } }).lean();
  if (!refund) {
    try {
      refund = (await Refund.create({ paymentId: payment._id, razorpayPaymentId: entity.payment_id, razorpayRefundId: entity.id, amountPaise: entity.amount, reason: 'Refunded in the Razorpay dashboard', source: 'RAZORPAY' })).toObject();
    } catch (err) {
      if (err?.code !== 11000) throw err;
      refund = await Refund.findOne({ paymentId: payment._id }).lean();
    }
  }
  try {
    await completeRefund(ctx, tenant, { ...refund, razorpayRefundId: refund.razorpayRefundId ?? entity.id });
  } catch (err) {
    // The other path (our own refund call) may have booked it a moment earlier.
    if ((await Payment.findById(payment._id, { status: 1 }).lean())?.status === 'REFUNDED') return 'ALREADY_REFUNDED';
    return 'REFUND_NEEDS_ATTENTION';
  }
  return 'REFUND_BOOKED';
}
