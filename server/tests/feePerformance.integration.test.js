import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { createTestContext } from './helpers/testContext.js';
import { setupSchool } from './helpers/school.js';

let ctx;
let A;

const STUDENTS = 1000;

beforeAll(async () => {
  ctx = await createTestContext();
  A = await setupSchool(ctx, createApp(ctx), 'school-a');
  const { Student, StudentEnrollment } = A.tenant.models;
  const students = Array.from({ length: STUDENTS }, (_, i) => ({
    _id: new mongoose.Types.ObjectId(),
    admissionNo: `PERF-${i}`,
    admissionNoKey: `perf-${i}`,
    firstName: `Student${i}`,
    gender: i % 2 ? 'FEMALE' : 'MALE',
    guardian: { name: 'Guardian', phone: `+9198${String(10_000_000 + i)}` },
    admissionDate: '2025-04-01',
    admissionAcademicYearId: new mongoose.Types.ObjectId(),
    transport: { uses: i % 5 === 0, monthlyFeePaise: 90000 },
  }));
  await Student.insertMany(students);
  await StudentEnrollment.insertMany(students.map((s, i) => ({ studentId: s._id, academicYearId: A.year.id, classId: A.classes['Class 1'].id, sectionId: A.classes['Class 1'][i % 2 ? 'B' : 'A'], rollNo: Math.floor(i / 2) + 1 })));

  const heads = {};
  for (const [key, body] of Object.entries({ tuition: { name: 'Tuition' }, lab: { name: 'Lab', spreadAnnually: true }, bus: { name: 'Transport', isTransport: true } })) heads[key] = (await A.admin.post('/api/v1/fees/heads', body)).body.data;
  await A.admin.put('/api/v1/fees/structures', {
    academicYearId: A.year.id,
    classId: A.classes['Class 1'].id,
    items: [{ feeHeadId: heads.tuition.id, amountPaise: 150000 }, { feeHeadId: heads.lab.id, amountPaise: 250000 }, { feeHeadId: heads.bus.id, amountPaise: 80000 }],
  });
}, 120_000);

afterAll(async () => {
  await ctx?.cleanup();
});

describe('generation at school scale (the original app needed 15 minutes for this)', () => {
  it('previews and generates 12 months for 1,000 students (12,000 bills) in seconds, with unique bill numbers', async () => {
    const body = { periodFrom: '2026-04', periodTo: '2027-03' };
    const preview = await A.admin.post('/api/v1/fees/generate', body);
    expect(preview.body.data).toMatchObject({ dryRun: true, students: STUDENTS, invoices: 12_000 });

    const started = Date.now();
    const res = await A.admin.post('/api/v1/fees/generate', { ...body, dryRun: false });
    const seconds = (Date.now() - started) / 1000;
    expect(res.status).toBe(201);
    expect(res.body.data.invoices).toBe(12_000);
    expect(seconds).toBeLessThan(45);
    console.info(`Generated 12,000 bills in ${seconds.toFixed(1)}s`);

    const { FeeInvoice } = A.tenant.models;
    expect(await FeeInvoice.countDocuments({ isLive: true })).toBe(12_000);
    expect((await FeeInvoice.distinct('invoiceNo')).length).toBe(12_000);
    // 200 transport users pay ₹900 on top of ₹1,500 tuition; the lab fee over 12 months adds up to exactly ₹2,500 per student.
    const lab = await FeeInvoice.aggregate([{ $match: { studentId: (await FeeInvoice.findOne().lean()).studentId } }, { $unwind: '$lines' }, { $match: { 'lines.headName': 'Lab' } }, { $group: { _id: null, total: { $sum: '$lines.amountPaise' } } }]);
    expect(lab[0].total).toBe(250_000);
  }, 120_000);

  it('answers the same request again instantly with nothing to do', async () => {
    const started = Date.now();
    const res = await A.admin.post('/api/v1/fees/generate', { periodFrom: '2026-04', periodTo: '2027-03', dryRun: false });
    expect(res.status).toBe(409);
    expect(Date.now() - started).toBeLessThan(15_000);
  }, 60_000);
});
