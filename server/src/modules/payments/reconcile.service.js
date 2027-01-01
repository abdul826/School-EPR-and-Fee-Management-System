import { platformKey } from '../../lib/redis.js';
import { loadGateway } from '../integrations/gateway.service.js';
import { settleOnlinePayment } from './online.service.js';
import { completeRefund } from './refunds.service.js';

const MIN_AGE_MS = 2 * 60 * 1000; // give checkout / webhook the first chance
const MAX_AGE_MS = 7 * 24 * 3_600_000;
const BATCH = 200;

/**
 * Catches what the browser and the webhook missed for one school: online payments that Razorpay captured while the
 * parent's phone was offline, orders that were never paid, and refunds that were sent but not yet booked.
 */
export async function reconcileSchool(ctx, tenant) {
  const { PaymentIntent, Refund } = tenant.models;
  const counts = { checked: 0, settled: 0, expired: 0, refundsBooked: 0, needsAttention: 0, errors: 0 };
  const now = Date.now();

  // Orders that Razorpay captured but could not be settled stay on the list (NEEDS_ATTENTION) until they are.
  const intents = await PaymentIntent.find({ $or: [{ status: 'CREATED', createdAt: { $lt: new Date(now - MIN_AGE_MS), $gt: new Date(now - MAX_AGE_MS) } }, { status: 'NEEDS_ATTENTION' }] })
    .sort({ createdAt: 1 })
    .limit(BATCH)
    .lean();
  if (intents.length) {
    const gw = await loadGateway(ctx, tenant);
    for (const intent of intents) {
      counts.checked += 1;
      try {
        const { items = [] } = await ctx.razorpay.fetchOrderPayments(gw.credentials, intent.razorpayOrderId);
        let paid = false;
        let settleError = null;
        const taken = items.filter((p) => ['captured', 'authorized'].includes(p.status));
        for (const rp of taken) {
          try {
            const result = await settleOnlinePayment(ctx, tenant, { orderId: intent.razorpayOrderId, razorpayPaymentId: rp.id, source: 'reconcile' });
            if (result.captured !== false) paid = true;
            if (result.captured !== false && !result.replayed) counts.settled += 1;
          } catch (err) {
            settleError = err;
          }
        }
        if (settleError) {
          await PaymentIntent.updateOne({ _id: intent._id, status: { $in: ['CREATED', 'NEEDS_ATTENTION'] } }, { $set: { status: 'NEEDS_ATTENTION', failure: { at: new Date(), code: 'SETTLE_FAILED', reason: String(settleError.message).slice(0, 300) } } });
          counts.needsAttention += 1;
          continue;
        }
        if (!paid && !taken.length && intent.status === 'CREATED' && intent.expiresAt < new Date()) {
          await PaymentIntent.updateOne({ _id: intent._id, status: 'CREATED' }, { $set: { status: 'EXPIRED' } });
          counts.expired += 1;
        }
      } catch (err) {
        counts.errors += 1;
        ctx.logger.warn({ err, intentId: String(intent._id) }, 'reconciliation of an online order failed');
      }
    }
  }

  // A refund request whose answer never arrived: ask Razorpay whether the money was returned.
  const unanswered = await Refund.find({ status: 'PENDING', razorpayRefundId: { $exists: false }, createdAt: { $lt: new Date(now - MIN_AGE_MS) } }).limit(BATCH).lean();
  if (unanswered.length) {
    const gw = await loadGateway(ctx, tenant);
    for (const refund of unanswered) {
      try {
        const payment = await tenant.models.Payment.findById(refund.paymentId, { amountPaise: 1, razorpay: 1 }).lean();
        const { items = [] } = await ctx.razorpay.fetchPaymentRefunds(gw.credentials, payment.razorpay.paymentId);
        const done = items.find((r) => r.status === 'processed' && r.amount === payment.amountPaise);
        if (done) {
          await Refund.updateOne({ _id: refund._id }, { $set: { razorpayRefundId: done.id } });
          await completeRefund(ctx, tenant, { ...refund, razorpayRefundId: done.id });
          counts.refundsBooked += 1;
        } else if (refund.createdAt < new Date(now - 10 * MIN_AGE_MS)) await Refund.updateOne({ _id: refund._id, status: 'PENDING' }, { $set: { status: 'FAILED', error: 'Razorpay has no refund for this request' } });
      } catch (err) {
        counts.errors += 1;
        ctx.logger.warn({ err, refundId: String(refund._id) }, 'could not find out what happened to a refund request');
      }
    }
  }
  const stuck = { razorpayRefundId: { $type: 'string' }, $or: [{ status: 'REVERSAL_FAILED' }, { status: 'PENDING', updatedAt: { $lt: new Date(now - MIN_AGE_MS) } }] };
  for (const refund of await Refund.find(stuck).limit(BATCH).lean()) {
    try {
      await completeRefund(ctx, tenant, refund);
      counts.refundsBooked += 1;
    } catch (err) {
      counts.errors += 1;
      ctx.logger.warn({ err, refundId: String(refund._id) }, 'booking of a refund failed again');
    }
  }
  return counts;
}

/** Every school with an active gateway link; one school failing never stops the others. */
export async function reconcileAll(ctx) {
  const links = await ctx.platformModels.PaymentGatewayLink.find({ provider: 'RAZORPAY', status: 'ACTIVE' }, { tenantId: 1 }).lean();
  const total = { schools: 0, checked: 0, settled: 0, expired: 0, refundsBooked: 0, needsAttention: 0, errors: 0 };
  for (const link of links) {
    const school = await ctx.directory.findById(link.tenantId);
    if (!school || school.status !== 'ACTIVE') continue;
    try {
      const counts = await reconcileSchool(ctx, ctx.connections.getContext(school));
      total.schools += 1;
      for (const key of ['checked', 'settled', 'expired', 'refundsBooked', 'needsAttention', 'errors']) total[key] += counts[key];
    } catch (err) {
      total.errors += 1;
      ctx.logger.error({ err, tenantId: String(link.tenantId) }, 'reconciliation of a school failed');
    }
  }
  return total;
}

/** Runs `reconcileAll` on a timer. A Redis lock keeps several app instances from doing the same work at once. */
export function startReconciler(ctx) {
  const seconds = ctx.config.integrations.razorpay.reconcileIntervalSeconds;
  if (!seconds) return () => {};
  const lockKey = platformKey(ctx.config.redis.keyPrefix, 'reconcile', 'lock');
  const timer = setInterval(async () => {
    try {
      const got = await ctx.redis.set(lockKey, String(process.pid), 'EX', Math.max(30, Math.floor(seconds * 0.9)), 'NX');
      if (!got) return;
      const result = await reconcileAll(ctx);
      if (result.settled || result.expired || result.refundsBooked || result.needsAttention || result.errors) ctx.logger.info(result, 'online payment reconciliation');
    } catch (err) {
      ctx.logger.error({ err }, 'online payment reconciliation failed');
    }
  }, seconds * 1000);
  timer.unref();
  return () => clearInterval(timer);
}
