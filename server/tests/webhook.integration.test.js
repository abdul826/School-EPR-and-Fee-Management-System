import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createTestContext } from './helpers/testContext.js';
import { setupSchool, signIn, studentInput, PASSWORD } from './helpers/school.js';
import { createSchoolUser } from './helpers/http.js';
import { startFakeRazorpay } from './helpers/fakeRazorpay.js';

let fake;
let ctx;
let app;
let A;
let B;
let P1;
const s = {};

const KEYS_A = { keyId: 'rzp_test_AbCdEf123456', keySecret: 'secret-for-tests-1', webhookSecret: 'webhook-secret-A1', accountId: 'acc_SchoolA0001' };
const KEYS_B = { keyId: 'rzp_test_SchoolB7654', keySecret: 'secret-for-tests-2', webhookSecret: 'webhook-secret-B2', accountId: 'acc_SchoolB0002' };
let eventSeq = 0;

const order = (k, body = {}) => P1.post('/api/v1/payments/online/orders', { studentId: s[k].id, ...body }).then((r) => r.body.data);
const payments = (k) => A.tenant.models.Payment.find({ studentId: s[k].id, method: 'RAZORPAY' }).lean();

function capturedEvent(rp, { account = KEYS_A.accountId, event = 'payment.captured' } = {}) {
  return { entity: 'event', account_id: account, event, payload: { payment: { entity: { id: rp.id, order_id: rp.order_id, amount: rp.amount, status: rp.status, notes: rp.notes } } } };
}

/** Sends a webhook exactly like Razorpay: raw JSON body, HMAC-SHA256 signature header, event id header. */
function hook(payload, { secret = KEYS_A.webhookSecret, eventId = `evt_${(eventSeq += 1)}`, signature, host = 'localhost' } = {}) {
  const body = JSON.stringify(payload);
  const sig = signature ?? crypto.createHmac('sha256', secret).update(body).digest('hex');
  let req = request(app).post('/api/v1/webhooks/razorpay').set('Host', host).set('Content-Type', 'application/json').set('X-Razorpay-Signature', sig);
  if (eventId) req = req.set('X-Razorpay-Event-Id', eventId);
  return req.send(body);
}

beforeAll(async () => {
  fake = await startFakeRazorpay();
  fake.addKeys(KEYS_A.keyId, KEYS_A.keySecret);
  fake.addKeys(KEYS_B.keyId, KEYS_B.keySecret);
  ctx = await createTestContext({ RAZORPAY_API_BASE: fake.url, RAZORPAY_AUTH_BASE: fake.url });
  app = createApp(ctx);
  A = await setupSchool(ctx, app, 'school-a');
  B = await setupSchool(ctx, app, 'school-b', { teacherPhone: '9800000998' });
  const oldYear = (await A.admin.post('/api/v1/academic-years', { startYear: 2025 })).body.data;
  const tuition = (await A.admin.post('/api/v1/fees/heads', { name: 'Tuition' })).body.data;
  await A.admin.put('/api/v1/fees/structures', { academicYearId: A.year.id, classId: A.classes['Class 1'].id, items: [{ feeHeadId: tuition.id, amountPaise: 100000 }] });
  for (const [k, first] of Object.entries({ one: 'One', two: 'Two', three: 'Three', four: 'Four', five: 'Five', six: 'Six', seven: 'Seven', eight: 'Eight' })) {
    const res = await A.admin.post('/api/v1/students', studentInput(A.classes, { firstName: first, admissionDate: '2025-04-01' }));
    s[k] = res.body.data;
    await A.tenant.models.Student.updateOne({ _id: res.body.data.id }, { $set: { admissionAcademicYearId: oldYear.id } });
  }
  expect((await A.admin.post('/api/v1/fees/generate', { periodFrom: '2026-04', periodTo: '2026-05', dryRun: false })).status).toBe(201);
  expect((await A.superAdmin.put('/api/v1/integrations/razorpay', KEYS_A)).status).toBe(200);
  expect((await A.superAdmin.put('/api/v1/integrations/razorpay/online', { enabled: true })).status).toBe(200);
  expect((await B.superAdmin.put('/api/v1/integrations/razorpay', KEYS_B)).status).toBe(200);
  await createSchoolUser(ctx, A.tenant, { fullName: 'Parent One', role: 'PARENT', phone: '+919811100001', password: PASSWORD, linkedStudentIds: Object.values(s).map((x) => x.id) });
  P1 = await signIn(app, A.host, '9811100001');
});

afterAll(async () => {
  await ctx?.cleanup();
  await fake?.close();
});

describe('Razorpay webhook', () => {
  it('settles a captured payment, and answers a repeat of the same event without paying twice', async () => {
    const o = await order('one');
    const rp = fake.payOrder(o.orderId);
    const evt = 'evt_repeat_1';
    const first = await hook(capturedEvent(rp), { eventId: evt });
    expect(first.status).toBe(200);
    expect(first.body.data).toEqual({ duplicate: false, result: 'SETTLED' });
    const [payment] = await payments('one');
    expect(payment).toMatchObject({ status: 'SUCCESS', amountPaise: 200000, razorpay: { paymentId: rp.id, signatureVerified: false } });
    expect(await A.tenant.models.PaymentIntent.findOne({ razorpayOrderId: o.orderId }).lean()).toMatchObject({ status: 'PAID' });
    expect(await A.tenant.models.AuditLog.findOne({ action: 'ONLINE_PAYMENT_RECEIVED', 'metadata.razorpayPaymentId': rp.id }).lean()).toMatchObject({ metadata: { source: 'webhook' } });

    const again = await hook(capturedEvent(rp), { eventId: evt });
    expect(again.status).toBe(200);
    expect(again.body.data).toMatchObject({ duplicate: true, result: 'SETTLED' });
    expect(await payments('one')).toHaveLength(1);
    expect(await A.tenant.models.WebhookEvent.countDocuments({ eventId: evt })).toBe(1);
  });

  it('pays once even when Razorpay sends payment.captured and order.paid for the same payment', async () => {
    const o = await order('two');
    const rp = fake.payOrder(o.orderId);
    expect((await hook(capturedEvent(rp))).body.data.result).toBe('SETTLED');
    const second = await hook({ ...capturedEvent(rp, { event: 'order.paid' }), payload: { payment: { entity: rp }, order: { entity: { id: o.orderId } } } });
    expect(second.status).toBe(200);
    expect(second.body.data.result).toBe('ALREADY_SETTLED');
    expect(await payments('two')).toHaveLength(1);
    expect(await A.tenant.models.Receipt.countDocuments({ studentId: s.two.id })).toBe(1);
  });

  it('checks the signature before trusting anything in the body', async () => {
    const o = await order('three');
    const rp = fake.payOrder(o.orderId);
    const before = await A.tenant.models.WebhookEvent.countDocuments();
    for (const bad of [{ signature: 'deadbeef' }, { secret: 'not-the-webhook-secret' }, { secret: KEYS_B.webhookSecret }]) {
      const res = await hook(capturedEvent(rp), bad);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('SIGNATURE_INVALID');
    }
    // A body changed after signing is refused too.
    const signed = crypto.createHmac('sha256', KEYS_A.webhookSecret).update(JSON.stringify(capturedEvent(rp))).digest('hex');
    expect((await hook({ ...capturedEvent(rp), extra: 1 }, { signature: signed })).status).toBe(400);
    expect((await hook(capturedEvent(rp), { eventId: null })).status).toBe(400);
    expect(await payments('three')).toHaveLength(0);
    expect(await A.tenant.models.WebhookEvent.countDocuments()).toBe(before);
  });

  it('refuses unknown accounts exactly like a wrong signature (no way to find out which accounts exist), and things that are not webhooks', async () => {
    const rp = fake.payOrder((await order('three')).orderId);
    const unknown = await hook(capturedEvent(rp, { account: 'acc_Nobody00001' }));
    const forged = await hook(capturedEvent(rp), { secret: 'not-the-webhook-secret' });
    expect([unknown.status, unknown.body.error.code]).toEqual([forged.status, forged.body.error.code]);
    expect(unknown.status).toBe(400);
    expect((await hook({ hello: 'world' })).status).toBe(400);
    expect((await hook(capturedEvent(rp, { account: 'not-an-account' }))).status).toBe(400);
    expect(await payments('three')).toHaveLength(0);
  });

  it("never lets one school's account settle another school's payment", async () => {
    const o = await order('four');
    const rp = fake.payOrder(o.orderId);
    // Signed correctly by School B for School B's account, but the order belongs to School A.
    const res = await hook(capturedEvent(rp, { account: KEYS_B.accountId }), { secret: KEYS_B.webhookSecret });
    expect(res.status).toBe(200);
    expect(res.body.data.result).toBe('IGNORED_OTHER_SCHOOL');
    // Even without the school noted on the payment, School B has no such order.
    const bare = await hook(capturedEvent({ ...rp, notes: {} }, { account: KEYS_B.accountId }), { secret: KEYS_B.webhookSecret });
    expect(bare.body.data.result).toBe('IGNORED_UNKNOWN_ORDER');
    // School A's account with School B's secret is not accepted at all.
    expect((await hook(capturedEvent(rp), { secret: KEYS_B.webhookSecret })).status).toBe(400);
    // A payment whose notes name another school is ignored even for the right account.
    const foreign = { ...rp, notes: { ...rp.notes, tenantId: B.tenant.id } };
    expect((await hook(capturedEvent(foreign))).body.data.result).toBe('IGNORED_OTHER_SCHOOL');
    expect(await payments('four')).toHaveLength(0);
    expect((await B.tenant.models.Payment.countDocuments())).toBe(0);
  });

  it('settles once when the checkout verify and the webhook arrive at the same moment', async () => {
    const o = await order('five');
    const rp = fake.payOrder(o.orderId);
    const sig = crypto.createHmac('sha256', KEYS_A.keySecret).update(`${o.orderId}|${rp.id}`).digest('hex');
    const results = await Promise.all([
      P1.post('/api/v1/payments/online/verify', { razorpay_order_id: o.orderId, razorpay_payment_id: rp.id, razorpay_signature: sig }),
      hook(capturedEvent(rp)),
      P1.post('/api/v1/payments/online/verify', { razorpay_order_id: o.orderId, razorpay_payment_id: rp.id, razorpay_signature: sig }),
      hook(capturedEvent(rp, { event: 'order.paid' })),
    ]);
    expect(results.every((r) => [200, 201].includes(r.status))).toBe(true);
    expect(await payments('five')).toHaveLength(1);
    expect(await A.tenant.models.Receipt.countDocuments({ studentId: s.five.id })).toBe(1);
    const cash = (await A.tenant.models.Payment.find({ studentId: s.five.id, status: 'SUCCESS' }).lean()).reduce((sum, p) => sum + p.amountPaise, 0);
    const paid = (await A.tenant.models.FeeInvoice.find({ studentId: s.five.id, isLive: true }).lean()).reduce((sum, i) => sum + i.paidPaise, 0);
    expect(cash).toBe(paid);
  });

  it('notes a failed attempt without closing the order, and a later capture still settles', async () => {
    const o = await order('six');
    const failed = fake.payOrder(o.orderId, { status: 'failed' });
    const res = await hook({ ...capturedEvent(failed, { event: 'payment.failed' }), payload: { payment: { entity: { ...failed, error_code: 'BAD_REQUEST_ERROR', error_description: 'Payment failed at bank' } } } });
    expect(res.body.data.result).toBe('FAILURE_NOTED');
    expect(await A.tenant.models.PaymentIntent.findOne({ razorpayOrderId: o.orderId }).lean()).toMatchObject({ status: 'CREATED', failure: { code: 'BAD_REQUEST_ERROR', reason: 'Payment failed at bank' } });
    const ok = fake.payOrder(o.orderId);
    expect((await hook(capturedEvent(ok))).body.data.result).toBe('SETTLED');
    expect(await A.tenant.models.PaymentIntent.findOne({ razorpayOrderId: o.orderId }).lean()).toMatchObject({ status: 'PAID' });
  });

  it('ignores events it does not act on, and a payment not captured yet', async () => {
    expect((await hook({ entity: 'event', account_id: KEYS_A.accountId, event: 'settlement.processed', payload: {} })).body.data.result).toBe('IGNORED_EVENT');
    const o = await order('three');
    const pending = fake.payOrder(o.orderId, { status: 'failed' });
    expect((await hook(capturedEvent(pending))).body.data.result).toBe('NOT_CAPTURED');
    expect(await payments('three')).toHaveLength(0);
  });

  it('takes over an event whose worker died, but not one that is still being processed', async () => {
    const o = await order('seven');
    const rp = fake.payOrder(o.orderId);
    const evt = 'evt_stale_1';
    const body = JSON.stringify(capturedEvent(rp));
    await A.tenant.models.WebhookEvent.collection.insertOne({ provider: 'RAZORPAY', eventId: evt, type: 'payment.captured', claimedAt: new Date(), createdAt: new Date(), updatedAt: new Date() });
    const busy = await hook(capturedEvent(rp), { eventId: evt });
    expect(busy.status).toBe(409);
    expect(busy.body.error.code).toBe('EVENT_IN_PROGRESS');
    await A.tenant.models.WebhookEvent.collection.updateOne({ eventId: evt }, { $set: { claimedAt: new Date(Date.now() - 5 * 60_000) } });
    const retry = await hook(JSON.parse(body), { eventId: evt });
    expect(retry.body.data).toEqual({ duplicate: false, result: 'SETTLED' });
    expect(await payments('seven')).toHaveLength(1);
  });

  it("does not let a school that registers someone else's account id receive or block that account's events", async () => {
    // School B registers School A's account id with its own keys and secret.
    expect((await B.superAdmin.put('/api/v1/integrations/razorpay', { ...KEYS_B, accountId: KEYS_A.accountId })).status).toBe(200);
    try {
      const o = await order('four');
      const rp = fake.payOrder(o.orderId);
      // Razorpay signs with School A's secret: it is attributed to School A and settles there.
      expect((await hook(capturedEvent(rp))).body.data.result).toBe('SETTLED');
      expect(await payments('four')).toHaveLength(1);
      // An event signed with School B's secret goes to School B only, which knows no such order.
      const other = fake.payOrder((await order('eight')).orderId);
      const res = await hook(capturedEvent(other), { secret: KEYS_B.webhookSecret });
      expect(res.body.data.result).toMatch(/^IGNORED_/);
      expect(await payments('eight')).toHaveLength(0);
      expect(await B.tenant.models.Payment.countDocuments()).toBe(0);
    } finally {
      await B.superAdmin.put('/api/v1/integrations/razorpay', KEYS_B);
    }
  });

  it('forgets an event it could not finish, so the retry from Razorpay is processed', async () => {
    const o = await order('three');
    const rp = fake.payOrder(o.orderId);
    const evt = 'evt_retry_1';
    fake.state.failFetchPayment = true;
    const broken = await hook(capturedEvent(rp), { eventId: evt });
    fake.state.failFetchPayment = false;
    expect(broken.status).toBe(502);
    expect(await A.tenant.models.WebhookEvent.countDocuments({ eventId: evt })).toBe(0);
    expect(await payments('three')).toHaveLength(0);
    const retry = await hook(capturedEvent(rp), { eventId: evt });
    expect(retry.body.data).toEqual({ duplicate: false, result: 'SETTLED' });
    expect(await payments('three')).toHaveLength(1);
  });
});
