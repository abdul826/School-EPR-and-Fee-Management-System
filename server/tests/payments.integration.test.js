import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { createTestContext } from './helpers/testContext.js';
import { setupSchool, studentInput } from './helpers/school.js';
import { planAllocation } from '../src/modules/payments/payments.service.js';

let ctx;
let app;
let A;
let B;
let oldYear;
const students = {};
let keySeq = 0;
const key = () => `test-key-${Date.now()}-${(keySeq += 1)}`;

beforeAll(async () => {
  ctx = await createTestContext();
  app = createApp(ctx);
  A = await setupSchool(ctx, app, 'school-a');
  B = await setupSchool(ctx, app, 'school-b', { teacherPhone: '9800000998' });
  oldYear = (await A.admin.post('/api/v1/academic-years', { startYear: 2025 })).body.data;
  const tuition = (await A.admin.post('/api/v1/fees/heads', { name: 'Tuition' })).body.data;
  await A.admin.put('/api/v1/fees/structures', { academicYearId: A.year.id, classId: A.classes['Class 1'].id, items: [{ feeHeadId: tuition.id, amountPaise: 100000 }] });
  for (const [k, first] of Object.entries({ main: 'Main', late: 'Late', ontime: 'Ontime' })) {
    const res = await A.admin.post('/api/v1/students', studentInput(A.classes, { firstName: first, admissionDate: '2025-04-01' }));
    students[k] = res.body.data;
    await A.tenant.models.Student.updateOne({ _id: res.body.data.id }, { $set: { admissionAcademicYearId: oldYear.id } });
  }
  expect((await A.admin.post('/api/v1/fees/generate', { periodFrom: '2026-04', periodTo: '2026-06', dryRun: false })).status).toBe(201);
});

afterAll(async () => {
  await ctx?.cleanup();
});

const pay = (body, { client = A.admin, idem = key() } = {}) => client.post('/api/v1/payments/collect', { method: 'CASH', upTo: '2026-06', ...body }, { 'Idempotency-Key': idem });
const bills = async (k) => (await A.admin.get(`/api/v1/fees/invoices?studentId=${students[k].id}`)).body.data;
const wallet = async (k) => (await A.tenant.models.Student.findById(students[k].id).lean()).creditBalancePaise;

describe('planAllocation (FIFO)', () => {
  const inv = (period, balancePaise, extra = {}) => ({ _id: period, invoiceNo: period, billingPeriod: period, dueDate: `${period}-10`, balancePaise, paidPaise: 0, grossPaise: balancePaise, netPaise: balancePaise, lines: [], ...extra });
  const none = { enabled: false };

  it('settles the oldest dues first and turns the rest into advance credit', () => {
    const plan = planAllocation({ invoices: [inv('2026-04', 100000), inv('2026-05', 100000)], cashPaise: 150000, creditPaise: 0, lateFeePolicy: none, paymentDate: '2026-06-01' });
    expect(plan.allocations.map((a) => [a.invoice.billingPeriod, a.appliedPaise, a.balanceAfterPaise])).toEqual([['2026-04', 100000, 0], ['2026-05', 50000, 50000]]);
    expect(plan).toMatchObject({ totalApplied: 150000, creditUsedPaise: 0, creditAddedPaise: 0 });
    expect(planAllocation({ invoices: [inv('2026-04', 100000)], cashPaise: 250000, creditPaise: 0, lateFeePolicy: none, paymentDate: '2026-06-01' })).toMatchObject({ totalApplied: 100000, creditAddedPaise: 150000 });
  });

  it('uses the credit wallet before the cash, and keeps money conserved', () => {
    const plan = planAllocation({ invoices: [inv('2026-07', 100000)], cashPaise: 10000, creditPaise: 150000, lateFeePolicy: none, paymentDate: '2026-07-05' });
    expect(plan).toMatchObject({ totalApplied: 100000, creditUsedPaise: 100000, creditAddedPaise: 10000 });
    for (const [cash, credit, due] of [[1, 0, 5], [500, 300, 1000], [999, 999, 1], [70, 0, 100]]) {
      const p = planAllocation({ invoices: [inv('2026-04', due)], cashPaise: cash, creditPaise: credit, lateFeePolicy: none, paymentDate: '2026-06-01' });
      expect(p.creditUsedPaise + (p.totalApplied - p.creditUsedPaise)).toBe(p.totalApplied);
      expect(cash + credit - p.totalApplied).toBe(credit - p.creditUsedPaise + p.creditAddedPaise);
    }
  });

  it('adds the late fee of the payment date to a bill the first time it is settled', () => {
    const policy = { enabled: true, perDayPaise: 1000, graceDays: 2, maxCapPaise: 5000 };
    const late = planAllocation({ invoices: [inv('2026-04', 100000)], cashPaise: 105000, creditPaise: 0, lateFeePolicy: policy, paymentDate: '2026-04-20' });
    expect(late.allocations[0]).toMatchObject({ lateFeeAddedPaise: 5000, appliedPaise: 105000, balanceAfterPaise: 0 });
    const early = planAllocation({ invoices: [inv('2026-04', 100000)], cashPaise: 100000, creditPaise: 0, lateFeePolicy: policy, paymentDate: '2026-04-09' });
    expect(early.allocations[0].lateFeeAddedPaise).toBe(0);
    const frozen = planAllocation({ invoices: [inv('2026-04', 40000, { lateFeeFrozen: true })], cashPaise: 40000, creditPaise: 0, lateFeePolicy: policy, paymentDate: '2026-12-01' });
    expect(frozen.allocations[0].lateFeeAddedPaise).toBe(0);
  });
});

describe('collecting a payment', () => {
  it('needs an Idempotency-Key and valid input', async () => {
    const noKey = await A.admin.post('/api/v1/payments/collect', { studentId: students.main.id, method: 'CASH', amountPaise: 1000 });
    expect(noKey.status).toBe(400);
    expect(noKey.body.error.details[0].path).toBe('Idempotency-Key');
    const base = { studentId: students.main.id };
    for (const bad of [{ amountPaise: 0 }, { amountPaise: -5 }, { amountPaise: 10.5 }, { amountPaise: 1000, method: 'BITCOIN' }, { amountPaise: 1000, paymentDate: '2099-01-01' }, { amountPaise: 1000, paymentDate: '2026-13-01' }, { amountPaise: 1000, utr: 'X1' }, { amountPaise: 1000, method: 'CHEQUE' }, { amountPaise: 1000, upTo: 'June' }]) {
      expect((await pay({ ...base, ...bad })).status).toBe(400);
    }
    expect((await pay({ studentId: '000000000000000000000000', amountPaise: 1000 })).status).toBe(404);
    expect(await A.tenant.models.Payment.countDocuments()).toBe(0);
  });

  it('spreads cash over the oldest dues first and issues a numbered receipt', async () => {
    const res = await pay({ studentId: students.main.id, amountPaise: 150000, note: 'Counter' });
    expect(res.status).toBe(201);
    const { payment, receiptId, balanceDuePaise } = res.body.data;
    expect(payment).toMatchObject({ method: 'CASH', status: 'SUCCESS', amountPaise: 150000, receiptNo: 'RCP-00001', creditAddedPaise: 0, creditUsedPaise: 0 });
    expect(payment.allocations.map((a) => [a.billingPeriod, a.appliedPaise, a.balanceAfterPaise])).toEqual([['2026-04', 100000, 0], ['2026-05', 50000, 50000]]);
    expect(balanceDuePaise).toBe(150000);
    const list = await bills('main');
    expect(list.map((b) => [b.billingPeriod, b.status, b.paidPaise, b.balancePaise, b.locked])).toEqual([['2026-04', 'PAID', 100000, 0, true], ['2026-05', 'PARTIAL', 50000, 50000, true], ['2026-06', 'UNPAID', 0, 100000, false]]);
    const receipt = (await A.admin.get(`/api/v1/receipts/${receiptId}`)).body.data;
    expect(receipt).toMatchObject({ receiptNo: 'RCP-00001', status: 'VALID', snapshot: { amountPaise: 150000, method: 'CASH', cashier: 'Admin', balanceDuePaise: 150000, student: { name: 'Main Kumar', className: 'Class 1', sectionName: 'A' }, academicYear: '2026-27' } });
    expect(receipt.snapshot.settlement.map((s) => s.label)).toEqual(['2026-04', '2026-05']);
    expect((await A.admin.get(`/api/v1/payments/${payment.id}`)).body.data.id).toBe(payment.id);
    expect(await A.tenant.models.AuditLog.countDocuments({ action: 'PAYMENT_COLLECTED' })).toBe(1);
  });

  it('answers a repeated request with the first result and never pays twice', async () => {
    const idem = key();
    const body = { studentId: students.main.id, amountPaise: 10000, method: 'UPI', utr: 'UTR123456' };
    const first = await pay(body, { idem });
    expect(first.status).toBe(201);
    const again = await pay(body, { idem });
    expect(again.status).toBe(200);
    expect(again.body.data).toMatchObject({ replayed: true, payment: { id: first.body.data.payment.id, receiptNo: first.body.data.payment.receiptNo } });
    expect(await A.tenant.models.Payment.countDocuments({ studentId: students.main.id })).toBe(2);
    expect(await A.tenant.models.Receipt.countDocuments()).toBe(2);
    const reused = await pay({ ...body, amountPaise: 20000 }, { idem });
    expect(reused.status).toBe(422);
    expect(reused.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect((await bills('main'))[1].paidPaise).toBe(60000);
  });

  it('turns an overpayment into advance credit and uses that credit on the next bills, with a traceable ledger', async () => {
    const over = await pay({ studentId: students.main.id, amountPaise: 300000 });
    expect(over.body.data.payment).toMatchObject({ creditAddedPaise: 160000, creditUsedPaise: 0 });
    expect((await bills('main')).every((b) => b.status === 'PAID')).toBe(true);
    const credit = await wallet('main');
    expect(credit).toBe(over.body.data.payment.creditAddedPaise);
    expect(credit).toBe(160000);
    expect((await A.admin.get(`/api/v1/payments/student/${students.main.id}/credit-ledger`)).body.data).toMatchObject({ balancePaise: credit, entries: [{ type: 'ADDED', amountPaise: credit, balanceAfterPaise: credit }] });

    // New bills are settled from the wallet right after generation (M5.2): July is paid without any cash.
    const generated = await A.admin.post('/api/v1/fees/generate', { periodFrom: '2026-07', periodTo: '2026-07', classIds: [A.classes['Class 1'].id], dryRun: false });
    expect(generated.status).toBe(201);
    expect((await bills('main')).find((b) => b.billingPeriod === '2026-07')).toMatchObject({ status: 'PAID', balancePaise: 0 });
    expect(await wallet('main')).toBe(credit - 100000);
    const next = await pay({ studentId: students.main.id, amountPaise: 10000, upTo: '2026-07' });
    expect(next.body.data.payment).toMatchObject({ creditUsedPaise: 0, creditAddedPaise: 10000 });
    expect(await wallet('main')).toBe(credit - 100000 + 10000);
    const ledger = (await A.admin.get(`/api/v1/payments/student/${students.main.id}/credit-ledger`)).body.data;
    expect(ledger.entries.map((e) => e.type)).toEqual(['ADDED', 'USED', 'ADDED']);
    expect(ledger.entries[0].balanceAfterPaise).toBe(await wallet('main'));
  });

  it('keeps money conserved: cash received = paid on bills + wallet', async () => {
    for (const k of ['main']) {
      const cash = (await A.tenant.models.Payment.find({ studentId: students[k].id, status: 'SUCCESS' }).lean()).reduce((s, p) => s + p.amountPaise, 0);
      const paid = (await A.tenant.models.FeeInvoice.find({ studentId: students[k].id, isLive: true }).lean()).reduce((s, i) => s + i.paidPaise, 0);
      expect(cash).toBe(paid + (await wallet(k)));
    }
  });
});

describe('late fee and backdating', () => {
  beforeAll(async () => {
    expect((await A.admin.put('/api/v1/fees/policies', { lateFee: { enabled: true, perDayPaise: 1000, graceDays: 2, maxCapPaise: 5000 }, midSessionAdmission: { defaultPolicy: 'FULL_ANNUAL', headOverrides: [] } })).status).toBe(200);
  });

  it('freezes the late fee of the payment date onto the bill', async () => {
    const res = await pay({ studentId: students.late.id, amountPaise: 105000, upTo: '2026-04', paymentDate: '2026-04-20' });
    expect(res.body.data.payment.allocations[0]).toMatchObject({ billingPeriod: '2026-04', lateFeeAddedPaise: 5000, appliedPaise: 105000, balanceAfterPaise: 0 });
    const [april] = await bills('late');
    expect(april).toMatchObject({ status: 'PAID', grossPaise: 105000, balancePaise: 0, lateFeeFrozen: true, lateFee: { lateFeePaise: 0 } });
    expect(april.lines.map((l) => l.type)).toEqual(['REGULAR', 'LATE_FEE']);
  });

  it('charges no late fee to a payment backdated to before the due date plus grace', async () => {
    const res = await pay({ studentId: students.ontime.id, amountPaise: 100000, upTo: '2026-04', paymentDate: '2026-04-11' });
    expect(res.body.data.payment.allocations[0].lateFeeAddedPaise).toBe(0);
    expect((await bills('ontime'))[0]).toMatchObject({ status: 'PAID', grossPaise: 100000 });
  });
});

describe('two payments at once', () => {
  it('never lets the same bills be paid twice; money stays conserved', async () => {
    const body = { studentId: students.ontime.id, amountPaise: 200000, upTo: '2026-06' };
    const results = await Promise.all([pay(body), pay(body), pay(body)]);
    expect(results.every((r) => [201, 409].includes(r.status))).toBe(true);
    expect(results.some((r) => r.status === 201)).toBe(true);
    const list = await A.tenant.models.FeeInvoice.find({ studentId: students.ontime.id, isLive: true }).lean();
    expect(list.every((i) => i.paidPaise <= i.netPaise && i.balancePaise === i.netPaise - i.paidPaise)).toBe(true);
    const cash = (await A.tenant.models.Payment.find({ studentId: students.ontime.id, status: 'SUCCESS' }).lean()).reduce((s, p) => s + p.amountPaise, 0);
    expect(cash).toBe(list.reduce((s, i) => s + i.paidPaise, 0) + (await wallet('ontime')));
  });

  it('a double-submit with the same key is processed once', async () => {
    const before = await A.tenant.models.Payment.countDocuments({ studentId: students.late.id });
    const idem = key();
    const body = { studentId: students.late.id, amountPaise: 5000, upTo: '2026-06' };
    const results = await Promise.all([pay(body, { idem }), pay(body, { idem })]);
    expect(results.every((r) => [200, 201, 409].includes(r.status))).toBe(true);
    expect(await A.tenant.models.Payment.countDocuments({ studentId: students.late.id })).toBe(before + 1);
  });

  it('keeps the finished response with the key in the same transaction as the money, so a later failure cannot allow a second payment', async () => {
    const idem = key();
    const res = await pay({ studentId: students.late.id, amountPaise: 1000, upTo: '2026-06' }, { idem });
    expect(res.status).toBe(201);
    const stored = await A.tenant.models.IdempotencyKey.findOne({ key: idem }).lean();
    expect(stored).toMatchObject({ status: 'DONE', response: { receiptId: res.body.data.receiptId, payment: { id: res.body.data.payment.id } } });
  });
});

describe('students created before the advance-credit wallet existed', () => {
  it('can overpay (credit added) and void it, although their wallet field is missing', async () => {
    const { Student } = A.tenant.models;
    await Student.collection.updateOne({ _id: new mongoose.Types.ObjectId(students.ontime.id) }, { $unset: { creditBalancePaise: '' } });
    expect((await Student.collection.findOne({ _id: new mongoose.Types.ObjectId(students.ontime.id) })).creditBalancePaise).toBeUndefined();
    const res = await pay({ studentId: students.ontime.id, amountPaise: 50000, upTo: '2026-06' });
    expect(res.status).toBe(201);
    const added = res.body.data.payment.creditAddedPaise;
    expect(added).toBeGreaterThan(0);
    expect(await wallet('ontime')).toBe(added);
    expect((await A.admin.post(`/api/v1/payments/${res.body.data.payment.id}/void`, { reason: 'Testing old student' })).status).toBe(200);
    expect(await wallet('ontime')).toBe(0);
  });
});

describe('receipts are frozen', () => {
  it('cannot be edited or deleted', async () => {
    const receipt = await A.tenant.models.Receipt.findOne().lean();
    await expect(A.tenant.models.Receipt.updateOne({ _id: receipt._id }, { $set: { 'snapshot.amountPaise': 1 } })).rejects.toThrow(/cannot be edited/);
    await expect(A.tenant.models.Receipt.deleteOne({ _id: receipt._id })).rejects.toThrow(/cannot be deleted/);
  });
});

describe('payment settings', () => {
  it('validates the UPI ID, and the receipt prefix applies to the next receipt', async () => {
    expect((await A.admin.put('/api/v1/payments/settings', { upiVpa: 'not a upi id' })).status).toBe(400);
    expect((await A.admin.put('/api/v1/payments/settings', { receiptPrefix: 'FEE-1' })).status).toBe(400);
    const saved = await A.admin.put('/api/v1/payments/settings', { upiVpa: 'school@okbank', upiPayeeName: 'Alpha School', receiptPrefix: 'fee' });
    expect(saved.body.data).toEqual({ upiVpa: 'school@okbank', upiPayeeName: 'Alpha School', receiptPrefix: 'FEE' });
    expect((await A.admin.get('/api/v1/payments/settings')).body.data.upiVpa).toBe('school@okbank');
    const res = await pay({ studentId: students.late.id, amountPaise: 1000 });
    expect(res.body.data.payment.receiptNo).toMatch(/^FEE-\d{5}$/);
    expect((await A.admin.put('/api/v1/payments/settings', { receiptPrefix: 'RCP' })).body.data.upiVpa).toBeNull();
  });
});

describe('permissions & isolation', () => {
  it('is for school admins only, and School B cannot touch School A', async () => {
    expect((await pay({ studentId: students.main.id, amountPaise: 1000 }, { client: A.teacher })).status).toBe(403);
    expect((await A.teacher.get(`/api/v1/payments/student/${students.main.id}`)).status).toBe(403);
    expect((await A.teacher.get('/api/v1/payments/settings')).status).toBe(403);
    expect((await pay({ studentId: students.main.id, amountPaise: 1000 }, { client: B.admin })).status).toBe(404);
    const payment = await A.tenant.models.Payment.findOne().lean();
    expect((await B.admin.get(`/api/v1/payments/${payment._id}`)).status).toBe(404);
    expect((await B.admin.get(`/api/v1/receipts/${payment.receiptId}`)).status).toBe(404);
    expect((await A.admin.get(`/api/v1/payments/student/${students.main.id}`)).body.data.length).toBeGreaterThan(2);
  });
});
