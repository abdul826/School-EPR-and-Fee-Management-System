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
  heads.tuition = (await A.admin.post('/api/v1/fees/heads', { name: 'Tuition' })).body.data;
  heads.bus = (await A.admin.post('/api/v1/fees/heads', { name: 'Transport', isTransport: true })).body.data;
  heads.registration = (await A.admin.post('/api/v1/fees/heads', { name: 'Registration Fee' })).body.data;
  await A.admin.put('/api/v1/fees/structures', {
    academicYearId: A.year.id,
    classId: A.classes['Class 1'].id,
    items: [{ feeHeadId: heads.tuition.id, amountPaise: 210900 }, { feeHeadId: heads.bus.id, amountPaise: 80000 }],
  });

  const stop = (await A.admin.post('/api/v1/transport/stoppages', { name: 'Main Road', defaultMonthlyFeePaise: 80000 })).body.data;
  const add = async (key, overrides) => {
    const res = await A.admin.post('/api/v1/students', studentInput(A.classes, { admissionDate: '2025-04-01', ...overrides }));
    expect(res.status).toBe(201);
    students[key] = res.body.data;
    await A.tenant.models.Student.updateOne({ _id: res.body.data.id }, { $set: { admissionAcademicYearId: oldYear.id } });
  };
  await add('ishaan', { firstName: 'Ishaan', lastName: 'Mishra', transport: { uses: true, stoppageId: stop.id, monthlyFeePaise: 110000 } });
  await add('plain', { firstName: 'Plain', lastName: 'Student', previousDuesPaise: 50000 });
  await add('nostructure', { firstName: 'No', lastName: 'Structure', classId: A.classes['Class 3'].id, sectionId: A.classes['Class 3'].A });
  await add('leaver', { firstName: 'Soon', lastName: 'Gone' });
  expect((await A.admin.post('/api/v1/fees/generate', { periodFrom: '2026-04', periodTo: '2027-03', dryRun: false })).status).toBe(201);
  await A.admin.post(`/api/v1/students/${students.leaver.id}/leave`, { reason: 'Moved away' });
});

afterAll(async () => {
  await ctx?.cleanup();
});

const bill = async (key, period) => (await A.admin.get(`/api/v1/fees/invoices?studentId=${students[key].id}&period=${period}`)).body.data[0];
const lines = (invoice) => Object.fromEntries(invoice.lines.map((l) => [l.headName, l.amountPaise]));
const regen = (body) => A.admin.post('/api/v1/fees/generate/student', { studentId: students.ishaan.id, dryRun: false, ...body });

describe('single-student regeneration (FR-019)', () => {
  it('previews what changes when transport is dropped from August to March, without writing', async () => {
    const res = await A.admin.post('/api/v1/fees/generate/student', { studentId: students.ishaan.id, periodFrom: '2026-08', periodTo: '2027-03', excludedFeeHeadIds: [heads.bus.id] });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ dryRun: true, replaced: 8, created: 0, lockedPeriods: [], beforePaise: 8 * 320900, afterPaise: 8 * 210900 });
    expect(lines(await bill('ishaan', '2026-08')).Transport).toBe(110000);
  });

  it('re-bills the later months without transport (₹3,209 → ₹2,109), keeps earlier months, cancels old bills for the record', async () => {
    const res = await regen({ periodFrom: '2026-08', periodTo: '2027-03', excludedFeeHeadIds: [heads.bus.id] });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ replaced: 8, created: 0 });
    expect(lines(await bill('ishaan', '2026-08'))).toEqual({ Tuition: 210900 });
    expect((await bill('ishaan', '2026-08')).grossPaise).toBe(210900);
    expect(lines(await bill('ishaan', '2026-07')).Transport).toBe(110000);
    const all = await A.admin.get(`/api/v1/fees/invoices?studentId=${students.ishaan.id}&period=2026-08&includeCancelled=true`);
    expect(all.body.data.map((i) => i.status).sort()).toEqual(['CANCELLED', 'UNPAID']);
    expect(all.body.data.find((i) => i.status === 'CANCELLED').cancelReason).toBe('Regenerated');
    expect(await A.tenant.models.FeeInvoice.countDocuments({ studentId: students.ishaan.id, isLive: true })).toBe(12);
    const batch = (await A.admin.get('/api/v1/fees/batches')).body.data[0];
    expect(batch).toMatchObject({ kind: 'STUDENT', undoable: false });
    expect((await A.admin.post(`/api/v1/fees/generate/${batch.id}/undo`, { reason: 'Try undo' })).status).toBe(409);
    expect(await A.tenant.models.AuditLog.countDocuments({ action: 'FEES_REGENERATED' })).toBe(1);
  });

  it('never touches a bill with a payment or a hand-made write-off', async () => {
    await A.tenant.models.FeeInvoice.updateOne({ _id: (await bill('ishaan', '2026-04')).id }, { $set: { paidPaise: 100000, balancePaise: 220900, status: 'PARTIAL' } });
    const july = await bill('ishaan', '2026-07');
    expect((await A.admin.post(`/api/v1/fees/invoices/${july.id}/concessions`, { type: 'WRITE_OFF', amountPaise: 10000, reason: 'Hardship' })).status).toBe(201);
    const res = await regen({ periodFrom: '2026-04', periodTo: '2026-07', excludedFeeHeadIds: [heads.bus.id] });
    expect(res.body.data).toMatchObject({ lockedPeriods: ['2026-04', '2026-07'], replaced: 2 });
    expect(lines(await bill('ishaan', '2026-04')).Transport).toBe(110000);
    expect((await bill('ishaan', '2026-04')).paidPaise).toBe(100000);
    expect(lines(await bill('ishaan', '2026-07')).Transport).toBe(110000);
    expect(lines(await bill('ishaan', '2026-05'))).toEqual({ Tuition: 210900 });
    const locked = await regen({ periodFrom: '2026-04', periodTo: '2026-04' });
    expect(locked.status).toBe(409);
    expect(locked.body.error.message).toMatch(/locked/i);
  });

  it('keeps the previous dues on a single live bill', async () => {
    const before = await bill('plain', '2026-04');
    expect(lines(before)['Previous dues']).toBe(50000);
    const res = await A.admin.post('/api/v1/fees/generate/student', { studentId: students.plain.id, periodFrom: '2026-04', periodTo: '2026-05', dryRun: false });
    expect(res.status).toBe(201);
    expect(lines(await bill('plain', '2026-04'))['Previous dues']).toBe(50000);
    expect(await A.tenant.models.FeeInvoice.countDocuments({ studentId: students.plain.id, isLive: true, 'lines.type': 'PREV_DUE' })).toBe(1);
  });

  it('never cancels the bill that carries the previous dues without a replacement, and names months that would be cancelled', async () => {
    const both = [heads.tuition.id, heads.bus.id];
    const post = (body) => A.admin.post('/api/v1/fees/generate/student', { studentId: students.plain.id, excludedFeeHeadIds: both, ...body });
    const lost = await post({ periodFrom: '2026-04', periodTo: '2026-04', dryRun: false });
    expect(lost.status).toBe(409);
    expect(lost.body.error.code).toBe('PREVIOUS_DUES_WOULD_BE_LOST');
    expect((await bill('plain', '2026-04')).status).toBe('UNPAID');
    const preview = await post({ periodFrom: '2026-11', periodTo: '2026-12' });
    expect(preview.body.data).toMatchObject({ dryRun: true, replaced: 0, created: 0, cancelledPeriods: ['2026-11', '2026-12'], beforePaise: 2 * 210900, afterPaise: 0 });
  });
  it('rejects heads outside the structure, students who left, classes without a structure and bad ranges', async () => {
    const post = (body) => A.admin.post('/api/v1/fees/generate/student', { dryRun: false, ...body });
    expect((await post({ studentId: students.ishaan.id, periodFrom: '2026-08', periodTo: '2026-09', excludedFeeHeadIds: [heads.registration.id] })).status).toBe(400);
    expect((await post({ studentId: students.leaver.id, periodFrom: '2026-08', periodTo: '2026-09' })).status).toBe(409);
    const none = await post({ studentId: students.nostructure.id, periodFrom: '2026-08', periodTo: '2026-09' });
    expect(none.body.error.code).toBe('NO_STRUCTURE');
    expect((await post({ studentId: students.ishaan.id, periodFrom: '2026-09', periodTo: '2026-08' })).status).toBe(400);
  });
});

describe('extra charges (FR-020)', () => {
  it('adds a separate bill for a tie, leaving monthly bills alone', async () => {
    const res = await A.admin.post('/api/v1/fees/extra-charges', { studentId: students.plain.id, description: 'Tie / Belt', amountPaise: 35000, note: 'Uniform' });
    expect(res.status).toBe(201);
    expect(res.body.data.invoiceNo).toMatch(/^INV-2026-27-\d{6}$/);
    const extra = (await A.admin.get(`/api/v1/fees/invoices?studentId=${students.plain.id}`)).body.data.find((i) => i.kind === 'EXTRA');
    expect(extra).toMatchObject({ grossPaise: 35000, balancePaise: 35000, status: 'UNPAID', lines: [expect.objectContaining({ headName: 'Tie / Belt', type: 'EXTRA', amountPaise: 35000 })] });
    expect((await bill('plain', '2026-04')).grossPaise).toBe(210900 + 50000);
  });

  it('can be linked to a fee head, and is validated', async () => {
    const post = (body) => A.admin.post('/api/v1/fees/extra-charges', { studentId: students.plain.id, description: 'Registration', amountPaise: 50000, ...body });
    expect((await post({ feeHeadId: heads.registration.id })).status).toBe(201);
    expect((await post({ amountPaise: 0 })).status).toBe(400);
    expect((await post({ amountPaise: 10.5 })).status).toBe(400);
    expect((await post({ description: '' })).status).toBe(400);
    expect((await post({ feeHeadId: '000000000000000000000000' })).status).toBe(400);
    expect((await post({ studentId: students.leaver.id })).status).toBe(409);
    expect((await post({ studentId: '000000000000000000000000' })).status).toBe(404);
    expect((await post({ dueDate: '2026-13-45' })).status).toBe(400);
    expect((await post({ dueDate: '2026-02-31' })).status).toBe(400);
    expect((await post({ dueDate: '2027-03-15' })).status).toBe(201);
  });
});

describe('write-off and concessions (FR-022)', () => {
  let target;

  beforeAll(async () => {
    target = await bill('plain', '2026-09');
  });

  it('takes a fixed amount or a percentage of what is owed, as recorded concessions', async () => {
    const fixed = await A.admin.post(`/api/v1/fees/invoices/${target.id}/concessions`, { type: 'MANUAL', amountPaise: 10900, reason: 'Sibling discount' });
    expect(fixed.body.data).toMatchObject({ amountPaise: 10900, balancePaise: 200000, status: 'UNPAID' });
    const percent = await A.admin.post(`/api/v1/fees/invoices/${target.id}/concessions`, { type: 'MANUAL', percentBp: 1000, reason: 'Merit' });
    expect(percent.body.data).toMatchObject({ amountPaise: 20000, balancePaise: 180000 });
    const detail = (await A.admin.get(`/api/v1/fees/invoices/${target.id}`)).body.data;
    expect(detail).toMatchObject({ concessionPaise: 30900, netPaise: 180000, balancePaise: 180000, grossPaise: 210900 });
    expect(detail.concessions.map((c) => c.type)).toEqual(['MANUAL', 'MANUAL']);
  });

  it('writes off the whole balance when no amount is given: the bill shows as paid and the write-off is on record', async () => {
    const res = await A.admin.post(`/api/v1/fees/invoices/${target.id}/concessions`, { type: 'WRITE_OFF', reason: 'Family in hardship' });
    expect(res.body.data).toMatchObject({ amountPaise: 180000, balancePaise: 0, status: 'PAID' });
    expect(await A.tenant.models.Concession.countDocuments({ type: 'WRITE_OFF', invoiceId: target.id })).toBe(1);
    expect((await A.admin.post(`/api/v1/fees/invoices/${target.id}/concessions`, { type: 'WRITE_OFF', reason: 'Again please' })).status).toBe(409);
    expect(await A.tenant.models.AuditLog.countDocuments({ action: 'FEE_WRITTEN_OFF' })).toBeGreaterThanOrEqual(2);
  });

  it('is limited to what is owed and needs a reason, even on a part-paid bill', async () => {
    const part = await bill('ishaan', '2026-04'); // part-paid in an earlier test
    const post = (body) => A.admin.post(`/api/v1/fees/invoices/${part.id}/concessions`, body);
    expect((await post({ type: 'WRITE_OFF', amountPaise: 999_999_99, reason: 'Too much' })).status).toBe(400);
    expect((await post({ type: 'WRITE_OFF', amountPaise: 1000, reason: '' })).status).toBe(400);
    expect((await post({ type: 'MANUAL', reason: 'No amount' })).status).toBe(400);
    expect((await post({ type: 'MANUAL', amountPaise: 1000, percentBp: 100, reason: 'Both' })).status).toBe(400);
    const ok = await post({ type: 'WRITE_OFF', reason: 'Clear remaining dues' });
    expect(ok.body.data).toMatchObject({ amountPaise: 220900, balancePaise: 0, status: 'PAID' });
    const after = (await A.admin.get(`/api/v1/fees/invoices/${part.id}`)).body.data;
    expect(after).toMatchObject({ paidPaise: 100000, netPaise: 100000, locked: true });
  });

  it('reverses a hand-made concession once, but not a new-admission one', async () => {
    const detail = (await A.admin.get(`/api/v1/fees/invoices/${target.id}`)).body.data;
    const manual = detail.concessions.find((c) => c.type === 'MANUAL');
    expect((await A.admin.post(`/api/v1/fees/concessions/${manual.id}/revoke`, {})).status).toBe(400);
    const res = await A.admin.post(`/api/v1/fees/concessions/${manual.id}/revoke`, { reason: 'Entered by mistake' });
    expect(res.body.data).toMatchObject({ revoked: true, balancePaise: manual.amountPaise });
    expect((await A.admin.post(`/api/v1/fees/concessions/${manual.id}/revoke`, { reason: 'Again please' })).status).toBe(409);
    const after = (await A.admin.get(`/api/v1/fees/invoices/${target.id}`)).body.data;
    expect(after.status).toBe('UNPAID');
    expect(after.balancePaise + after.concessionPaise).toBe(after.grossPaise);
    const auto = await A.tenant.models.Concession.create({ type: 'NEW_ADMISSION', studentId: students.plain.id, invoiceId: target.id, amountPaise: 100 });
    expect((await A.admin.post(`/api/v1/fees/concessions/${auto.id}/revoke`, { reason: 'Not allowed' })).status).toBe(409);
    await A.tenant.models.Concession.deleteOne({ _id: auto._id });
  });
});

describe('cancelling a bill and the bill lock (FR-021)', () => {
  it('cancels an unpaid bill raised by mistake, with a reason', async () => {
    const extra = (await A.admin.get(`/api/v1/fees/invoices?studentId=${students.plain.id}`)).body.data.find((i) => i.kind === 'EXTRA');
    expect((await A.admin.post(`/api/v1/fees/invoices/${extra.id}/cancel`, {})).status).toBe(400);
    expect((await A.admin.post(`/api/v1/fees/invoices/${extra.id}/cancel`, { reason: 'Charged by mistake' })).body.data).toEqual({ cancelled: true });
    expect((await A.admin.post(`/api/v1/fees/invoices/${extra.id}/cancel`, { reason: 'Twice please' })).status).toBe(409);
    expect((await A.admin.get(`/api/v1/fees/invoices?studentId=${students.plain.id}`)).body.data.map((i) => i.id)).not.toContain(extra.id);
  });

  it('refuses to cancel a bill that has a payment', async () => {
    const paid = await bill('ishaan', '2026-04');
    const res = await A.admin.post(`/api/v1/fees/invoices/${paid.id}/cancel`, { reason: 'Try to cancel' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('BILL_LOCKED');
    expect(res.body.error.message).toMatch(/Void the payment/);
    expect((await bill('ishaan', '2026-04')).status).not.toBe('CANCELLED');
  });
});

describe('student fee ledger', () => {
  it('lists the bills and totals billed / paid / remaining up to a month', async () => {
    const res = await A.admin.get(`/api/v1/fees/students/${students.ishaan.id}/ledger?upTo=2026-06`);
    expect(res.status).toBe(200);
    expect(res.body.data.student).toMatchObject({ name: 'Ishaan Mishra', className: 'Class 1', sectionName: 'A' });
    expect(res.body.data.items).toHaveLength(12);
    // April 3,209 (₹1,000 paid, balance written off), May and June regenerated without transport.
    expect(res.body.data.totals).toMatchObject({ billedPaise: 320900 + 210900 + 210900, paidPaise: 100000, concessionPaise: 220900, balancePaise: 421800 });
    expect(res.body.data.totals.outstandingPaise).toBeGreaterThan(res.body.data.totals.balancePaise);
    expect(res.body.data.creditBalancePaise).toBe(0);
    expect((await A.admin.get(`/api/v1/fees/students/${students.ishaan.id}/ledger?upTo=June`)).status).toBe(400);
    expect((await A.admin.get('/api/v1/fees/students/000000000000000000000000/ledger')).status).toBe(404);
  });

  it('includes late fee under the current policy', async () => {
    await A.admin.put('/api/v1/fees/policies', { lateFee: { enabled: true, perDayPaise: 1000, graceDays: 0, maxCapPaise: 4000 }, midSessionAdmission: { defaultPolicy: 'FULL_ANNUAL', headOverrides: [] } });
    const res = await A.admin.get(`/api/v1/fees/students/${students.plain.id}/ledger?upTo=2026-05`);
    expect(res.body.data.totals.lateFeePaise).toBe(8000); // April and May are long overdue, each capped at ₹40
    await A.admin.put('/api/v1/fees/policies', { lateFee: { enabled: false, perDayPaise: 0, graceDays: 0, maxCapPaise: 0 }, midSessionAdmission: { defaultPolicy: 'FULL_ANNUAL', headOverrides: [] } });
  });
});

describe('permissions & isolation', () => {
  it('is for school admins only and never crosses schools', async () => {
    const some = await bill('plain', '2026-10');
    const calls = [
      (c) => c.post('/api/v1/fees/extra-charges', { studentId: students.plain.id, description: 'Tie', amountPaise: 100 }),
      (c) => c.post(`/api/v1/fees/invoices/${some.id}/concessions`, { type: 'WRITE_OFF', reason: 'Not mine' }),
      (c) => c.post(`/api/v1/fees/invoices/${some.id}/cancel`, { reason: 'Not mine' }),
      (c) => c.post('/api/v1/fees/generate/student', { studentId: students.plain.id, periodFrom: '2026-10', periodTo: '2026-10' }),
      (c) => c.get(`/api/v1/fees/students/${students.plain.id}/ledger`),
    ];
    for (const call of calls) expect((await call(A.teacher)).status).toBe(403);
    expect((await calls[0](B.admin)).status).toBe(404);
    expect((await calls[1](B.admin)).status).toBe(404);
    expect((await calls[2](B.admin)).status).toBe(404);
    expect((await calls[4](B.admin)).status).toBe(404);
    expect((await bill('plain', '2026-10')).status).toBe('UNPAID');
  });
});
