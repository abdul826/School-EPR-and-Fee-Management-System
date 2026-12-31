import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createTestContext } from './helpers/testContext.js';
import { setupSchool, studentInput } from './helpers/school.js';

let ctx;
let app;
let A;
let B;
const heads = {};

const sumOf = (a) => a.reduce((x, y) => x + y, 0);

beforeAll(async () => {
  ctx = await createTestContext();
  app = createApp(ctx);
  A = await setupSchool(ctx, app, 'school-a');
  B = await setupSchool(ctx, app, 'school-b', { teacherPhone: '9800000998' });
  for (const [key, body] of Object.entries({
    tuition: { name: 'Tuition' },
    lab: { name: 'Lab Fee', spreadAnnually: true },
    bus: { name: 'Transport', isTransport: true },
    discount: { name: 'New Admission Discount', newAdmissionConcessionOnly: true },
  })) {
    heads[key] = (await A.admin.post('/api/v1/fees/heads', body)).body.data;
  }
});

afterAll(async () => {
  await ctx?.cleanup();
});

const item = (head, amountPaise, extra = {}) => ({ feeHeadId: head.id, amountPaise, ...extra });

describe('fee structures', () => {
  it('previews exact installments: ₹2,500 spread over 12 months adds up to ₹2,500', async () => {
    const res = await A.admin.post('/api/v1/fees/structures/preview', { items: [item(heads.tuition, 100000), item(heads.lab, 250000)] });
    expect(res.status).toBe(200);
    const [tuition, lab] = res.body.data.items;
    expect(tuition).toMatchObject({ spread: false, installmentsPaise: Array(12).fill(100000) });
    expect(lab.spread).toBe(true);
    expect(sumOf(lab.installmentsPaise)).toBe(250000);
    expect(lab.installmentsPaise.slice(0, 4)).toEqual([20900, 20900, 20900, 20900]);
    expect(lab.installmentsPaise[4]).toBe(20800);
    expect(res.body.data.totals.annualPaise).toBe(1_200_000 + 250_000);
    expect(res.body.data.totals.monthlyPaise[0]).toBe(120_900);
  });

  it('lets an item override the head default for spreading', async () => {
    const res = await A.admin.post('/api/v1/fees/structures/preview', { items: [item(heads.lab, 120000, { spread: false })] });
    expect(res.body.data.items[0]).toMatchObject({ spread: false, installmentsPaise: Array(12).fill(120000) });
  });

  it('validates items: heads, amounts, duplicates, transport and concession rules', async () => {
    const post = (items) => A.admin.post('/api/v1/fees/structures/preview', { items });
    expect((await post([])).status).toBe(400);
    expect((await post([item(heads.tuition, 0)])).status).toBe(400);
    expect((await post([item(heads.tuition, 1000.5)])).status).toBe(400);
    expect((await post([item(heads.tuition, 1000), item(heads.tuition, 2000)])).status).toBe(400);
    expect((await post([{ feeHeadId: '000000000000000000000000', amountPaise: 1000 }])).status).toBe(400);
    expect((await post([item(heads.tuition, 1000, { percentBp: 500 })])).status).toBe(400);
    expect((await post([item(heads.bus, 80000, { spread: true })])).status).toBe(400);
    expect((await post([item(heads.discount, 0)])).status).toBe(400);
    expect((await post([item(heads.discount, 5000, { percentBp: 500 })])).status).toBe(400);
    const inactive = (await A.admin.post('/api/v1/fees/heads', { name: 'Old Head' })).body.data;
    await A.admin.patch(`/api/v1/fees/heads/${inactive.id}`, { isActive: false });
    expect((await post([item(inactive, 1000)])).status).toBe(400);
  });

  it('keeps transport and concessions out of the compulsory totals', async () => {
    const res = await A.admin.post('/api/v1/fees/structures/preview', {
      items: [item(heads.tuition, 100000), item(heads.bus, 80000), item(heads.discount, 0, { percentBp: 1000 }), item(heads.lab, 120000, { newAdmissionConcessionOnly: true })],
    });
    expect(res.body.data.totals.monthlyPaise).toEqual(Array(12).fill(100000));
    const [, bus, percent, flat] = res.body.data.items;
    expect(bus).toMatchObject({ isTransport: true, isOptional: true, installmentsPaise: Array(12).fill(80000) });
    expect(percent).toMatchObject({ newAdmissionConcessionOnly: true, percentBp: 1000, installmentsPaise: [] });
    expect(flat).toMatchObject({ newAdmissionConcessionOnly: true, spread: true });
    expect(sumOf(flat.installmentsPaise)).toBe(120000);
  });

  it('saves a class structure, replaces it, lists it and audits both', async () => {
    const body = { academicYearId: A.year.id, classId: A.classes['Class 1'].id, items: [item(heads.tuition, 100000), item(heads.lab, 250000)] };
    const created = await A.admin.put('/api/v1/fees/structures', body);
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({ className: 'Class 1', academicYear: '2026-27', totals: { annualPaise: 1_450_000 } });
    const replaced = await A.superAdmin.put('/api/v1/fees/structures', { ...body, items: [item(heads.tuition, 110000)] });
    expect(replaced.status).toBe(200);
    expect(replaced.body.data.totals.annualPaise).toBe(1_320_000);
    const list = await A.admin.get('/api/v1/fees/structures');
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0].items.map((i) => i.headName)).toEqual(['Tuition']);
    expect(await A.tenant.models.FeeStructure.countDocuments()).toBe(1);
    const logs = await A.tenant.models.AuditLog.find({ action: 'FEE_STRUCTURE_SAVED' }).sort({ createdAt: 1 }).lean();
    expect(logs.map((l) => l.metadata.created)).toEqual([true, false]);
    expect(logs[1].metadata).toMatchObject({ before: 1_450_000, after: 1_320_000 });
  });

  it('bulk setup fills many classes, skipping existing ones unless overwrite is chosen', async () => {
    const items = [item(heads.tuition, 90000)];
    const ids = [A.classes['Class 1'].id, A.classes['Class 2'].id, A.classes['Class 3'].id];
    const first = await A.admin.post('/api/v1/fees/structures/bulk', { academicYearId: A.year.id, classIds: ids, items });
    expect(first.body.data).toEqual({ created: ['Class 2', 'Class 3'], updated: [], skipped: ['Class 1'] });
    const again = await A.admin.post('/api/v1/fees/structures/bulk', { academicYearId: A.year.id, classIds: ids, items, overwrite: true });
    expect(again.body.data).toEqual({ created: [], updated: ['Class 1', 'Class 2', 'Class 3'], skipped: [] });
    expect((await A.admin.get('/api/v1/fees/structures')).body.data.map((s) => s.className)).toEqual(['Class 1', 'Class 2', 'Class 3']);
    expect((await A.admin.post('/api/v1/fees/structures/bulk', { academicYearId: A.year.id, classIds: [], items })).status).toBe(400);
    expect((await A.admin.post('/api/v1/fees/structures/bulk', { academicYearId: A.year.id, classIds: ['000000000000000000000000'], items })).status).toBe(400);
  });

  it('deletes a structure (audited) and rejects unknown ids', async () => {
    const [first] = (await A.admin.get('/api/v1/fees/structures')).body.data;
    expect((await A.admin.delete(`/api/v1/fees/structures/${first.id}`)).body.data).toEqual({ deleted: true });
    expect((await A.admin.delete(`/api/v1/fees/structures/${first.id}`)).status).toBe(404);
    expect((await A.admin.get('/api/v1/fees/structures')).body.data).toHaveLength(2);
    expect(await A.tenant.models.AuditLog.countDocuments({ action: 'FEE_STRUCTURE_DELETED' })).toBe(1);
  });
});

describe('transport fee bulk update', () => {
  let stopA;
  let stopB;

  beforeAll(async () => {
    stopA = (await A.admin.post('/api/v1/transport/stoppages', { name: 'Main Road', defaultMonthlyFeePaise: 80000 })).body.data;
    stopB = (await A.admin.post('/api/v1/transport/stoppages', { name: 'Station', defaultMonthlyFeePaise: 80000 })).body.data;
    await A.admin.post('/api/v1/transport/stoppages', { name: 'Airport', defaultMonthlyFeePaise: 120000 });
    const rider = (name, stoppageId, extra = {}) => A.admin.post('/api/v1/students', studentInput(A.classes, { firstName: name, transport: { uses: true, stoppageId, ...extra } }));
    await rider('One', stopA.id);
    await rider('Two', stopB.id);
    await rider('Three', stopA.id, { monthlyFeePaise: 50000 });
    await A.admin.post('/api/v1/students', studentInput(A.classes, { firstName: 'Walker' }));
  });

  it('previews by default and changes nothing', async () => {
    const res = await A.admin.post('/api/v1/fees/transport/bulk-update', { oldFeePaise: 80000, newFeePaise: 90000 });
    expect(res.body.data).toEqual({ dryRun: true, matchedStudents: 2, matchedStoppages: 2, updatedStudents: 0, updatedStoppages: 0 });
    expect(await A.tenant.models.Student.countDocuments({ 'transport.monthlyFeePaise': 90000 })).toBe(0);
  });

  it('updates only the students (and stoppage defaults) paying the old fee, on the chosen stoppages', async () => {
    const res = await A.admin.post('/api/v1/fees/transport/bulk-update', { oldFeePaise: 80000, newFeePaise: 90000, stoppageIds: [stopA.id], dryRun: false });
    expect(res.body.data).toMatchObject({ dryRun: false, updatedStudents: 1, updatedStoppages: 1 });
    expect(await A.tenant.models.Student.countDocuments({ 'transport.monthlyFeePaise': 90000 })).toBe(1);
    expect((await A.tenant.models.Stoppage.findById(stopB.id).lean()).defaultMonthlyFeePaise).toBe(80000);
    const all = await A.admin.post('/api/v1/fees/transport/bulk-update', { oldFeePaise: 80000, newFeePaise: 90000, dryRun: false, updateStoppageDefaults: false });
    expect(all.body.data).toMatchObject({ updatedStudents: 1, updatedStoppages: 0 });
    expect(await A.tenant.models.Student.countDocuments({ 'transport.monthlyFeePaise': 90000 })).toBe(2);
    expect(await A.tenant.models.Student.countDocuments({ 'transport.monthlyFeePaise': 50000 })).toBe(1);
    expect(await A.tenant.models.AuditLog.countDocuments({ action: 'TRANSPORT_FEES_BULK_UPDATED' })).toBe(2);
  });

  it('refuses a no-op change and negative or fractional amounts', async () => {
    expect((await A.admin.post('/api/v1/fees/transport/bulk-update', { oldFeePaise: 1000, newFeePaise: 1000 })).status).toBe(400);
    expect((await A.admin.post('/api/v1/fees/transport/bulk-update', { oldFeePaise: -1, newFeePaise: 1000 })).status).toBe(400);
    expect((await A.admin.post('/api/v1/fees/transport/bulk-update', { oldFeePaise: 1000.5, newFeePaise: 2000 })).status).toBe(400);
  });
});

describe('permissions & isolation', () => {
  it('is for school admins only and never crosses schools', async () => {
    expect((await A.teacher.get('/api/v1/fees/structures')).status).toBe(403);
    expect((await A.teacher.post('/api/v1/fees/transport/bulk-update', {})).status).toBe(403);
    expect((await B.admin.get('/api/v1/fees/structures')).body.data).toEqual([]);
    // School A's head ids mean nothing to School B.
    const res = await B.admin.put('/api/v1/fees/structures', { academicYearId: B.year.id, classId: B.classes['Class 1'].id, items: [item(heads.tuition, 1000)] });
    expect(res.status).toBe(400);
  });
});
