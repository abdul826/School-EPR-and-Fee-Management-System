import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createTestContext } from './helpers/testContext.js';
import { setupSchool, signIn, studentInput, PASSWORD } from './helpers/school.js';
import { createSchoolUser } from './helpers/http.js';
import { startFakeRazorpay } from './helpers/fakeRazorpay.js';
import { reconcileAll } from '../src/modules/payments/reconcile.service.js';

let fake;
let ctx;
let app;
let A;
let P;
const s = {};

const KEYS = { keyId: 'rzp_test_AbCdEf123456', keySecret: 'secret-for-tests-1', webhookSecret: 'webhook-secret-A1', accountId: 'acc_SchoolA0001' };
let seq = 0;

const sign = (orderId, paymentId) => crypto.createHmac('sha256', KEYS.keySecret).update(`${orderId}|${paymentId}`).digest('hex');
const bills = async (k) => (await A.admin.get(`/api/v1/fees/invoices?studentId=${s[k].id}`)).body.data;
const refundDoc = (paymentId) => A.tenant.models.Refund.findOne({ paymentId }).lean();

/** A parent pays online through Checkout: order, Razorpay capture, verify. */
async function onlinePay(k, { amount } = {}) {
  const o = (await P.post('/api/v1/payments/online/orders', { studentId: s[k].id })).body.data;
  const rp = fake.payOrder(o.orderId, { amount });
  const res = await P.post('/api/v1/payments/online/verify', { razorpay_order_id: o.orderId, razorpay_payment_id: rp.id, razorpay_signature: sign(o.orderId, rp.id) });
  expect(res.status).toBe(201);
  return { ...res.body.data.payment, rp, order: o };
}

const refund = (client, payment, body = { reason: 'Paid twice by mistake' }) => client.post(`/api/v1/payments/${payment.id}/refund`, body);

function webhook(payload, eventId = `evt_r_${(seq += 1)}`) {
  const body = JSON.stringify(payload);
  const sig = crypto.createHmac('sha256', KEYS.webhookSecret).update(body).digest('hex');
  return request(app).post('/api/v1/webhooks/razorpay').set('Host', 'localhost').set('Content-Type', 'application/json').set('X-Razorpay-Signature', sig).set('X-Razorpay-Event-Id', eventId).send(body);
}
const refundEvent = (entity) => ({ entity: 'event', account_id: KEYS.accountId, event: 'refund.processed', payload: { refund: { entity } } });

beforeAll(async () => {
  fake = await startFakeRazorpay();
  fake.addKeys(KEYS.keyId, KEYS.keySecret);
  ctx = await createTestContext({ RAZORPAY_API_BASE: fake.url, RAZORPAY_AUTH_BASE: fake.url });
  app = createApp(ctx);
  A = await setupSchool(ctx, app, 'school-a');
  const oldYear = (await A.admin.post('/api/v1/academic-years', { startYear: 2025 })).body.data;
  const tuition = (await A.admin.post('/api/v1/fees/heads', { name: 'Tuition' })).body.data;
  await A.admin.put('/api/v1/fees/structures', { academicYearId: A.year.id, classId: A.classes['Class 1'].id, items: [{ feeHeadId: tuition.id, amountPaise: 100000 }] });
  for (const k of ['ok', 'cash', 'blocked', 'refused', 'notBooked', 'external', 'partial', 'missed', 'expiring', 'young', 'lost', 'lost2', 'attn']) {
    const res = await A.admin.post('/api/v1/students', studentInput(A.classes, { firstName: k[0].toUpperCase() + k.slice(1), admissionDate: '2025-04-01' }));
    s[k] = res.body.data;
    await A.tenant.models.Student.updateOne({ _id: res.body.data.id }, { $set: { admissionAcademicYearId: oldYear.id } });
  }
  expect((await A.admin.post('/api/v1/fees/generate', { periodFrom: '2026-04', periodTo: '2026-05', dryRun: false })).status).toBe(201);
  expect((await A.superAdmin.put('/api/v1/integrations/razorpay', KEYS)).status).toBe(200);
  expect((await A.superAdmin.put('/api/v1/integrations/razorpay/online', { enabled: true })).status).toBe(200);
  await createSchoolUser(ctx, A.tenant, { fullName: 'Parent', role: 'PARENT', phone: '+919811100001', password: PASSWORD, linkedStudentIds: Object.values(s).map((x) => x.id) });
  P = await signIn(app, A.host, '9811100001');
});

afterAll(async () => {
  await ctx?.cleanup();
  await fake?.close();
});

describe('refunding an online payment', () => {
  it('is for the School Super Admin only, needs a reason, and only for online payments', async () => {
    const online = await onlinePay('ok');
    expect((await refund(A.admin, online)).status).toBe(403);
    expect((await refund(A.teacher, online)).status).toBe(403);
    expect((await refund(P, online)).status).toBe(403);
    expect((await refund(A.superAdmin, online, {})).status).toBe(400);
    expect(fake.requestsTo('/refund')).toHaveLength(0);

    const cash = (await A.admin.post('/api/v1/payments/collect', { studentId: s.cash.id, method: 'CASH', amountPaise: 100000, upTo: '2026-05' }, { 'Idempotency-Key': 'refund-test-cash-1' })).body.data.payment;
    const res = await refund(A.superAdmin, cash);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('NOT_ONLINE');
    expect((await A.superAdmin.post(`/api/v1/payments/000000000000000000000000/refund`, { reason: 'Nothing here' })).status).toBe(404);
  });

  it('sends the money back through Razorpay and takes the payment off the bills, keeping the record', async () => {
    const payment = (await A.tenant.models.Payment.findOne({ studentId: s.ok.id }).lean());
    const res = await refund(A.superAdmin, { id: String(payment._id) });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'REFUNDED', refund: { reason: 'Paid twice by mistake' } });
    const call = fake.requestsTo('/refund').at(-1);
    expect(call.path).toBe(`/v1/payments/${payment.razorpay.paymentId}/refund`);
    expect(call.body).toMatchObject({ amount: 200000 });
    expect(call.headers['x-refund-idempotency']).toMatch(/^refund-[a-f0-9]{24}$/);

    expect((await bills('ok')).map((b) => [b.status, b.paidPaise, b.balancePaise, b.locked])).toEqual([['UNPAID', 0, 100000, false], ['UNPAID', 0, 100000, false]]);
    expect(await A.tenant.models.Receipt.findOne({ paymentId: payment._id }).lean()).toMatchObject({ status: 'VOID' });
    expect(await refundDoc(payment._id)).toMatchObject({ status: 'COMPLETE', source: 'STAFF', amountPaise: 200000 });
    expect(await A.tenant.models.AuditLog.countDocuments({ action: 'PAYMENT_REFUNDED' })).toBe(1);
    const again = await refund(A.superAdmin, { id: String(payment._id) });
    expect(again.status).toBe(409);
    expect(fake.requestsTo('/refund')).toHaveLength(1);
    // Money stays conserved: a refunded payment no longer counts as cash received.
    expect(await A.tenant.models.Payment.countDocuments({ studentId: s.ok.id, status: 'SUCCESS' })).toBe(0);
  });

  it('does not refund when a later payment depends on it, and never calls Razorpay then', async () => {
    const online = await onlinePay('blocked', { amount: 50000 });
    expect((await A.admin.post('/api/v1/payments/collect', { studentId: s.blocked.id, method: 'CASH', amountPaise: 50000, upTo: '2026-04' }, { 'Idempotency-Key': 'refund-test-cash-2' })).status).toBe(201);
    const calls = fake.requestsTo('/refund').length;
    const res = await refund(A.superAdmin, online);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('VOID_BLOCKED');
    expect(fake.requestsTo('/refund')).toHaveLength(calls);
    expect(await refundDoc(online.id)).toBeNull();
  });

  it('keeps everything as it was when Razorpay refuses, and lets the refund be tried again', async () => {
    const online = await onlinePay('refused');
    fake.state.failRefunds = true;
    const res = await refund(A.superAdmin, online);
    fake.state.failRefunds = false;
    expect(res.status).toBe(502);
    expect(await refundDoc(online.id)).toMatchObject({ status: 'FAILED' });
    expect((await A.tenant.models.Payment.findById(online.id).lean()).status).toBe('SUCCESS');
    expect((await bills('refused')).every((b) => b.status === 'PAID')).toBe(true);
    expect((await refund(A.superAdmin, online)).status).toBe(200);
  });

  it('records a refund that was sent but could not be booked, and the reconciliation job completes it', async () => {
    const online = await onlinePay('notBooked');
    const spy = vi.spyOn(A.tenant.models.FeeInvoice, 'updateOne').mockImplementationOnce(() => {
      throw new Error('database hiccup');
    });
    const res = await refund(A.superAdmin, online);
    spy.mockRestore();
    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe('REFUND_NOT_BOOKED');
    expect(fake.state.payments.get(online.rp.id).amount_refunded).toBe(200000);
    expect((await A.tenant.models.Payment.findById(online.id).lean()).status).toBe('SUCCESS');
    expect(await refundDoc(online.id)).toMatchObject({ status: 'REVERSAL_FAILED', razorpayRefundId: expect.stringMatching(/^rfnd_/) });

    const run = await A.superAdmin.post('/api/v1/integrations/razorpay/reconcile', {});
    expect(run.status).toBe(200);
    expect(run.body.data.refundsBooked).toBe(1);
    expect((await A.tenant.models.Payment.findById(online.id).lean()).status).toBe('REFUNDED');
    expect(await refundDoc(online.id)).toMatchObject({ status: 'COMPLETE' });
    expect((await bills('notBooked')).every((b) => b.status === 'UNPAID')).toBe(true);
  });
});

describe('a refund whose answer is lost', () => {
  const ageRefund = (paymentId, minutes) => A.tenant.models.Refund.collection.updateOne({ paymentId: new mongoose.Types.ObjectId(paymentId) }, { $set: { createdAt: new Date(Date.now() - minutes * 60_000) } });

  it('stays pending without allowing a second refund, and the job books it when Razorpay did refund', async () => {
    const online = await onlinePay('lost');
    fake.state.refundThenError = true;
    const res = await refund(A.superAdmin, online);
    fake.state.refundThenError = false;
    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe('REFUND_UNCONFIRMED');
    expect(await refundDoc(online.id)).toMatchObject({ status: 'PENDING', error: expect.any(String) });
    expect((await A.tenant.models.Payment.findById(online.id).lean()).status).toBe('SUCCESS');
    expect(fake.state.payments.get(online.rp.id).amount_refunded).toBe(200000);
    expect((await refund(A.superAdmin, online)).status).toBe(409);
    expect(fake.requestsTo(`${online.rp.id}/refund`)).toHaveLength(1);

    await ageRefund(online.id, 5);
    expect((await A.superAdmin.post('/api/v1/integrations/razorpay/reconcile', {})).body.data.refundsBooked).toBe(1);
    expect((await A.tenant.models.Payment.findById(online.id).lean()).status).toBe('REFUNDED');
    expect(await refundDoc(online.id)).toMatchObject({ status: 'COMPLETE', razorpayRefundId: expect.stringMatching(/^rfnd_/) });
    expect((await bills('lost')).every((b) => b.status === 'UNPAID')).toBe(true);
  });

  it('frees the payment again when Razorpay turns out to have no refund', async () => {
    const online = await onlinePay('lost2');
    await A.tenant.models.Refund.collection.insertOne({ paymentId: new mongoose.Types.ObjectId(online.id), razorpayPaymentId: online.rp.id, amountPaise: 200000, status: 'PENDING', source: 'STAFF', reason: 'Interrupted', createdAt: new Date(Date.now() - 30 * 60_000), updatedAt: new Date(Date.now() - 30 * 60_000) });
    expect((await refund(A.superAdmin, online)).status).toBe(409);
    await A.superAdmin.post('/api/v1/integrations/razorpay/reconcile', {});
    expect(await refundDoc(online.id)).toMatchObject({ status: 'FAILED' });
    expect((await A.tenant.models.Payment.findById(online.id).lean()).status).toBe('SUCCESS');
    expect((await refund(A.superAdmin, online)).status).toBe(200);
  });
});

describe('a refund made in the Razorpay dashboard', () => {
  const entityOf = (rf) => ({ id: rf.id, payment_id: rf.payment_id, amount: rf.amount, status: rf.status });

  it('is booked here too, once, after Razorpay confirms it', async () => {
    const online = await onlinePay('external');
    const entity = entityOf(fake.refund(online.rp.id, 200000));
    const res = await webhook(refundEvent(entity));
    expect(res.body.data.result).toBe('REFUND_BOOKED');
    expect((await A.tenant.models.Payment.findById(online.id).lean()).status).toBe('REFUNDED');
    expect(await refundDoc(online.id)).toMatchObject({ status: 'COMPLETE', source: 'RAZORPAY', razorpayRefundId: entity.id });
    expect((await bills('external')).every((b) => b.status === 'UNPAID')).toBe(true);
    expect((await webhook(refundEvent(entity))).body.data.result).toBe('ALREADY_REFUNDED');
    expect(await A.tenant.models.Refund.countDocuments({ paymentId: online.id })).toBe(1);
  });

  it('does not believe a refund event that Razorpay does not know, and adds up partial refunds until the payment is fully refunded', async () => {
    const online = await onlinePay('partial');
    const first = entityOf(fake.refund(online.rp.id, 50000));
    expect((await webhook(refundEvent(first))).body.data.result).toBe('PARTIAL_REFUND_NOTED');
    expect((await A.tenant.models.Payment.findById(online.id).lean()).status).toBe('SUCCESS');
    expect(await A.tenant.models.AuditLog.findOne({ action: 'PARTIAL_REFUND_EXTERNAL' }).lean()).toMatchObject({ metadata: { refundedPaise: 50000, paymentPaise: 200000 } });

    // A forged (or wrong) event claiming a full refund: Razorpay has no such refund, so nothing changes.
    const forged = await webhook(refundEvent({ id: 'rfnd_forged000001', payment_id: online.rp.id, amount: 200000, status: 'processed' }));
    expect(forged.body.data.result).toBe('IGNORED_UNVERIFIED');
    expect((await A.tenant.models.Payment.findById(online.id).lean()).status).toBe('SUCCESS');
    expect((await bills('partial')).every((b) => b.status === 'PAID')).toBe(true);

    // The rest is refunded later: together they are the whole payment.
    const second = entityOf(fake.refund(online.rp.id, 150000));
    expect((await webhook(refundEvent(second))).body.data.result).toBe('REFUND_BOOKED');
    expect((await A.tenant.models.Payment.findById(online.id).lean()).status).toBe('REFUNDED');
    expect((await webhook(refundEvent({ id: 'rfnd_unknown0001', payment_id: 'pay_unknown000001', amount: 100, status: 'processed' }))).body.data.result).toBe('IGNORED_UNKNOWN_PAYMENT');
  });
});

describe('reconciliation', () => {
  const age = (intentId, minutes) => A.tenant.models.PaymentIntent.collection.updateOne({ _id: intentId }, { $set: { createdAt: new Date(Date.now() - minutes * 60_000) } });

  it('settles a payment Razorpay captured that neither the browser nor the webhook reported, once', async () => {
    const o = (await P.post('/api/v1/payments/online/orders', { studentId: s.missed.id })).body.data;
    const rp = fake.payOrder(o.orderId);
    const intent = await A.tenant.models.PaymentIntent.findOne({ razorpayOrderId: o.orderId }).lean();
    await age(intent._id, 1);
    expect((await A.superAdmin.post('/api/v1/integrations/razorpay/reconcile', {})).body.data.settled).toBe(0);
    await age(intent._id, 5);
    const run = await A.superAdmin.post('/api/v1/integrations/razorpay/reconcile', {});
    expect(run.body.data).toMatchObject({ settled: 1 });
    expect(await A.tenant.models.Payment.countDocuments({ 'razorpay.paymentId': rp.id })).toBe(1);
    expect((await bills('missed')).every((b) => b.status === 'PAID')).toBe(true);
    expect((await A.tenant.models.AuditLog.findOne({ action: 'ONLINE_PAYMENT_RECEIVED', 'metadata.razorpayPaymentId': rp.id }).lean()).metadata.source).toBe('reconcile');
    expect((await A.superAdmin.post('/api/v1/integrations/razorpay/reconcile', {})).body.data.settled).toBe(0);
    expect(await A.tenant.models.Payment.countDocuments({ 'razorpay.paymentId': rp.id })).toBe(1);
  });

  it('keeps money that Razorpay captured but could not be settled on a visible list, and settles it once it can', async () => {
    const o = (await P.post('/api/v1/payments/online/orders', { studentId: s.attn.id })).body.data;
    const rp = fake.payOrder(o.orderId);
    const intent = await A.tenant.models.PaymentIntent.findOne({ razorpayOrderId: o.orderId }).lean();
    await age(intent._id, 5);
    await A.tenant.models.Student.updateOne({ _id: s.attn.id }, { $set: { deletedAt: new Date() } });
    const run = await A.superAdmin.post('/api/v1/integrations/razorpay/reconcile', {});
    expect(run.body.data).toMatchObject({ settled: 0, needsAttention: 1 });
    expect(await A.tenant.models.PaymentIntent.findById(intent._id).lean()).toMatchObject({ status: 'NEEDS_ATTENTION', failure: { code: 'SETTLE_FAILED' } });
    // Even long after, it is not aged out or expired.
    await A.tenant.models.PaymentIntent.collection.updateOne({ _id: intent._id }, { $set: { createdAt: new Date(Date.now() - 30 * 24 * 3_600_000), expiresAt: new Date(Date.now() - 1000) } });
    expect((await A.superAdmin.post('/api/v1/integrations/razorpay/reconcile', {})).body.data).toMatchObject({ needsAttention: 1, expired: 0 });
    expect((await A.admin.get('/api/v1/reports/online-payments')).body.data.intents.NEEDS_ATTENTION.count).toBe(1);

    await A.tenant.models.Student.updateOne({ _id: s.attn.id }, { $set: { deletedAt: null } });
    expect((await A.superAdmin.post('/api/v1/integrations/razorpay/reconcile', {})).body.data).toMatchObject({ settled: 1, needsAttention: 0 });
    expect(await A.tenant.models.PaymentIntent.findById(intent._id).lean()).toMatchObject({ status: 'PAID' });
    expect(await A.tenant.models.Payment.countDocuments({ 'razorpay.paymentId': rp.id })).toBe(1);
  });

  it('expires an order nobody paid, but leaves a fresh one alone; staff only', async () => {
    const old = (await P.post('/api/v1/payments/online/orders', { studentId: s.expiring.id })).body.data;
    const fresh = (await P.post('/api/v1/payments/online/orders', { studentId: s.young.id })).body.data;
    const oldIntent = await A.tenant.models.PaymentIntent.findOne({ razorpayOrderId: old.orderId }).lean();
    await age(oldIntent._id, 5);
    await A.tenant.models.PaymentIntent.collection.updateOne({ _id: oldIntent._id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    const run = await reconcileAll(ctx);
    expect(run).toMatchObject({ schools: 1, expired: 1 });
    expect((await A.tenant.models.PaymentIntent.findById(oldIntent._id).lean()).status).toBe('EXPIRED');
    expect((await A.tenant.models.PaymentIntent.findOne({ razorpayOrderId: fresh.orderId }).lean()).status).toBe('CREATED');
    expect((await A.admin.post('/api/v1/integrations/razorpay/reconcile', {})).status).toBe(403);
  });
});

describe('online payments report', () => {
  it('lists Razorpay payments with refunds and what is still open, for school admins only', async () => {
    const res = await A.admin.get('/api/v1/reports/online-payments');
    expect(res.status).toBe(200);
    const { items, intents, refunds } = res.body.data;
    expect(items.every((p) => p.method === 'RAZORPAY' && p.razorpayPaymentId)).toBe(true);
    expect(items.map((p) => p.status)).toEqual(expect.arrayContaining(['SUCCESS', 'REFUNDED']));
    expect(res.body.meta.summary.byMethod.RAZORPAY).toBeGreaterThan(0);
    expect(res.body.meta.summary.refunded.count).toBeGreaterThanOrEqual(3);
    expect(intents.PAID.count).toBeGreaterThan(0);
    expect(intents.EXPIRED.count).toBe(1);
    expect(intents.CREATED.count).toBe(1);
    expect(refunds.length).toBeGreaterThanOrEqual(3);
    expect(refunds.find((r) => r.status === 'FAILED')).toMatchObject({ error: expect.any(String) });
    expect((await A.teacher.get('/api/v1/reports/online-payments')).status).toBe(403);
    expect((await A.admin.get('/api/v1/reports/payments?method=RAZORPAY&status=REFUNDED')).body.data.every((p) => p.status === 'REFUNDED')).toBe(true);
    expect((await A.admin.get('/api/v1/reports/payments/pdf?method=RAZORPAY')).status).toBe(200);
  });
});
