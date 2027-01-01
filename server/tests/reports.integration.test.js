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
const pays = {};
let seq = 0;

const pay = (k, body) => A.admin.post('/api/v1/payments/collect', { studentId: students[k].id, method: 'CASH', upTo: '2026-06', ...body }, { 'Idempotency-Key': `report-test-key-${(seq += 1)}` });

beforeAll(async () => {
  ctx = await createTestContext();
  app = createApp(ctx);
  A = await setupSchool(ctx, app, 'school-a');
  B = await setupSchool(ctx, app, 'school-b', { teacherPhone: '9800000998' });
  oldYear = (await A.admin.post('/api/v1/academic-years', { startYear: 2025 })).body.data;
  const tuition = (await A.admin.post('/api/v1/fees/heads', { name: 'Tuition' })).body.data;
  for (const name of ['Class 1', 'Class 2']) await A.admin.put('/api/v1/fees/structures', { academicYearId: A.year.id, classId: A.classes[name].id, items: [{ feeHeadId: tuition.id, amountPaise: 100000 }] });
  const add = async (k, firstName, cls) => {
    const res = await A.admin.post('/api/v1/students', studentInput(A.classes, { firstName, lastName: 'Test', admissionDate: '2025-04-01', classId: A.classes[cls].id, sectionId: A.classes[cls].A }));
    students[k] = res.body.data;
    await A.tenant.models.Student.updateOne({ _id: res.body.data.id }, { $set: { admissionAcademicYearId: oldYear.id } });
  };
  await add('asha', 'Asha', 'Class 1');
  await add('bilal', 'Bilal', 'Class 1');
  await add('chitra', 'Chitra', 'Class 2');
  await add('gone', 'Gone', 'Class 2');
  expect((await A.admin.post('/api/v1/fees/generate', { periodFrom: '2026-04', periodTo: '2026-06', dryRun: false })).status).toBe(201);
  await A.admin.post(`/api/v1/students/${students.gone.id}/leave`, { reason: 'Moved away' });

  pays.p1 = (await pay('asha', { amountPaise: 100000, paymentDate: '2026-04-15' })).body.data.payment;
  pays.p2 = (await pay('bilal', { amountPaise: 50000, method: 'UPI', utr: 'UTR1', paymentDate: '2026-05-10' })).body.data.payment;
  pays.p3 = (await pay('chitra', { amountPaise: 150000, paymentDate: '2026-05-20' })).body.data.payment;
  pays.p4 = (await pay('asha', { amountPaise: 20000, method: 'CHEQUE', cheque: { number: '555' }, paymentDate: '2026-05-25' })).body.data.payment;
  pays.p5 = (await pay('bilal', { amountPaise: 10000, paymentDate: '2026-06-01' })).body.data.payment;
  expect((await A.admin.post(`/api/v1/payments/${pays.p5.id}/void`, { reason: 'Wrong student' })).status).toBe(200);
});

afterAll(async () => {
  await ctx?.cleanup();
});

const get = (path, client = A.admin) => client.get(`/api/v1/reports/${path}`);
const receipts = (res) => res.body.data.map((p) => p.receiptNo);

describe('payments report', () => {
  it('lists every payment newest first with the money split by mode; voided and waiting cheques are shown apart', async () => {
    const res = await get('payments');
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(5);
    expect(res.body.data.map((p) => p.paymentDate)).toEqual(['2026-06-01', '2026-05-25', '2026-05-20', '2026-05-10', '2026-04-15']);
    expect(res.body.data[0]).toMatchObject({ status: 'VOIDED', method: 'CASH', student: { name: 'Bilal Test' }, className: 'Class 1', sectionName: 'A' });
    expect(res.body.meta).toMatchObject({ total: 5, summary: { count: 3, collectedPaise: 300000, byMethod: { CASH: 250000, UPI: 50000, CHEQUE: 0 }, creditUsedPaise: 0, voided: { count: 1, amountPaise: 10000 }, pendingCheques: { count: 1, amountPaise: 20000 } } });
  });

  it('filters by mode, dates, class, status and receipt number range; sorts by receipt serial', async () => {
    expect(receipts(await get('payments?method=UPI'))).toEqual([pays.p2.receiptNo]);
    expect((await get('payments?dateFrom=2026-05-01&dateTo=2026-05-31')).body.data.map((p) => p.id)).toEqual([pays.p4.id, pays.p3.id, pays.p2.id]);
    expect(receipts(await get(`payments?classId=${A.classes['Class 2'].id}`))).toEqual([pays.p3.receiptNo]);
    expect((await get('payments?status=VOIDED')).body.data).toHaveLength(1);
    const range = await get('payments?receiptFrom=2&receiptTo=3&sort=serial');
    expect(receipts(range)).toEqual([pays.p2.receiptNo, pays.p3.receiptNo]);
    expect(range.body.meta.summary.collectedPaise).toBe(200000);
  });

  it('searches by student name, admission number and receipt number, and paginates', async () => {
    expect((await get('payments?search=bilal')).body.data).toHaveLength(2);
    expect((await get(`payments?search=${students.chitra.admissionNo}`)).body.data.map((p) => p.id)).toEqual([pays.p3.id]);
    expect((await get(`payments?search=${pays.p1.receiptNo}`)).body.data.map((p) => p.id)).toEqual([pays.p1.id]);
    expect((await get('payments?search=Asha%20Test')).body.data).toHaveLength(2);
    const page2 = await get('payments?limit=2&page=2');
    expect(page2.body.data).toHaveLength(2);
    expect(page2.body.meta).toMatchObject({ page: 2, limit: 2, total: 5 });
  });

  it('rejects impossible filters', async () => {
    expect((await get('payments?dateFrom=2026-06-01&dateTo=2026-05-01')).status).toBe(400);
    expect((await get('payments?receiptFrom=5&receiptTo=2')).status).toBe(400);
    expect((await get('payments?method=GOLD')).status).toBe(400);
    expect((await get('payments?limit=500')).status).toBe(400);
    expect((await get('payments?dateFrom=2026-13-01')).status).toBe(400);
  });

  it('exports the collection report as a landscape A4 PDF', async () => {
    const res = await get('payments/pdf?method=CASH');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/application\/pdf/);
    const raw = res.body instanceof Buffer ? res.body : Buffer.from(res.text ?? '', 'latin1');
    expect(raw.subarray(0, 5).toString()).toBe('%PDF-');
    expect(raw.toString('latin1')).toContain('/MediaBox [0 0 841.89 595.28]');
  });
});

describe('defaulters', () => {
  it('lists students with open bills class by class, largest dues first; students who left are not listed', async () => {
    const res = await get('defaulters?upTo=2026-06');
    expect(res.body.data.upTo).toBe('2026-06');
    expect(res.body.data.items.map((i) => [i.name, i.className, i.months, i.duePaise])).toEqual([
      ['Bilal Test', 'Class 1', 3, 250000],
      ['Asha Test', 'Class 1', 2, 200000],
      ['Chitra Test', 'Class 2', 2, 150000],
    ]);
    expect(res.body.data.items[0]).toMatchObject({ admissionNo: students.bilal.admissionNo, guardianName: 'Rakesh Kumar', lateFeePaise: 0, payablePaise: 250000 });
    expect(res.body.data.classes).toEqual([{ className: 'Class 1', students: 2, payablePaise: 450000 }, { className: 'Class 2', students: 1, payablePaise: 150000 }]);
    expect(res.body.data.totals).toMatchObject({ students: 3, duePaise: 600000, payablePaise: 600000 });
  });

  it('narrows by month and class, and adds the late fee accrued today', async () => {
    expect((await get('defaulters?upTo=2026-04')).body.data.items.map((i) => i.name)).toEqual(['Bilal Test']);
    expect((await get(`defaulters?upTo=2026-06&classId=${A.classes['Class 2'].id}`)).body.data.items.map((i) => i.name)).toEqual(['Chitra Test']);
    await A.admin.put('/api/v1/fees/policies', { lateFee: { enabled: true, perDayPaise: 1000, graceDays: 0, maxCapPaise: 5000 }, midSessionAdmission: { defaultPolicy: 'FULL_ANNUAL', headOverrides: [] } });
    const late = (await get('defaulters?upTo=2026-06')).body.data;
    expect(late.items.find((i) => i.name === 'Asha Test')).toMatchObject({ lateFeePaise: 10000, payablePaise: 210000 });
    await A.admin.put('/api/v1/fees/policies', { lateFee: { enabled: false, perDayPaise: 0, graceDays: 0, maxCapPaise: 0 }, midSessionAdmission: { defaultPolicy: 'FULL_ANNUAL', headOverrides: [] } });
    expect((await get('defaulters?upTo=June')).status).toBe(400);
  });

  it('exports a PDF', async () => {
    const res = await get('defaulters/pdf?upTo=2026-06');
    expect(res.status).toBe(200);
    const raw = res.body instanceof Buffer ? res.body : Buffer.from(res.text ?? '', 'latin1');
    expect(raw.subarray(0, 5).toString()).toBe('%PDF-');
  });
});

describe('items sold', () => {
  it('groups one-off charges by item, ignoring case and cancelled bills', async () => {
    const charge = (k, description, amountPaise) => A.admin.post('/api/v1/fees/extra-charges', { studentId: students[k].id, description, amountPaise });
    await charge('asha', 'Tie', 35000);
    await charge('bilal', 'tie', 35000);
    await charge('chitra', 'Belt', 25000);
    const mistake = (await charge('chitra', 'Badge', 9000)).body.data;
    await A.admin.post(`/api/v1/fees/invoices/${mistake.id}/cancel`, { reason: 'Charged by mistake' });
    const res = await get('items-sold');
    expect(res.body.data.items.map((i) => [i.item.toLowerCase(), i.count, i.billedPaise, i.collectedPaise, i.duePaise])).toEqual([['tie', 2, 70000, 0, 70000], ['belt', 1, 25000, 0, 25000]]);
    expect(res.body.data.totals).toEqual({ count: 3, billedPaise: 95000, collectedPaise: 0 });
    expect((await get('items-sold?dateFrom=2001-01-01&dateTo=2001-12-31')).body.data.items).toEqual([]);
  });

  it('does not count a late fee added at payment time as money collected for the item', async () => {
    const tie = await A.tenant.models.FeeInvoice.findOne({ studentId: students.asha.id, kind: 'EXTRA', isLive: true }).lean();
    await A.tenant.models.FeeInvoice.collection.updateOne({ _id: tie._id }, { $push: { lines: { headName: 'Late fee', type: 'LATE_FEE', amountPaise: 5000 } }, $set: { paidPaise: 40000, balancePaise: 0, status: 'PAID' } });
    const item = (await get('items-sold')).body.data.items.find((i) => i.item.toLowerCase() === 'tie');
    expect(item).toMatchObject({ count: 2, billedPaise: 70000, collectedPaise: 35000, duePaise: 35000 });
  });
});

describe('detailed concessions', () => {
  let writeOff;

  beforeAll(async () => {
    const asha = (await A.admin.get(`/api/v1/fees/invoices?studentId=${students.asha.id}&period=2026-06`)).body.data[0];
    const bilal = (await A.admin.get(`/api/v1/fees/invoices?studentId=${students.bilal.id}&period=2026-06`)).body.data[0];
    writeOff = (await A.admin.post(`/api/v1/fees/invoices/${asha.id}/concessions`, { type: 'WRITE_OFF', amountPaise: 10000, reason: 'Family hardship' })).body.data;
    const manual = (await A.admin.post(`/api/v1/fees/invoices/${bilal.id}/concessions`, { type: 'MANUAL', amountPaise: 5000, reason: 'Sibling' })).body.data;
    await A.admin.post(`/api/v1/fees/concessions/${manual.id}/revoke`, { reason: 'Mistake' });
  });

  it('shows write-offs and concessions with the bill, reason and approver; reversed ones only on request', async () => {
    const res = await get('concessions');
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0]).toMatchObject({ id: writeOff.id, type: 'WRITE_OFF', amountPaise: 10000, reason: 'Family hardship', student: { name: 'Asha Test' }, className: 'Class 1', billingPeriod: '2026-06', approvedBy: 'Admin', reversed: false });
    expect(res.body.meta.summary).toMatchObject({ byType: { WRITE_OFF: { count: 1, amountPaise: 10000 }, MANUAL: { count: 0, amountPaise: 0 } }, totalPaise: 10000 });
    const all = await get('concessions?includeReversed=true');
    expect(all.body.data.map((c) => [c.type, c.reversed])).toEqual(expect.arrayContaining([['WRITE_OFF', false], ['MANUAL', true]]));
  });

  it('filters by type, class and date, and paginates', async () => {
    expect((await get('concessions?type=MANUAL')).body.data).toEqual([]);
    expect((await get('concessions?type=MANUAL&includeReversed=true')).body.data).toHaveLength(1);
    expect((await get(`concessions?classId=${A.classes['Class 2'].id}`)).body.data).toEqual([]);
    expect((await get('concessions?dateFrom=2001-01-01&dateTo=2001-12-31')).body.data).toEqual([]);
    expect((await get('concessions?dateFrom=2026-06-01&dateTo=2026-05-01')).status).toBe(400);
    expect((await get('concessions?limit=1&page=2&includeReversed=true')).body.data).toHaveLength(1);
  });
});

describe('permissions & isolation', () => {
  it('is for school admins only, and every school sees only its own money', async () => {
    for (const path of ['payments', 'payments/pdf', 'defaulters', 'defaulters/pdf', 'items-sold', 'concessions']) expect((await get(path, A.teacher)).status).toBe(403);
    expect((await get('payments', B.admin)).body.data).toEqual([]);
    expect((await get('defaulters', B.admin)).body.data.items).toEqual([]);
    expect((await get('concessions', B.admin)).body.data).toEqual([]);
    expect((await get('items-sold', B.admin)).body.data.items).toEqual([]);
  });
});
