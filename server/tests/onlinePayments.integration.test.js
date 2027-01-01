import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import { createApp } from '../src/app.js';
import { createTestContext } from './helpers/testContext.js';
import { setupSchool, signIn, studentInput, PASSWORD } from './helpers/school.js';
import { createSchoolUser } from './helpers/http.js';
import { startFakeRazorpay } from './helpers/fakeRazorpay.js';

let fake;
let ctx;
let app;
let A;
let P1;
let P2;
const s = {};

const KEYS = { keyId: 'rzp_test_AbCdEf123456', keySecret: 'secret-for-tests-1', webhookSecret: 'webhook-secret-1', accountId: 'acc_SchoolA0001' };
const signature = (orderId, paymentId, secret = KEYS.keySecret) => crypto.createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');
const order = (client, body) => client.post('/api/v1/payments/online/orders', body);
const verify = (client, orderId, paymentId, sig = signature(orderId, paymentId)) => client.post('/api/v1/payments/online/verify', { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: sig });
const payments = (k) => A.tenant.models.Payment.find({ studentId: s[k].id, method: 'RAZORPAY' }).lean();
const bills = async (k) => (await A.admin.get(`/api/v1/fees/invoices?studentId=${s[k].id}`)).body.data;
const wallet = async (k) => (await A.tenant.models.Student.findById(s[k].id).lean()).creditBalancePaise ?? 0;

beforeAll(async () => {
  fake = await startFakeRazorpay();
  fake.addKeys(KEYS.keyId, KEYS.keySecret);
  ctx = await createTestContext({ RAZORPAY_API_BASE: fake.url, RAZORPAY_AUTH_BASE: fake.url });
  app = createApp(ctx);
  A = await setupSchool(ctx, app, 'school-a');
  const oldYear = (await A.admin.post('/api/v1/academic-years', { startYear: 2025 })).body.data;
  const tuition = (await A.admin.post('/api/v1/fees/heads', { name: 'Tuition' })).body.data;
  await A.admin.put('/api/v1/fees/structures', { academicYearId: A.year.id, classId: A.classes['Class 1'].id, items: [{ feeHeadId: tuition.id, amountPaise: 100000 }] });
  const add = async (k, first) => {
    const res = await A.admin.post('/api/v1/students', studentInput(A.classes, { firstName: first, admissionDate: '2025-04-01' }));
    s[k] = res.body.data;
    await A.tenant.models.Student.updateOne({ _id: res.body.data.id }, { $set: { admissionAcademicYearId: oldYear.id } });
  };
  for (const [k, first] of Object.entries({ main: 'Main', other: 'Other', partial: 'Partial', race: 'Race', auth: 'Auth' })) await add(k, first);
  expect((await A.admin.post('/api/v1/fees/generate', { periodFrom: '2026-04', periodTo: '2026-06', dryRun: false })).status).toBe(201);
  // Joins after the bills were generated, so there is nothing to pay.
  await add('later', 'Later');

  expect((await A.superAdmin.put('/api/v1/integrations/razorpay', KEYS)).status).toBe(200);
  expect((await A.superAdmin.put('/api/v1/integrations/razorpay/online', { enabled: true })).status).toBe(200);

  await createSchoolUser(ctx, A.tenant, { fullName: 'Parent One', role: 'PARENT', phone: '+919811100001', password: PASSWORD, linkedStudentIds: [s.main.id, s.partial.id, s.race.id, s.auth.id, s.later.id] });
  await createSchoolUser(ctx, A.tenant, { fullName: 'Parent Two', role: 'PARENT', phone: '+919811100002', password: PASSWORD, linkedStudentIds: [s.other.id] });
  P1 = await signIn(app, A.host, '9811100001');
  P2 = await signIn(app, A.host, '9811100002');
});

afterAll(async () => {
  await ctx?.cleanup();
  await fake?.close();
});

describe('creating an online order', () => {
  it("works out the amount on the server and creates the order at the school's Razorpay account", async () => {
    const res = await order(P1, { studentId: s.main.id, amountPaise: 1 });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ amountPaise: 300000, currency: 'INR', keyId: KEYS.keyId, studentName: 'Main Kumar' });
    const created = fake.state.orders.get(res.body.data.orderId);
    expect(created).toMatchObject({ amount: 300000, currency: 'INR', receipt: res.body.data.intentId, notes: { tenantId: A.tenant.id, studentId: s.main.id } });
    expect(fake.requestsTo('/v1/orders').at(-1).auth).toMatch(/^Basic /);
    expect(await A.tenant.models.PaymentIntent.findOne({ razorpayOrderId: res.body.data.orderId }).lean()).toMatchObject({ status: 'CREATED', amountPaise: 300000 });
  });

  it('gives a second tap the same open order, and a different month its own amount', async () => {
    const first = (await order(P1, { studentId: s.main.id })).body.data;
    const again = (await order(P1, { studentId: s.main.id })).body.data;
    expect(again.orderId).toBe(first.orderId);
    const may = await order(P1, { studentId: s.main.id, upTo: '2026-05' });
    expect(may.body.data.amountPaise).toBe(200000);
    expect(may.body.data.orderId).not.toBe(first.orderId);
  });

  it('takes the advance credit off what has to be paid', async () => {
    await A.tenant.models.Student.updateOne({ _id: s.other.id }, { $set: { creditBalancePaise: 100000 } });
    expect((await order(P2, { studentId: s.other.id })).body.data.amountPaise).toBe(200000);
    await A.tenant.models.Student.updateOne({ _id: s.other.id }, { $set: { creditBalancePaise: 0 } });
  });

  it('is for parents of that child only, when online payments are on, and when something is due', async () => {
    expect((await order(A.admin, { studentId: s.main.id })).status).toBe(403);
    expect((await order(A.superAdmin, { studentId: s.main.id })).status).toBe(403);
    expect((await order(A.teacher, { studentId: s.main.id })).status).toBe(403);
    expect((await order(P2, { studentId: s.main.id })).status).toBe(404);
    expect((await order(P1, { studentId: s.other.id })).status).toBe(404);
    expect((await order(P1, { studentId: s.main.id, upTo: 'June' })).status).toBe(400);
    const none = await order(P1, { studentId: s.later.id });
    expect(none.status).toBe(409);
    expect(none.body.error.code).toBe('NOTHING_TO_PAY');
    await A.superAdmin.put('/api/v1/integrations/razorpay/online', { enabled: false });
    const off = await order(P1, { studentId: s.main.id });
    expect(off.status).toBe(409);
    expect(off.body.error.code).toBe('ONLINE_PAYMENTS_OFF');
    await A.superAdmin.put('/api/v1/integrations/razorpay/online', { enabled: true });
  });
});

describe('verifying a payment', () => {
  it('settles the oldest dues, issues a receipt, and answers a repeat with the same payment', async () => {
    const o = (await order(P1, { studentId: s.main.id })).body.data;
    const rp = fake.payOrder(o.orderId);
    const res = await verify(P1, o.orderId, rp.id);
    expect(res.status).toBe(201);
    const { payment, receiptId, balanceDuePaise } = res.body.data;
    expect(payment).toMatchObject({ method: 'RAZORPAY', status: 'SUCCESS', amountPaise: 300000, creditAddedPaise: 0, online: { orderId: o.orderId, paymentId: rp.id } });
    expect(payment.allocations.map((a) => [a.billingPeriod, a.appliedPaise])).toEqual([['2026-04', 100000], ['2026-05', 100000], ['2026-06', 100000]]);
    expect(balanceDuePaise).toBe(0);
    expect((await bills('main')).every((b) => b.status === 'PAID')).toBe(true);
    const receipt = (await A.admin.get(`/api/v1/receipts/${receiptId}`)).body.data;
    expect(receipt.snapshot).toMatchObject({ method: 'RAZORPAY', cashier: 'Online payment (Razorpay)', utr: rp.id, amountPaise: 300000 });
    expect(await A.tenant.models.PaymentIntent.findOne({ razorpayOrderId: o.orderId }).lean()).toMatchObject({ status: 'PAID', razorpayPaymentId: rp.id });

    const again = await verify(P1, o.orderId, rp.id);
    expect(again.status).toBe(200);
    expect(again.body.data).toMatchObject({ replayed: true, payment: { id: payment.id }, receiptId });
    expect(await payments('main')).toHaveLength(1);
    expect(await A.tenant.models.AuditLog.countDocuments({ action: 'ONLINE_PAYMENT_RECEIVED' })).toBe(1);
  });

  it("refuses a wrong signature, another parent's order and a payment of a different order; nothing is settled", async () => {
    const o = (await order(P1, { studentId: s.auth.id })).body.data;
    const rp = fake.payOrder(o.orderId);
    const bad = await verify(P1, o.orderId, rp.id, signature(o.orderId, rp.id, 'wrong-secret-1'));
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('SIGNATURE_INVALID');
    expect((await verify(P1, o.orderId, rp.id, '')).status).toBe(400);
    expect((await verify(P2, o.orderId, rp.id)).status).toBe(404);
    expect((await verify(A.admin, o.orderId, rp.id)).status).toBe(403);

    // A correctly signed pair that does not belong together (the payment is for another order).
    const otherOrder = (await order(P1, { studentId: s.auth.id, upTo: '2026-05' })).body.data;
    const mismatch = await verify(P1, otherOrder.orderId, rp.id);
    expect(mismatch.status).toBe(409);
    expect(mismatch.body.error.code).toBe('PAYMENT_ORDER_MISMATCH');
    expect(await payments('auth')).toHaveLength(0);
    expect((await bills('auth')).every((b) => b.status === 'UNPAID')).toBe(true);
  });

  it('does not settle a payment Razorpay has not captured, and captures an authorized one', async () => {
    const o = (await order(P1, { studentId: s.auth.id })).body.data;
    const failed = fake.payOrder(o.orderId, { status: 'failed' });
    const res = await verify(P1, o.orderId, failed.id);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('PAYMENT_NOT_CAPTURED');
    expect(await payments('auth')).toHaveLength(0);

    const authorized = fake.payOrder(o.orderId, { status: 'authorized' });
    const ok = await verify(P1, o.orderId, authorized.id);
    expect(ok.status).toBe(201);
    expect(fake.requestsTo(`/${authorized.id}/capture`)).toHaveLength(1);
    expect(fake.state.payments.get(authorized.id).status).toBe('captured');
  });

  it('settles what Razorpay says was captured, not what was ordered', async () => {
    const o = (await order(P1, { studentId: s.partial.id })).body.data;
    const rp = fake.payOrder(o.orderId, { amount: 150000 });
    const res = await verify(P1, o.orderId, rp.id);
    expect(res.status).toBe(201);
    expect(res.body.data.payment).toMatchObject({ amountPaise: 150000, creditAddedPaise: 0 });
    expect((await bills('partial')).map((b) => [b.billingPeriod, b.status, b.paidPaise])).toEqual([['2026-04', 'PAID', 100000], ['2026-05', 'PARTIAL', 50000], ['2026-06', 'UNPAID', 0]]);
    const audit = await A.tenant.models.AuditLog.findOne({ action: 'ONLINE_PAYMENT_RECEIVED', 'metadata.razorpayPaymentId': rp.id }).lean();
    expect(audit.metadata).toMatchObject({ amountPaise: 150000, expectedPaise: 300000, source: 'verify' });
  });

  it('never creates two payments when the same Razorpay payment is verified at the same moment', async () => {
    const o = (await order(P1, { studentId: s.race.id })).body.data;
    const rp = fake.payOrder(o.orderId);
    const results = await Promise.all([verify(P1, o.orderId, rp.id), verify(P1, o.orderId, rp.id), verify(P1, o.orderId, rp.id)]);
    expect(results.every((r) => [200, 201].includes(r.status))).toBe(true);
    expect(new Set(results.map((r) => r.body.data.payment.id)).size).toBe(1);
    expect(await payments('race')).toHaveLength(1);
    expect(await A.tenant.models.Receipt.countDocuments({ studentId: s.race.id })).toBe(1);
  });

  it('keeps money conserved: cash received = paid on bills + wallet', async () => {
    for (const k of ['main', 'partial', 'race']) {
      const cash = (await A.tenant.models.Payment.find({ studentId: s[k].id, status: 'SUCCESS' }).lean()).reduce((sum, p) => sum + p.amountPaise, 0);
      const paid = (await A.tenant.models.FeeInvoice.find({ studentId: s[k].id, isLive: true }).lean()).reduce((sum, i) => sum + i.paidPaise, 0);
      expect(cash).toBe(paid + (await wallet(k)));
    }
  });

  it('cannot be voided by staff (an online payment is refunded instead)', async () => {
    const p = (await payments('main'))[0];
    const res = await A.admin.post(`/api/v1/payments/${p._id}/void`, { reason: 'Trying to void' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('USE_REFUND');
  });
});

describe("the parent's fee screens", () => {
  it('lists only the linked children with what each owes, and the progress of an online payment', async () => {
    const list = (await P1.get('/api/v1/portal/children')).body.data;
    expect(list.map((c) => c.name).sort()).toEqual(['Auth Kumar', 'Later Kumar', 'Main Kumar', 'Partial Kumar', 'Race Kumar']);
    expect(list.find((c) => c.name === 'Main Kumar')).toMatchObject({ outstandingPaise: 0, payNowPaise: 0, className: 'Class 1', sectionName: 'A' });
    expect(list.find((c) => c.name === 'Partial Kumar')).toMatchObject({ outstandingPaise: 150000, payNowPaise: 150000 });
    // What the button asks for is what an order would be: advance credit already taken off.
    await A.tenant.models.Student.updateOne({ _id: s.other.id }, { $set: { creditBalancePaise: 100000 } });
    expect((await P2.get('/api/v1/portal/children')).body.data[0]).toMatchObject({ outstandingPaise: 300000, payNowPaise: 200000, creditBalancePaise: 100000 });
    await A.tenant.models.Student.updateOne({ _id: s.other.id }, { $set: { creditBalancePaise: 0 } });
    expect((await P2.get('/api/v1/portal/children')).body.data.map((c) => c.name)).toEqual(['Other Kumar']);
    expect((await P1.get('/api/v1/portal/online')).body.data).toEqual({ enabled: true });

    const o = (await order(P1, { studentId: s.partial.id })).body.data;
    expect((await P1.get(`/api/v1/payments/online/intents/${o.intentId}`)).body.data).toMatchObject({ status: 'CREATED', amountPaise: 150000, receiptId: null });
    expect((await P2.get(`/api/v1/payments/online/intents/${o.intentId}`)).status).toBe(404);
    const paid = (await payments('main'))[0];
    const intent = await A.tenant.models.PaymentIntent.findOne({ paymentId: paid._id }).lean();
    expect((await P1.get(`/api/v1/payments/online/intents/${intent._id}`)).body.data).toMatchObject({ status: 'PAID', receiptNo: paid.receiptNo });
  });

  it('shows the fees, payments and receipt of the parent\'s own child only', async () => {
    expect((await P1.get(`/api/v1/portal/children/${s.main.id}/fees`)).body.data).toMatchObject({ student: { name: 'Main Kumar' }, totals: { outstandingPaise: 0 } });
    expect((await P1.get(`/api/v1/portal/children/${s.main.id}/payments`)).body.data).toHaveLength(1);
    expect((await P2.get(`/api/v1/portal/children/${s.main.id}/fees`)).status).toBe(404);
    expect((await P2.get(`/api/v1/portal/children/${s.main.id}/payments`)).status).toBe(404);
    const receiptId = String((await payments('main'))[0].receiptId);
    const pdf = await P1.getBinary(`/api/v1/portal/receipts/${receiptId}/pdf`);
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toMatch(/pdf/);
    expect((await P2.getBinary(`/api/v1/portal/receipts/${receiptId}/pdf`)).status).toBe(404);
    expect((await A.admin.get('/api/v1/portal/children')).status).toBe(403);
    expect((await new (P1.constructor)(app, A.host).get('/api/v1/portal/children')).status).toBe(401);
  });
});
