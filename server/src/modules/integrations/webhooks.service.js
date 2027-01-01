import crypto from 'node:crypto';
import { AppError, Errors } from '../../lib/errors.js';
import { safeEqual } from '../../lib/tokens.js';
import { settleOnlinePayment } from '../payments/online.service.js';
import { handleExternalRefund } from '../payments/refunds.service.js';
import { findLinkByAccount, loadGateway } from './gateway.service.js';

const PAYMENT_EVENTS = new Set(['payment.captured', 'payment.authorized', 'order.paid']);

const entityOf = (payload, name) => payload?.payload?.[name]?.entity ?? null;

/** Handles one event for one school. Returns a short word saying what happened (stored with the event). */
async function processEvent(ctx, tenant, payload, meta) {
  const { PaymentIntent } = tenant.models;
  const type = payload.event;

  if (PAYMENT_EVENTS.has(type)) {
    const payment = entityOf(payload, 'payment');
    const orderId = payment?.order_id ?? entityOf(payload, 'order')?.id;
    if (!payment?.id || !orderId) return 'IGNORED_NO_PAYMENT';
    const notedTenant = payment.notes?.tenantId;
    if (notedTenant && notedTenant !== tenant.id) return 'IGNORED_OTHER_SCHOOL';
    if (!(await PaymentIntent.exists({ razorpayOrderId: orderId }))) return 'IGNORED_UNKNOWN_ORDER';
    const result = await settleOnlinePayment(ctx, tenant, { orderId, razorpayPaymentId: payment.id, source: 'webhook', meta });
    if (result.captured === false) return 'NOT_CAPTURED';
    return result.replayed ? 'ALREADY_SETTLED' : 'SETTLED';
  }

  if (type === 'payment.failed') {
    const payment = entityOf(payload, 'payment');
    if (!payment?.order_id) return 'IGNORED_NO_PAYMENT';
    const marked = await PaymentIntent.updateOne(
      { razorpayOrderId: payment.order_id, status: 'CREATED' },
      { $set: { failure: { at: new Date(), code: String(payment.error_code ?? '').slice(0, 60), reason: String(payment.error_description ?? '').slice(0, 300) } } }
    );
    return marked.matchedCount ? 'FAILURE_NOTED' : 'IGNORED_UNKNOWN_ORDER';
  }
  if (type === 'refund.processed') return handleExternalRefund(ctx, tenant, entityOf(payload, 'refund'), meta);
  return 'IGNORED_EVENT';
}

/**
 * Razorpay calls this without any school host: the school is found from the account id in the payload, and only
 * then is the signature checked with THAT school's webhook secret, so nothing is trusted before it is proven.
 */
export async function handleRazorpayWebhook(ctx, { rawBody, payload, signature, eventId, meta }) {
  if (!rawBody || !payload || typeof payload !== 'object' || typeof payload.account_id !== 'string' || typeof payload.event !== 'string') {
    throw Errors.validation([{ path: 'body', message: 'Not a Razorpay webhook' }]);
  }
  const link = await findLinkByAccount(ctx, payload.account_id);
  const school = link ? await ctx.directory.findById(link.tenantId) : null;
  if (!school || school.status !== 'ACTIVE') throw Errors.notFound('Unknown account');
  const tenant = ctx.connections.getContext(school);

  const { webhookSecret } = await loadGateway(ctx, tenant);
  const expected = crypto.createHmac('sha256', webhookSecret ?? '').update(rawBody).digest('hex');
  if (!webhookSecret || !signature || !safeEqual(expected, signature)) throw new AppError(400, 'SIGNATURE_INVALID', 'Webhook signature is invalid');
  if (!eventId || eventId.length > 100) throw Errors.validation([{ path: 'x-razorpay-event-id', message: 'Event id header is required' }]);

  const { WebhookEvent } = tenant.models;
  try {
    await WebhookEvent.create({ provider: 'RAZORPAY', eventId, type: payload.event, payloadHash: crypto.createHash('sha256').update(rawBody).digest('hex') });
  } catch (err) {
    if (err?.code !== 11000) throw err;
    const seen = await WebhookEvent.findOne({ provider: 'RAZORPAY', eventId }).lean();
    if (seen?.processedAt) return { duplicate: true, result: seen.result };
    throw new AppError(409, 'EVENT_IN_PROGRESS', 'This event is being processed; please retry shortly');
  }

  try {
    const result = await processEvent(ctx, tenant, payload, meta);
    await WebhookEvent.updateOne({ provider: 'RAZORPAY', eventId }, { $set: { processedAt: new Date(), result } });
    return { duplicate: false, result };
  } catch (err) {
    // Forget the event so Razorpay's retry is processed instead of being taken for a repeat.
    await WebhookEvent.deleteOne({ provider: 'RAZORPAY', eventId });
    throw err;
  }
}
