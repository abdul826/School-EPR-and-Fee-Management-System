import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createTestContext } from './helpers/testContext.js';
import { setupSchool, studentInput } from './helpers/school.js';

let ctx;
let app;
let A;
let B;
let oldYear;
const heads = {};
const students = {};

beforeAll(async () => {
  ctx = await createTestContext();
  app = createApp(ctx);
  A = await setupSchool(ctx, app, 'school-a');
  B = await setupSchool(ctx, app, 'school-b', { teacherPhone: '9800000998' });
  oldYear = (await A.admin.post('/api/v1/academic-years', { startYear: 2025 })).body.data;

  for (const [key, body] of Object.entries({
    tuition: { name: 'Tuition' },
    lab: { name: 'Lab Fee', spreadAnnually: true },
    bus: { name: 'Transport', isTransport: true },
    discount: { name: 'New Admission Discount', newAdmissionConcessionOnly: true },
  })) {
    heads[key] = (await A.admin.post('/api/v1/fees/heads', body)).body.data;
  }
  const item = (head, amountPaise, extra = {}) => ({ feeHeadId: head.id, amountPaise, ...extra });
  await A.admin.put('/api/v1/fees/structures', {
    academicYearId: A.year.id,
    classId: A.classes['Class 1'].id,
    items: [item(heads.tuition, 100000), item(heads.lab, 250000), item(heads.bus, 80000), item(heads.discount, 0, { percentBp: 1000 })],
  });
  await A.admin.put('/api/v1/fees/structures', { academicYearId: A.year.id, classId: A.classes['Class 2'].id, items: [item(heads.tuition, 100000), item(heads.lab, 250000)] });

  const add = async (key, overrides, { old = false } = {}) => {
    const res = await A.admin.post('/api/v1/students', studentInput(A.classes, overrides));
    expect(res.status).toBe(201);
    students[key] = res.body.data;
    // Students created through the API belong to the current session; older ones are moved to the previous session.
    if (old) await A.tenant.models.Student.updateOne({ _id: res.body.data.id }, { $set: { admissionAcademicYearId: oldYear.id } });
  };
  await add('old', { firstName: 'Old', lastName: 'Student', admissionDate: '2025-04-01', previousDuesPaise: 50000 }, { old: true });
  await add('fresh', { firstName: 'Fresh', lastName: 'Admit', admissionDate: '2026-04-10' });
  const stop = (await A.admin.post('/api/v1/transport/stoppages', { name: 'Main Road', defaultMonthlyFeePaise: 80000 })).body.data;
  await add('rider', { firstName: 'Bus', lastName: 'Rider', admissionDate: '2025-04-01', transport: { uses: true, stoppageId: stop.id, monthlyFeePaise: 90000 } }, { old: true });
  await add('left', { firstName: 'Gone', lastName: 'Away', admissionDate: '2025-04-01' }, { old: true });
  await A.admin.post(`/api/v1/students/${students.left.id}/leave`, { reason: 'Moved away' });
  await add('nostructure', { firstName: 'No', lastName: 'Structure', admissionDate: '2025-04-01', classId: A.classes['Class 3'].id, sectionId: A.classes['Class 3'].A }, { old: true });
});

afterAll(async () => {
  await ctx?.cleanup();
});

const gen = (body, client = A.admin) => client.post('/api/v1/fees/generate', { dryRun: false, ...body });
const invoicesOf = async (studentId, extra = '') => (await A.admin.get(`/api/v1/fees/invoices?studentId=${studentId}${extra}`)).body.data;
const lineMap = (invoice) => Object.fromEntries(invoice.lines.map((l) => [l.headName, l.amountPaise]));

describe('generation input', () => {
  it('validates the month range, session and format', async () => {
    const post = (body) => A.admin.post('/api/v1/fees/generate', body);
    expect((await post({ periodFrom: '2026-06', periodTo: '2026-05' })).body.error.details[0].path).toBe('periodTo');
    expect((await post({ periodFrom: '2026-03', periodTo: '2026-05' })).status).toBe(400);
    expect((await post({ periodFrom: '2026-04', periodTo: '2027-04' })).status).toBe(400);
    expect((await post({ periodFrom: '2026-4', periodTo: '2026-05' })).status).toBe(400);
    expect((await post({ periodFrom: '2026-04', periodTo: '2026-05', dueDay: 31 })).status).toBe(400);
    expect((await post({ periodFrom: '2026-04', periodTo: '2026-05', classIds: ['000000000000000000000000'] })).status).toBe(400);
  });

  it('previews by default without writing anything, and names classes that have no fee structure', async () => {
    const res = await A.admin.post('/api/v1/fees/generate', { periodFrom: '2026-04', periodTo: '2026-06' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ dryRun: true, students: 3, invoices: 9, alreadyBilled: 0, concessions: 3, grossPaise: 1_408_100, concessionPaise: 36_300, missingStructures: ['Class 3'] });
    expect(await A.tenant.models.FeeInvoice.countDocuments()).toBe(0);
  });
});

describe('monthly generation', () => {
  it('creates bills from the structure: spread installments, own transport fee, previous dues once, concession entries', async () => {
    const res = await gen({ periodFrom: '2026-04', periodTo: '2026-06' });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ dryRun: false, students: 3, invoices: 9, grossPaise: 1_408_100 });

    const old = await invoicesOf(students.old.id);
    expect(old.map((i) => i.billingPeriod)).toEqual(['2026-04', '2026-05', '2026-06']);
    expect(lineMap(old[0])).toEqual({ Tuition: 100000, 'Lab Fee': 20900, 'Previous dues': 50000 });
    expect(old[0]).toMatchObject({ kind: 'MONTHLY', dueDate: '2026-04-10', grossPaise: 170900, concessionPaise: 0, netPaise: 170900, paidPaise: 0, balancePaise: 170900, status: 'UNPAID', locked: false, className: 'Class 1', sectionName: 'A' });
    expect(lineMap(old[1])).toEqual({ Tuition: 100000, 'Lab Fee': 20900 });

    const rider = await invoicesOf(students.rider.id);
    expect(lineMap(rider[0])).toEqual({ Tuition: 100000, 'Lab Fee': 20900, Transport: 90000 });

    const fresh = await invoicesOf(students.fresh.id);
    expect(fresh[0]).toMatchObject({ grossPaise: 120900, concessionPaise: 12100, netPaise: 108800, balancePaise: 108800 });
    const detail = (await A.admin.get(`/api/v1/fees/invoices/${fresh[0].id}`)).body.data;
    expect(detail.concessions).toEqual([expect.objectContaining({ type: 'NEW_ADMISSION', headName: 'New Admission Discount', amountPaise: 12100, percentBp: 1000, revoked: false })]);

    const numbers = (await A.tenant.models.FeeInvoice.find().sort({ invoiceNo: 1 }).lean()).map((i) => i.invoiceNo);
    expect(numbers).toEqual(Array.from({ length: 9 }, (_, i) => `INV-2026-27-${String(i + 1).padStart(6, '0')}`));
    const raw = await A.tenant.models.FeeInvoice.findOne({ studentId: students.old.id }).lean();
    expect(raw.policySnapshot.midSessionAdmission.defaultPolicy).toBe('FULL_ANNUAL');
  });

  it('does not bill students who left, or classes without a fee structure', async () => {
    expect(await invoicesOf(students.left.id)).toEqual([]);
    expect(await invoicesOf(students.nostructure.id)).toEqual([]);
  });

  it('is idempotent: running the same months again bills nothing, a longer range only adds the new month', async () => {
    const again = await gen({ periodFrom: '2026-04', periodTo: '2026-06' });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('NOTHING_TO_GENERATE');
    const more = await gen({ periodFrom: '2026-04', periodTo: '2026-07' });
    expect(more.body.data).toMatchObject({ invoices: 3, alreadyBilled: 9, students: 3 });
    expect(await A.tenant.models.FeeInvoice.countDocuments({ isLive: true })).toBe(12);
    expect(await A.tenant.models.FeeInvoice.countDocuments({ 'lines.type': 'PREV_DUE' })).toBe(1);
    const july = (await A.tenant.models.FeeInvoice.find({ billingPeriod: '2026-07' }).sort({ invoiceNo: 1 }).lean()).map((i) => i.invoiceNo);
    expect(july).toEqual(['INV-2026-27-000010', 'INV-2026-27-000011', 'INV-2026-27-000012']);
  });

  it('uses the due day given for every month', async () => {
    const res = await gen({ periodFrom: '2026-08', periodTo: '2026-08', dueDay: 5, classIds: [A.classes['Class 1'].id] });
    expect(res.status).toBe(201);
    expect((await invoicesOf(students.old.id, '&period=2026-08'))[0].dueDate).toBe('2026-08-05');
  });
});

describe('invoice listing and late fee (Q-08)', () => {
  it('filters, paginates and totals', async () => {
    const all = await A.admin.get('/api/v1/fees/invoices?limit=5&page=1');
    expect(all.body.meta).toMatchObject({ page: 1, limit: 5, total: 15 });
    expect(all.body.data).toHaveLength(5);
    expect(all.body.meta.summary.balancePaise).toBe(all.body.meta.summary.netPaise);
    const aprilOnly = await A.admin.get(`/api/v1/fees/invoices?period=2026-04&classId=${A.classes['Class 1'].id}`);
    expect(aprilOnly.body.data.map((i) => i.student.name).sort()).toEqual(['Bus Rider', 'Fresh Admit', 'Old Student']);
    expect((await A.admin.get('/api/v1/fees/invoices?status=PAID')).body.data).toEqual([]);
    expect((await A.admin.get('/api/v1/fees/invoices?status=OPEN')).body.meta.total).toBe(15);
    expect((await A.admin.get('/api/v1/fees/invoices?limit=500')).status).toBe(400);
    expect((await A.admin.get('/api/v1/fees/invoices/000000000000000000000000')).status).toBe(404);
  });

  it('shows no late fee while the policy is off, then the capped amount once the school turns it on', async () => {
    const [april] = await invoicesOf(students.old.id, '&period=2026-04');
    expect(april.lateFee).toEqual({ daysLate: 0, lateFeePaise: 0 });
    const policy = { lateFee: { enabled: true, perDayPaise: 1000, graceDays: 2, maxCapPaise: 5000 }, midSessionAdmission: { defaultPolicy: 'FULL_ANNUAL', headOverrides: [] } };
    expect((await A.admin.put('/api/v1/fees/policies', policy)).status).toBe(200);
    const [late] = await invoicesOf(students.old.id, '&period=2026-04');
    expect(late.lateFee.lateFeePaise).toBe(5000);
    expect(late.lateFee.daysLate).toBeGreaterThan(5);
    expect(late.balancePaise).toBe(170900);
    await A.admin.put('/api/v1/fees/policies', { ...policy, lateFee: { enabled: false, perDayPaise: 0, graceDays: 0, maxCapPaise: 0 } });
  });
});

describe('undo last generation', () => {
  let batches;

  it('lists generations, newest first', async () => {
    batches = (await A.admin.get('/api/v1/fees/batches')).body.data;
    expect(batches.map((b) => b.periods)).toEqual([['2026-08'], ['2026-04', '2026-07'], ['2026-04', '2026-06']]);
    expect(batches[0]).toMatchObject({ status: 'COMPLETED', undoable: true, counts: { invoices: 3 } });
  });

  it('needs a reason and cancels the bills and their concession entries, keeping them for the record', async () => {
    const [aug] = batches;
    expect((await A.admin.post(`/api/v1/fees/generate/${aug.id}/undo`, {})).status).toBe(400);
    const res = await A.admin.post(`/api/v1/fees/generate/${aug.id}/undo`, { reason: 'Wrong due day' });
    expect(res.body.data).toMatchObject({ status: 'UNDONE', undoReason: 'Wrong due day', undoable: false });
    expect((await A.admin.post(`/api/v1/fees/generate/${aug.id}/undo`, { reason: 'again please' })).status).toBe(409);
    expect((await invoicesOf(students.old.id, '&period=2026-08'))).toEqual([]);
    const cancelled = await invoicesOf(students.old.id, '&period=2026-08&includeCancelled=true');
    expect(cancelled[0]).toMatchObject({ status: 'CANCELLED', cancelReason: 'Generation undone: Wrong due day' });
    // The month can be generated again, with new bill numbers.
    const again = await gen({ periodFrom: '2026-08', periodTo: '2026-08', classIds: [A.classes['Class 1'].id] });
    expect(again.body.data.invoices).toBe(3);
  });

  it('is refused once a bill has a payment or a hand-made write-off, and works after both are gone', async () => {
    const july = (await A.admin.get('/api/v1/fees/batches')).body.data.find((b) => b.periods[0] === '2026-04' && b.periods[1] === '2026-07');
    const bill = (await A.tenant.models.FeeInvoice.findOne({ generationBatchId: july.id }).lean())._id;
    await A.tenant.models.FeeInvoice.updateOne({ _id: bill }, { $set: { paidPaise: 1000 } });
    const paid = await A.admin.post(`/api/v1/fees/generate/${july.id}/undo`, { reason: 'Try undo' });
    expect(paid.status).toBe(409);
    expect(paid.body.error.code).toBe('UNDO_BLOCKED');
    expect(paid.body.error.details[0]).toContain('payment');
    await A.tenant.models.FeeInvoice.updateOne({ _id: bill }, { $set: { paidPaise: 0 } });

    // Hand-made write-off through the API (the bill counts it), then reversed again.
    const writeOff = await A.admin.post(`/api/v1/fees/invoices/${bill}/concessions`, { type: 'WRITE_OFF', amountPaise: 100, reason: 'Hardship' });
    expect(writeOff.status).toBe(201);
    const adjusted = await A.admin.post(`/api/v1/fees/generate/${july.id}/undo`, { reason: 'Try undo' });
    expect(adjusted.body.error.details[0]).toContain('write-off');
    expect((await A.admin.post(`/api/v1/fees/concessions/${writeOff.body.data.id}/revoke`, { reason: 'Mistake' })).status).toBe(200);

    // A new-admission bill that had a hand-made concession added and reversed is clean again: undo must not be blocked.
    const freshBill = (await invoicesOf(students.fresh.id, '&period=2026-07'))[0];
    const manual = await A.admin.post(`/api/v1/fees/invoices/${freshBill.id}/concessions`, { type: 'MANUAL', amountPaise: 100, reason: 'Merit' });
    expect((await A.admin.post(`/api/v1/fees/concessions/${manual.body.data.id}/revoke`, { reason: 'Mistake' })).status).toBe(200);

    expect((await A.admin.post(`/api/v1/fees/generate/${july.id}/undo`, { reason: 'Clean undo' })).status).toBe(200);
    expect(await A.tenant.models.FeeInvoice.countDocuments({ generationBatchId: july.id, isLive: true })).toBe(0);
  });

  it('can clean up a run that never finished, but does not show one that is still running', async () => {
    const { FeeGenerationBatch, FeeInvoice } = A.tenant.models;
    const template = await FeeInvoice.findOne({ isLive: true }).lean();
    const stale = await FeeGenerationBatch.create({ kind: 'BULK', academicYearId: A.year.id, periods: ['2027-02'], status: 'RUNNING' });
    await FeeGenerationBatch.collection.updateOne({ _id: stale._id }, { $set: { createdAt: new Date(Date.now() - 3_600_000) } });
    const running = await FeeGenerationBatch.create({ kind: 'BULK', academicYearId: A.year.id, periods: ['2027-03'], status: 'RUNNING' });
    await FeeInvoice.create({
      invoiceNo: 'INV-2026-27-999999',
      studentId: template.studentId,
      enrollmentId: template.enrollmentId,
      academicYearId: template.academicYearId,
      classId: template.classId,
      sectionId: template.sectionId,
      billingPeriod: '2027-02',
      dueDate: '2027-02-10',
      lines: [{ headName: 'Tuition', type: 'REGULAR', amountPaise: 1000 }],
      grossPaise: 1000,
      netPaise: 1000,
      balancePaise: 1000,
      generationBatchId: stale._id,
    });

    const batches = (await A.admin.get('/api/v1/fees/batches')).body.data;
    expect(batches.find((b) => b.id === String(stale._id))).toMatchObject({ status: 'INCOMPLETE', undoable: true });
    expect(batches.some((b) => b.id === String(running._id))).toBe(false);
    expect((await A.admin.post(`/api/v1/fees/generate/${running._id}/undo`, { reason: 'Still running' })).status).toBe(409);
    expect((await A.admin.post(`/api/v1/fees/generate/${stale._id}/undo`, { reason: 'Server stopped' })).body.data.status).toBe('UNDONE');
    expect(await FeeInvoice.countDocuments({ generationBatchId: stale._id, isLive: true })).toBe(0);
    await FeeGenerationBatch.deleteOne({ _id: running._id });
  });

  it('puts the previous dues on the first new bill after the bill that carried them is undone', async () => {
    const first = (await A.admin.get('/api/v1/fees/batches')).body.data.find((b) => b.periods[0] === '2026-04' && b.periods[1] === '2026-06');
    expect((await A.admin.post(`/api/v1/fees/generate/${first.id}/undo`, { reason: 'Redo from April' })).status).toBe(200);
    expect(await A.tenant.models.Concession.countDocuments({ generationBatchId: first.id, revokedAt: null })).toBe(0);
    const redo = await gen({ periodFrom: '2026-04', periodTo: '2026-04', classIds: [A.classes['Class 1'].id] });
    expect(redo.body.data.invoices).toBe(3);
    expect(lineMap((await invoicesOf(students.old.id, '&period=2026-04'))[0])['Previous dues']).toBe(50000);
    expect(await A.tenant.models.FeeInvoice.countDocuments({ isLive: true, 'lines.type': 'PREV_DUE' })).toBe(1);
  });
});

describe('mid-session admission policies (Q-09)', () => {
  let joiner;

  beforeAll(async () => {
    const add = async (overrides, old) => {
      const res = await A.admin.post('/api/v1/students', studentInput(A.classes, { classId: A.classes['Class 2'].id, sectionId: A.classes['Class 2'].A, ...overrides }));
      if (old) await A.tenant.models.Student.updateOne({ _id: res.body.data.id }, { $set: { admissionAcademicYearId: oldYear.id } });
      return res.body.data;
    };
    joiner = await add({ firstName: 'Mid', lastName: 'Joiner', admissionDate: '2026-08-16' }, false);
  });

  const withPolicy = (defaultPolicy, headOverrides = []) =>
    A.admin.put('/api/v1/fees/policies', { lateFee: { enabled: false, perDayPaise: 0, graceDays: 0, maxCapPaise: 0 }, midSessionAdmission: { defaultPolicy, headOverrides } });
  const runAndUndo = async (expectation) => {
    const res = await gen({ periodFrom: '2026-04', periodTo: '2026-08', classIds: [A.classes['Class 2'].id] });
    expect(res.status).toBe(201);
    const bills = await invoicesOf(joiner.id);
    expectation(bills);
    expect((await A.admin.post(`/api/v1/fees/generate/${res.body.data.batchId}/undo`, { reason: 'Policy check' })).status).toBe(200);
  };

  it('FULL_ANNUAL bills April to August', async () => {
    await withPolicy('FULL_ANNUAL');
    await runAndUndo((bills) => {
      expect(bills.map((b) => b.billingPeriod)).toEqual(['2026-04', '2026-05', '2026-06', '2026-07', '2026-08']);
      expect(lineMap(bills[0])).toEqual({ Tuition: 100000, 'Lab Fee': 20900 });
    });
  });

  it('REMAINING_MONTHS bills only from the admission month', async () => {
    await withPolicy('REMAINING_MONTHS');
    await runAndUndo((bills) => {
      expect(bills.map((b) => b.billingPeriod)).toEqual(['2026-08']);
      expect(lineMap(bills[0])).toEqual({ Tuition: 100000, 'Lab Fee': 20800 });
    });
  });

  it('PRORATED charges August by days (16 of 31) and spread heads in full', async () => {
    await withPolicy('PRORATED');
    await runAndUndo((bills) => {
      expect(bills.map((b) => b.billingPeriod)).toEqual(['2026-08']);
      expect(lineMap(bills[0])).toEqual({ Tuition: 51600, 'Lab Fee': 20800 });
    });
  });

  it('applies a per-head override on top of the school default', async () => {
    await withPolicy('REMAINING_MONTHS', [{ feeHeadId: heads.lab.id, policy: 'FULL_ANNUAL' }]);
    await runAndUndo((bills) => {
      expect(bills.map((b) => b.billingPeriod)).toEqual(['2026-04', '2026-05', '2026-06', '2026-07', '2026-08']);
      expect(lineMap(bills[0])).toEqual({ 'Lab Fee': 20900 });
      expect(lineMap(bills[4])).toEqual({ Tuition: 100000, 'Lab Fee': 20800 });
    });
    await withPolicy('FULL_ANNUAL');
  });
});

describe('concurrent generation', () => {
  it('never creates two bills for one student and month', async () => {
    const body = { periodFrom: '2027-03', periodTo: '2027-03', classIds: [A.classes['Class 2'].id] };
    const results = await Promise.all([gen(body), gen(body)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    const live = await A.tenant.models.FeeInvoice.find({ billingPeriod: '2027-03', isLive: true }).lean();
    expect(new Set(live.map((i) => String(i.studentId))).size).toBe(live.length);
    expect(live.length).toBeGreaterThan(0);
    // Whatever the losing run wrote before it noticed is cancelled, not left behind.
    expect(await A.tenant.models.FeeGenerationBatch.countDocuments({ status: 'RUNNING' })).toBe(0);
  });
});

describe('previous dues under concurrency', () => {
  it('are billed on one bill only, even when two runs for different months overlap', async () => {
    const { FeeInvoice } = A.tenant.models;
    // Start clean: cancel the old student's live bills so both runs see "no previous dues billed yet".
    await FeeInvoice.updateMany({ studentId: students.old.id, isLive: true }, { $set: { isLive: false, status: 'CANCELLED' } });
    const results = await Promise.all([
      gen({ periodFrom: '2026-10', periodTo: '2026-10', classIds: [A.classes['Class 1'].id] }),
      gen({ periodFrom: '2026-11', periodTo: '2026-11', classIds: [A.classes['Class 1'].id] }),
    ]);
    expect(results.every((r) => [201, 409].includes(r.status))).toBe(true);
    expect(results.some((r) => r.status === 201)).toBe(true);
    expect(await FeeInvoice.countDocuments({ studentId: students.old.id, isLive: true, 'lines.type': 'PREV_DUE' })).toBe(1);
  });
});

describe('permissions & isolation', () => {
  it('is for school admins only and never touches another school', async () => {
    expect((await A.teacher.post('/api/v1/fees/generate', { periodFrom: '2026-04', periodTo: '2026-04' })).status).toBe(403);
    expect((await A.teacher.get('/api/v1/fees/invoices')).status).toBe(403);
    expect((await A.teacher.get('/api/v1/fees/batches')).status).toBe(403);
    expect((await B.admin.get('/api/v1/fees/invoices')).body.data).toEqual([]);
    expect((await B.admin.get('/api/v1/fees/batches')).body.data).toEqual([]);
    const [batch] = (await A.admin.get('/api/v1/fees/batches')).body.data;
    expect((await B.admin.post(`/api/v1/fees/generate/${batch.id}/undo`, { reason: 'Other school' })).status).toBe(404);
    expect((await B.admin.post('/api/v1/fees/generate', { periodFrom: '2026-04', periodTo: '2026-04', dryRun: false })).status).toBe(409);
  });
});
