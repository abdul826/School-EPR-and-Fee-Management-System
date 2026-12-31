import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { registerTenantModel } from '../src/db/tenant/registry.js';
import { createTestContext } from './helpers/testContext.js';
import { setupSchool, studentInput } from './helpers/school.js';

// Stand-in for a later per-enrollment collection (attendance, marks, invoices) to prove undo is blocked by dependents.
registerTenantModel('TestAttendance', new mongoose.Schema({ enrollmentId: mongoose.Schema.Types.ObjectId, date: String }, { collection: 'test_attendance' }));

let ctx;
let app;
let A;
let B;
let year2027;
let year2028;
const s = {};

async function add(overrides) {
  return (await A.admin.post('/api/v1/students', studentInput(A.classes, overrides))).body.data;
}

const promote = (body) => A.admin.post('/api/v1/promotions', { toAcademicYearId: year2027.id, ...body });
const list = async (qs) => (await A.admin.get(`/api/v1/students?${qs}&limit=100&status=ALL`)).body.data;

beforeAll(async () => {
  ctx = await createTestContext();
  app = createApp(ctx);
  A = await setupSchool(ctx, app, 'school-a');
  B = await setupSchool(ctx, app, 'school-b', { teacherPhone: '9800000998' });
  year2027 = (await A.admin.post('/api/v1/academic-years', { startYear: 2027 })).body.data;
  year2028 = (await A.admin.post('/api/v1/academic-years', { startYear: 2028 })).body.data;
  s.a = await add({ firstName: 'Asha', rollNo: 1 });
  s.b = await add({ firstName: 'Bina', rollNo: 2 });
  s.c = await add({ firstName: 'Chetan', rollNo: 3 });
  s.final = await add({ firstName: 'Senior', classId: A.classes['Class 3'].id, sectionId: A.classes['Class 3'].A });
});

afterAll(async () => {
  await ctx?.cleanup();
});

describe('promotion', () => {
  let batch;

  it('previews the students, the next class and the matching section', async () => {
    const res = await A.admin.get(`/api/v1/promotions/preview?toAcademicYearId=${year2027.id}&classId=${A.classes['Class 1'].id}&sectionId=${A.classes['Class 1'].A}`);
    expect(res.body.data).toMatchObject({ outcome: 'PROMOTE', fromAcademicYear: '2026-27', toAcademicYear: '2027-28', nextClass: { name: 'Class 2' }, defaultTargetSectionId: A.classes['Class 2'].A });
    expect(res.body.data.students.map((x) => x.name)).toEqual(['Asha Kumar', 'Bina Kumar', 'Chetan Kumar']);
    expect((await A.admin.get(`/api/v1/promotions/preview?toAcademicYearId=${A.year.id}&classId=${A.classes['Class 1'].id}&sectionId=${A.classes['Class 1'].A}`)).status).toBe(400);
  });

  it('promotes a section, keeps retained students in the same class, and keeps history', async () => {
    const res = await promote({ classId: A.classes['Class 1'].id, sectionId: A.classes['Class 1'].A, retainedStudentIds: [s.c.id] });
    expect(res.status).toBe(201);
    batch = res.body.data;
    expect(batch).toMatchObject({ source: 'Class 1 – A', target: 'Class 2 – A', counts: { promoted: 2, retained: 1, passedOut: 0 } });

    const next = await list(`academicYearId=${year2027.id}`);
    expect(next.map((x) => `${x.firstName}:${x.enrollment.className}-${x.enrollment.sectionName}`).sort()).toEqual(['Asha:Class 2-A', 'Bina:Class 2-A', 'Chetan:Class 1-A']);
    expect(next.find((x) => x.firstName === 'Asha').isNewAdmission).toBe(false);

    const history = (await A.admin.get(`/api/v1/students/${s.a.id}`)).body.data.history;
    expect(history.map((h) => `${h.academicYear}:${h.className}:${h.status}`)).toEqual(['2027-28:Class 2:ENROLLED', '2026-27:Class 1:PROMOTED']);
    expect((await A.admin.get(`/api/v1/students/${s.c.id}`)).body.data.history.at(-1).status).toBe('RETAINED');
  });

  it('refuses to promote the same students twice and validates retained ids', async () => {
    expect((await promote({ classId: A.classes['Class 1'].id, sectionId: A.classes['Class 1'].A })).status).toBe(409);
    const other = await add({ firstName: 'Dev', sectionId: A.classes['Class 1'].B });
    const bad = await promote({ classId: A.classes['Class 1'].id, sectionId: A.classes['Class 1'].B, retainedStudentIds: [s.a.id] });
    expect(bad.status).toBe(400);
    s.dev = other;
  });

  it('passes out the final class and requires a next class otherwise', async () => {
    const res = await promote({ classId: A.classes['Class 3'].id, sectionId: A.classes['Class 3'].A });
    expect(res.body.data).toMatchObject({ target: 'Passed out', counts: { passedOut: 1 } });
    expect((await A.admin.get(`/api/v1/students/${s.final.id}`)).body.data.status).toBe('PASSED_OUT');

    await A.superAdmin.put('/api/v1/settings/academic', { sessionStartMonth: 4, finalClassId: null, admissionNoPrefix: null });
    await add({ firstName: 'Last', classId: A.classes['Class 3'].id, sectionId: A.classes['Class 3'].B });
    const none = await promote({ classId: A.classes['Class 3'].id, sectionId: A.classes['Class 3'].B });
    expect(none.body.error.code).toBe('NO_NEXT_CLASS');
    await A.superAdmin.put('/api/v1/settings/academic', { sessionStartMonth: 4, finalClassId: A.classes['Class 3'].id, admissionNoPrefix: null });
  });

  it('asks for a target section when the next class has no section with the same name', async () => {
    const extra = (await A.admin.post(`/api/v1/classes/${A.classes['Class 2'].id}/sections`, { name: 'C' })).body.data;
    await add({ firstName: 'Gita', classId: A.classes['Class 2'].id, sectionId: extra.id });
    const res = await promote({ classId: A.classes['Class 2'].id, sectionId: extra.id });
    expect(res.body.error.details[0].path).toBe('targetSectionId');
    const ok = await promote({ classId: A.classes['Class 2'].id, sectionId: extra.id, targetSectionId: A.classes['Class 3'].B });
    expect(ok.body.data.target).toBe('Class 3 – B');
  });
});

describe('Undo Services', () => {
  it('requires a reason and blocks undo while new-session records depend on it', async () => {
    const batches = (await A.admin.get('/api/v1/promotions')).body.data;
    const batch = batches.find((b) => b.source === 'Class 1 – A');
    expect((await A.admin.post(`/api/v1/promotions/${batch.id}/undo`, { reason: '' })).status).toBe(400);

    const newEnrollment = await A.tenant.models.StudentEnrollment.findOne({ studentId: s.a.id, academicYearId: year2027.id }).lean();
    await A.tenant.models.TestAttendance.create({ enrollmentId: newEnrollment._id, date: '2027-04-02' });
    const blocked = await A.admin.post(`/api/v1/promotions/${batch.id}/undo`, { reason: 'Wrong section promoted' });
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe('UNDO_BLOCKED');
    expect(blocked.body.error.details.join(' ')).toMatch(/test attendance/);
    await A.tenant.models.TestAttendance.deleteMany({});
  });

  it('blocks undo while a later promotion of the same students exists', async () => {
    const batches = (await A.admin.get('/api/v1/promotions')).body.data;
    const first = batches.find((b) => b.source === 'Class 1 – A');
    const later = await A.admin.post('/api/v1/promotions', { fromAcademicYearId: year2027.id, toAcademicYearId: year2028.id, classId: A.classes['Class 2'].id, sectionId: A.classes['Class 2'].A });
    expect(later.status).toBe(201);
    expect((await A.admin.post(`/api/v1/promotions/${first.id}/undo`, { reason: 'Mistake' })).status).toBe(409);
    expect((await A.admin.post(`/api/v1/promotions/${later.body.data.id}/undo`, { reason: 'Mistake' })).status).toBe(200);
  });

  it('undoes a promotion exactly, once', async () => {
    const first = (await A.admin.get('/api/v1/promotions')).body.data.find((b) => b.source === 'Class 1 – A' && !b.isUndone);
    const res = await A.admin.post(`/api/v1/promotions/${first.id}/undo`, { reason: 'Promoted by mistake' });
    expect(res.body.data).toMatchObject({ isUndone: true, undoReason: 'Promoted by mistake' });

    expect(await list(`academicYearId=${year2027.id}&classId=${A.classes['Class 1'].id}`)).toEqual([]);
    const current = await list(`sectionId=${A.classes['Class 1'].A}`);
    expect(current.map((x) => `${x.firstName}:${x.enrollment.status}:${x.enrollment.rollNo}`)).toEqual(['Asha:ENROLLED:1', 'Bina:ENROLLED:2', 'Chetan:ENROLLED:3']);
    expect((await A.admin.get(`/api/v1/students/${s.a.id}`)).body.data.history).toHaveLength(1);
    expect((await A.admin.post(`/api/v1/promotions/${first.id}/undo`, { reason: 'again' })).status).toBe(409);
  });

  it('restores passed-out students to active', async () => {
    const passOut = (await A.admin.get('/api/v1/promotions')).body.data.find((b) => b.target === 'Passed out');
    await A.admin.post(`/api/v1/promotions/${passOut.id}/undo`, { reason: 'Exams not over' });
    expect((await A.admin.get(`/api/v1/students/${s.final.id}`)).body.data).toMatchObject({ status: 'ACTIVE', enrollment: { className: 'Class 3', status: 'ENROLLED' } });
    const actions = await A.tenant.models.AuditLog.distinct('action');
    expect(actions).toEqual(expect.arrayContaining(['PROMOTION_RUN', 'PROMOTION_UNDONE']));
  });
});

describe('permissions & isolation', () => {
  it('is admin-only and per school', async () => {
    expect((await A.teacher.get('/api/v1/promotions')).status).toBe(403);
    expect((await B.admin.get('/api/v1/promotions')).body.data).toEqual([]);
    const batch = (await A.admin.get('/api/v1/promotions')).body.data[0];
    expect((await B.admin.post(`/api/v1/promotions/${batch.id}/undo`, { reason: 'cross school' })).status).toBe(404);
    expect((await B.admin.post('/api/v1/promotions', { toAcademicYearId: year2027.id, classId: A.classes['Class 1'].id, sectionId: A.classes['Class 1'].A })).status).toBe(400);
  });
});
