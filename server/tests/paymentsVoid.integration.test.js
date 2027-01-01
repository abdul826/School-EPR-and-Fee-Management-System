import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createTestContext } from './helpers/testContext.js';
import { setupSchool, studentInput } from './helpers/school.js';

let ctx;
let app;
let A;
let B;
let oldYear;
const students = {};
let seq = 0;

beforeAll(async () => {
  ctx = await createTestContext();
  app = createApp(ctx);
  A = await setupSchool(ctx, app, 'school-a');
  B = await setupSchool(ctx, app, 'school-b', { teacherPhone: '9800000998' });
  oldYear = (await A.admin.post('/api/v1/academic-years', { startYear: 2025 })).body.data;
  const tuition = (await A.admin.post('/api/v1/fees/heads', { name: 'Tuition' })).body.data;
  await A.admin.put('/api/v1/fees/structures', { academicYearId: A.year.id, classId: A.classes['Class 1'].id, items: [{ feeHeadId: tuition.id, amountPaise: 100000 }] });
  for (const name of ['Void', 'Order', 'Cheque', 'Credit', 'Race', 'Late']) {
    const res = await A.admin.post('/api/v1/students', studentInput(A.classes, { firstName: name, admissionDate: '2025-04-01' }));
    students[name.toLowerCase()] = res.body.data;
    await A.tenant.models.Student.updateOne({ _id: res.body.data.id }, { $set: { admissionAcademicYearId: oldYear.id } });
  }
  expect((await A.admin.post('/api/v1/fees/generate', { periodFrom: '2026-04', periodTo: '2026-06', dryRun: false })).status).toBe(201);
});

afterAll(async () => {
  await ctx?.cleanup();
});

const post = (body, client = A.admin) => client.post('/api/v1/payments/collect', { method: 'CASH', upTo: '2026-06', ...body }, { 'Idempotency-Key': `void-test-key-${(seq += 1)}` });
const bills = async (k) => (await A.admin.get(`/api/v1/fees/invoices?studentId=${students[k].id}`)).body.data;
const wallet = async (k) => (await A.tenant.models.Student.findById(students[k].id).lean()).creditBalancePaise;
const voidIt = (id, reason = 'Entered wrongly', client = A.admin) => client.post(`/api/v1/payments/${id}/void`, { reason });

describe('void a payment', () => {
  it('needs a reason, restores the bills and the receipt shows VOID; the payment stays on record', async () => {
    const res = await post({ studentId: students.void.id, amountPaise: 150000 });
    const { payment, receiptId } = res.body.data;
    expect((await A.admin.post(`/api/v1/payments/${payment.id}/void`, {})).status).toBe(400);
    const voided = await voidIt(payment.id);
    expect(voided.status).toBe(200);
    expect(voided.body.data).toMatchObject({ status: 'VOIDED', void: { reason: 'Entered wrongly' }, amountPaise: 150000 });
    expect((await bills('void')).map((b) => [b.status, b.paidPaise, b.balancePaise, b.locked])).toEqual([['UNPAID', 0, 100000, false], ['UNPAID', 0, 100000, false], ['UNPAID', 0, 100000, false]]);
    expect((await A.admin.get(`/api/v1/receipts/${receiptId}`)).body.data.status).toBe('VOID');
    expect((await voidIt(payment.id)).status).toBe(409);
    expect((await A.admin.get(`/api/v1/payments/${payment.id}`)).body.data.status).toBe('VOIDED');
    expect(await A.tenant.models.AuditLog.countDocuments({ action: 'PAYMENT_VOIDED' })).toBe(1);
    // The bill is unlocked again.
    const april = (await bills('void'))[0];
    expect((await A.admin.post(`/api/v1/fees/invoices/${april.id}/concessions`, { type: 'MANUAL', amountPaise: 100, reason: 'Check unlocked' })).status).toBe(201);
    await A.admin.post(`/api/v1/fees/concessions/${(await A.admin.get(`/api/v1/fees/invoices/${april.id}`)).body.data.concessions[0].id}/revoke`, { reason: 'Undo check' });
  });

  it('removes the late fee the payment had frozen onto the bill', async () => {
    await A.admin.put('/api/v1/fees/policies', { lateFee: { enabled: true, perDayPaise: 1000, graceDays: 2, maxCapPaise: 5000 }, midSessionAdmission: { defaultPolicy: 'FULL_ANNUAL', headOverrides: [] } });
    const res = await post({ studentId: students.late.id, amountPaise: 105000, upTo: '2026-04', paymentDate: '2026-04-20' });
    expect((await bills('late'))[0]).toMatchObject({ status: 'PAID', grossPaise: 105000, lateFeeFrozen: true });
    await voidIt(res.body.data.payment.id);
    expect((await bills('late'))[0]).toMatchObject({ status: 'UNPAID', grossPaise: 100000, netPaise: 100000, balancePaise: 100000, paidPaise: 0, lateFeeFrozen: false });
    expect((await bills('late'))[0].lines.map((l) => l.type)).toEqual(['REGULAR']);
    await A.admin.put('/api/v1/fees/policies', { lateFee: { enabled: false, perDayPaise: 0, graceDays: 0, maxCapPaise: 0 }, midSessionAdmission: { defaultPolicy: 'FULL_ANNUAL', headOverrides: [] } });
  });

  it('must be done newest first when payments share a bill', async () => {
    const first = (await post({ studentId: students.order.id, amountPaise: 50000, upTo: '2026-04' })).body.data.payment;
    const second = (await post({ studentId: students.order.id, amountPaise: 50000, upTo: '2026-04' })).body.data.payment;
    const blocked = await voidIt(first.id);
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe('VOID_BLOCKED');
    expect((await voidIt(second.id)).status).toBe(200);
    expect((await bills('order'))[0]).toMatchObject({ status: 'PARTIAL', paidPaise: 50000 });
    expect((await voidIt(first.id)).status).toBe(200);
    expect((await bills('order'))[0]).toMatchObject({ status: 'UNPAID', paidPaise: 0 });
  });

  it('takes back advance credit, but not credit that was already used', async () => {
    const over = (await post({ studentId: students.credit.id, amountPaise: 400000 })).body.data.payment;
    expect(over.creditAddedPaise).toBe(100000);
    expect(await wallet('credit')).toBe(100000);
    // July is generated: the credit pays it automatically.
    const july = await A.admin.post('/api/v1/fees/generate', { periodFrom: '2026-07', periodTo: '2026-07', classIds: [A.classes['Class 1'].id], dryRun: false });
    expect(july.body.data.creditSettled).toBeGreaterThanOrEqual(1);
    expect(await wallet('credit')).toBe(0);
    const julyBill = (await bills('credit')).find((b) => b.billingPeriod === '2026-07');
    expect(julyBill).toMatchObject({ status: 'PAID', paidPaise: 100000 });
    const blocked = await voidIt(over.id);
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.message).toMatch(/already been used/);

    const settlement = (await A.admin.get(`/api/v1/payments/student/${students.credit.id}`)).body.data.find((p) => p.method === 'CREDIT');
    expect(settlement).toMatchObject({ status: 'SUCCESS', amountPaise: 0, creditUsedPaise: 100000, receiptNo: expect.stringMatching(/^RCP-\d{5}$/) });
    expect((await voidIt(settlement.id)).status).toBe(200);
    expect(await wallet('credit')).toBe(100000);
    expect((await voidIt(over.id)).status).toBe(200);
    expect(await wallet('credit')).toBe(0);
    const ledger = (await A.admin.get(`/api/v1/payments/student/${students.credit.id}/credit-ledger`)).body.data;
    expect(ledger.entries.map((e) => e.type)).toEqual(['REVERSED', 'REVERSED', 'USED', 'ADDED']);
    expect(ledger.entries.every((e, i, all) => i === all.length - 1 || e.balanceAfterPaise >= 0)).toBe(true);
    const dry = await A.admin.post('/api/v1/fees/generate', { periodFrom: '2026-08', periodTo: '2026-08' });
    expect(dry.body.data.creditSettled).toBeUndefined();
  });

  it('two voids at once: one wins, money stays consistent', async () => {
    const payment = (await post({ studentId: students.race.id, amountPaise: 100000, upTo: '2026-04' })).body.data.payment;
    const results = await Promise.all([voidIt(payment.id), voidIt(payment.id)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await bills('race'))[0]).toMatchObject({ status: 'UNPAID', paidPaise: 0, balancePaise: 100000 });
    expect(await A.tenant.models.Receipt.countDocuments({ paymentId: payment.id, status: 'VOID' })).toBe(1);
  });
});

describe('cheque payments (Q-05)', () => {
  const cheque = { method: 'CHEQUE', cheque: { number: '000123', bank: 'SBI', chequeDate: '2026-06-01' } };

  it('is recorded without touching the bills or issuing a receipt, then applied when it clears', async () => {
    const res = await post({ studentId: students.cheque.id, amountPaise: 150000, ...cheque });
    expect(res.status).toBe(201);
    const { payment } = res.body.data;
    expect(payment).toMatchObject({ method: 'CHEQUE', status: 'PENDING_CLEARANCE', receiptNo: null, cheque: { number: '000123', bank: 'SBI' }, allocations: [] });
    expect((await bills('cheque')).every((b) => b.paidPaise === 0)).toBe(true);
    expect(await A.tenant.models.Receipt.countDocuments({ paymentId: payment.id })).toBe(0);

    const cleared = await A.admin.post(`/api/v1/payments/${payment.id}/cheque/clear`, { clearedDate: '2026-06-15', upTo: '2026-06' });
    expect(cleared.status).toBe(200);
    expect(cleared.body.data.payment).toMatchObject({ status: 'SUCCESS', paymentDate: '2026-06-15', receiptNo: expect.stringMatching(/^RCP-\d{5}$/) });
    expect(cleared.body.data.payment.allocations.map((a) => a.appliedPaise)).toEqual([100000, 50000]);
    expect((await bills('cheque')).map((b) => b.status)).toEqual(['PAID', 'PARTIAL', 'UNPAID', 'UNPAID']);
    expect((await A.admin.post(`/api/v1/payments/${payment.id}/cheque/clear`, {})).status).toBe(409);
    expect((await A.admin.post(`/api/v1/payments/${payment.id}/cheque/bounce`, { reason: 'Too late' })).status).toBe(409);
    // A cleared cheque can be voided like any payment.
    expect((await voidIt(payment.id)).status).toBe(200);
    expect((await bills('cheque')).every((b) => b.paidPaise === 0)).toBe(true);
  });

  it('a bounced cheque changes nothing on the bills and cannot be cleared afterwards', async () => {
    const { payment } = (await post({ studentId: students.cheque.id, amountPaise: 100000, ...cheque })).body.data;
    expect((await A.admin.post(`/api/v1/payments/${payment.id}/cheque/bounce`, {})).status).toBe(400);
    const bounced = await A.admin.post(`/api/v1/payments/${payment.id}/cheque/bounce`, { reason: 'Insufficient funds' });
    expect(bounced.body.data).toMatchObject({ status: 'BOUNCED', bounce: { reason: 'Insufficient funds' } });
    expect((await bills('cheque')).every((b) => b.paidPaise === 0)).toBe(true);
    expect((await A.admin.post(`/api/v1/payments/${payment.id}/cheque/clear`, {})).status).toBe(409);
    expect((await voidIt(payment.id)).status).toBe(409);
  });

  it('needs the cheque details, is refused for cash, and a cash payment cannot be "cleared"', async () => {
    expect((await post({ studentId: students.cheque.id, amountPaise: 1000, method: 'CHEQUE' })).status).toBe(400);
    expect((await post({ studentId: students.cheque.id, amountPaise: 1000, method: 'CASH', cheque: { number: '1' } })).status).toBe(400);
    const cash = (await post({ studentId: students.cheque.id, amountPaise: 1000 })).body.data.payment;
    expect((await A.admin.post(`/api/v1/payments/${cash.id}/cheque/clear`, {})).status).toBe(409);
    expect((await A.admin.post(`/api/v1/payments/${cash.id}/cheque/clear`, { clearedDate: '2099-01-01' })).status).toBe(400);
  });
});

describe('permissions & isolation', () => {
  it('is for school admins only and never crosses schools', async () => {
    const payment = await A.tenant.models.Payment.findOne({ status: 'SUCCESS' }).lean();
    const calls = [(c) => voidIt(payment._id, 'Not allowed', c), (c) => c.post(`/api/v1/payments/${payment._id}/cheque/clear`, {}), (c) => c.post(`/api/v1/payments/${payment._id}/cheque/bounce`, { reason: 'Not allowed' })];
    for (const call of calls) expect((await call(A.teacher)).status).toBe(403);
    for (const call of calls) expect((await call(B.admin)).status).toBe(404);
    expect((await A.tenant.models.Payment.findById(payment._id).lean()).status).toBe('SUCCESS');
  });
});
