import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createTestContext } from './helpers/testContext.js';
import { BrowserClient } from './helpers/http.js';
import { setupSchool, studentInput } from './helpers/school.js';

let ctx;
let app;
let A;
let B;

beforeAll(async () => {
  ctx = await createTestContext();
  app = createApp(ctx);
  A = await setupSchool(ctx, app, 'school-a');
  B = await setupSchool(ctx, app, 'school-b', { teacherPhone: '9800000998' });
});

afterAll(async () => {
  await ctx?.cleanup();
});

describe('creating students', () => {
  it('creates a student with an enrollment in the current session and a generated admission number (ADM prefix without a short code)', async () => {
    const res = await A.admin.post('/api/v1/students', studentInput(A.classes, { dob: '2019-05-14', category: 'OBC', guardian: { name: 'Rakesh Kumar', fatherName: 'Rakesh Kumar', phone: '98765 12345', email: 'Rakesh@Example.test' } }));
    expect(res.status).toBe(201);
    const s = res.body.data;
    expect(s).toMatchObject({
      admissionNo: 'ADM-2026-0001',
      fullName: 'Aarav Kumar',
      status: 'ACTIVE',
      isNewAdmission: true,
      guardian: { phone: '+919876512345', email: 'rakesh@example.test' },
      enrollment: { className: 'Class 1', sectionName: 'A', rollNo: null, status: 'ENROLLED' },
    });
    expect(s.admissionDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const second = await A.admin.post('/api/v1/students', studentInput(A.classes, { firstName: 'Diya' }));
    expect(second.body.data.admissionNo).toBe('ADM-2026-0002');
  });

  it('uses the configured prefix, accepts manual admission numbers and keeps them unique', async () => {
    await A.superAdmin.put('/api/v1/settings/academic', { sessionStartMonth: 4, finalClassId: A.classes['Class 3'].id, admissionNoPrefix: 'aps' });
    expect((await A.admin.post('/api/v1/students', studentInput(A.classes))).body.data.admissionNo).toBe('APS-2026-0003');
    expect((await A.admin.post('/api/v1/students', studentInput(A.classes, { admissionNo: 'OLD-17' }))).body.data.admissionNo).toBe('OLD-17');
    expect((await A.admin.post('/api/v1/students', studentInput(A.classes, { admissionNo: 'old-17' }))).status).toBe(409);
    // A generated number that collides with a manual one is skipped.
    await A.admin.post('/api/v1/students', studentInput(A.classes, { admissionNo: 'APS-2026-0004' }));
    expect((await A.admin.post('/api/v1/students', studentInput(A.classes))).body.data.admissionNo).toBe('APS-2026-0005');
  });

  it('validates input, class/section pairing and transport references', async () => {
    const bad = await A.admin.post('/api/v1/students', { firstName: '', gender: 'X', guardian: { name: '', phone: '123' }, classId: A.classes['Class 1'].id, sectionId: A.classes['Class 1'].A, dob: '2020-13-01' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.details.map((d) => d.path)).toEqual(expect.arrayContaining(['firstName', 'gender', 'guardian.name', 'guardian.phone', 'dob']));
    const wrongSection = await A.admin.post('/api/v1/students', studentInput(A.classes, { sectionId: A.classes['Class 2'].A }));
    expect(wrongSection.body.error.details[0].path).toBe('sectionId');
    const foreignSection = await A.admin.post('/api/v1/students', studentInput(A.classes, { classId: B.classes['Class 1'].id, sectionId: B.classes['Class 1'].A }));
    expect(foreignSection.status).toBe(400);
    const badBus = await A.admin.post('/api/v1/students', studentInput(A.classes, { transport: { uses: true, busId: '65f0c0ffee0000000000000a' } }));
    expect(badBus.body.error.details[0].path).toBe('transport.busId');
  });

  it('takes the transport fee from the stoppage unless given', async () => {
    const bus = (await A.admin.post('/api/v1/transport/buses', { busNumber: 'Bus 1' })).body.data;
    const stop = (await A.admin.post('/api/v1/transport/stoppages', { name: 'Main Road', busId: bus.id, defaultMonthlyFeePaise: 90000 })).body.data;
    const mode = (await A.admin.post('/api/v1/transport/modes', { name: 'Bus' })).body.data;
    const res = await A.admin.post('/api/v1/students', studentInput(A.classes, { firstName: 'Bus', lastName: 'Rider', transport: { uses: true, busId: bus.id, stoppageId: stop.id, modeId: mode.id } }));
    expect(res.body.data.transport).toMatchObject({ uses: true, monthlyFeePaise: 90000, busId: bus.id });
    const custom = await A.admin.post('/api/v1/students', studentInput(A.classes, { firstName: 'Custom', transport: { uses: true, stoppageId: stop.id, monthlyFeePaise: 50000 } }));
    expect(custom.body.data.transport.monthlyFeePaise).toBe(50000);
  });

  it('refuses when no current session exists', async () => {
    await A.tenant.models.AcademicYear.updateMany({}, { $set: { isCurrent: false } });
    const res = await A.admin.post('/api/v1/students', studentInput(A.classes));
    expect(res.body.error.code).toBe('NO_CURRENT_SESSION');
    await A.tenant.models.AcademicYear.updateOne({ _id: A.year.id }, { $set: { isCurrent: true } });
  });
});

describe('listing & filters', () => {
  beforeAll(async () => {
    await A.admin.post('/api/v1/students', studentInput(A.classes, { firstName: 'Zara', lastName: 'Ali', gender: 'FEMALE', category: 'EWS', subCategory: 'Minority', classId: A.classes['Class 2'].id, sectionId: A.classes['Class 2'].B }));
    await A.admin.post('/api/v1/students', studentInput(A.classes, { firstName: 'Meera', gender: 'FEMALE', guardian: { name: 'Sunil Rao', phone: '9123400000' } }));
  });

  it('lists the current session ordered by class, with gender summary', async () => {
    const res = await A.admin.get('/api/v1/students?limit=100');
    expect(res.body.meta.academicYear.name).toBe('2026-27');
    const names = res.body.data.map((s) => `${s.enrollment.className}-${s.enrollment.sectionName}`);
    expect(names.at(-1)).toBe('Class 2-B');
    expect(res.body.meta.summary).toMatchObject({ girls: 2, total: res.body.meta.total });
    expect(res.body.meta.summary.boys + res.body.meta.summary.girls).toBe(res.body.meta.total);
  });

  it('filters by class, section, gender, category, sub-category, transport and search', async () => {
    const q = async (qs) => (await A.admin.get(`/api/v1/students?${qs}`)).body.data.map((s) => s.firstName);
    expect(await q(`classId=${A.classes['Class 2'].id}`)).toEqual(['Zara']);
    expect(await q('gender=FEMALE')).toEqual(expect.arrayContaining(['Zara', 'Meera']));
    expect(await q('category=EWS')).toEqual(['Zara']);
    expect(await q('subCategory=minority')).toEqual(['Zara']);
    expect(await q('usesTransport=true')).toEqual(expect.arrayContaining(['Bus', 'Custom']));
    expect(await q('q=Sunil')).toEqual(['Meera']);
    expect(await q('q=91234')).toEqual(['Meera']);
    expect(await q('q=Zara%20Ali')).toEqual(['Zara']);
    expect(await q('q=ADM-2026-0002')).toEqual(['Diya']);
    expect(await q('q=.*')).toEqual([]);
    expect(await q('admission=OLD')).toEqual([]);
    expect((await A.admin.get('/api/v1/students?gender=X')).status).toBe(400);
  });

  it('paginates', async () => {
    const page1 = await A.admin.get('/api/v1/students?limit=2&page=1');
    const page2 = await A.admin.get('/api/v1/students?limit=2&page=2');
    expect(page1.body.data).toHaveLength(2);
    expect(page1.body.data[0].id).not.toBe(page2.body.data[0].id);
  });
});

describe('teacher scope', () => {
  it('shows a teacher only the students of their own section', async () => {
    const list = await A.teacher.get('/api/v1/students?limit=100');
    expect(list.status).toBe(200);
    expect(list.body.data.every((s) => s.enrollment.className === 'Class 1' && s.enrollment.sectionName === 'A')).toBe(true);
    expect((await A.teacher.get(`/api/v1/students?sectionId=${A.classes['Class 2'].B}`)).body.data).toEqual([]);
    const zara = (await A.admin.get('/api/v1/students?q=Zara')).body.data[0];
    expect((await A.teacher.get(`/api/v1/students/${zara.id}`)).status).toBe(404);
    expect((await A.teacher.post('/api/v1/students', studentInput(A.classes))).status).toBe(403);
    expect((await A.teacher.patch(`/api/v1/students/${zara.id}`, { firstName: 'X' })).status).toBe(403);
  });

  it('keeps teachers in the current session even if another session is asked for', async () => {
    const other = (await A.superAdmin.post('/api/v1/academic-years', { startYear: 2025 })).body.data;
    const res = await A.teacher.get(`/api/v1/students?academicYearId=${other.id}&status=ALL`);
    expect(res.body.meta.academicYear.name).toBe('2026-27');
    expect(res.body.data.every((s) => s.enrollment.sectionName === 'A')).toBe(true);
  });
});

describe('editing', () => {
  let student;

  beforeAll(async () => {
    student = (await A.admin.get('/api/v1/students?q=Meera')).body.data[0];
  });

  it('edits identity fields, clears optional ones and audits admission number changes', async () => {
    const res = await A.admin.patch(`/api/v1/students/${student.id}`, { lastName: 'Rao', subCategory: '', admissionNo: 'MEERA-1', guardian: { motherName: 'Lata Rao' }, previousDuesPaise: 125000 });
    expect(res.body.data).toMatchObject({ lastName: 'Rao', subCategory: null, admissionNo: 'MEERA-1', previousDuesPaise: 125000, guardian: { name: 'Sunil Rao', motherName: 'Lata Rao' } });
    const log = await A.tenant.models.AuditLog.findOne({ action: 'STUDENT_UPDATED', entityId: student.id }).lean();
    expect(log.metadata.admissionNo).toEqual({ from: student.admissionNo, to: 'MEERA-1' });
    expect((await A.admin.patch(`/api/v1/students/${student.id}`, { admissionNo: 'old-17' })).status).toBe(409);
    expect((await A.admin.patch(`/api/v1/students/${student.id}`, { guardian: { phone: '' } })).status).toBe(400);
    expect((await A.admin.patch(`/api/v1/students/${student.id}`, {})).status).toBe(400);
  });

  it('moves a student between sections and keeps roll numbers unique per section', async () => {
    const moved = await A.admin.patch(`/api/v1/students/${student.id}/enrollment`, { sectionId: A.classes['Class 1'].B, rollNo: 7 });
    expect(moved.body.data.enrollment).toMatchObject({ sectionName: 'B', rollNo: 7 });
    const other = (await A.admin.get('/api/v1/students?q=Diya')).body.data[0];
    await A.admin.patch(`/api/v1/students/${other.id}/enrollment`, { sectionId: A.classes['Class 1'].B });
    expect((await A.admin.patch(`/api/v1/students/${other.id}/enrollment`, { rollNo: 7 })).status).toBe(409);
    expect((await A.admin.patch(`/api/v1/students/${other.id}/enrollment`, { classId: A.classes['Class 3'].id })).status).toBe(400);
  });

  it('assigns roll numbers alphabetically for a section', async () => {
    const res = await A.admin.post('/api/v1/students/roll-numbers', { sectionId: A.classes['Class 1'].A, orderBy: 'NAME' });
    expect(res.body.data.assigned).toBeGreaterThan(3);
    const list = (await A.admin.get(`/api/v1/students?sectionId=${A.classes['Class 1'].A}&limit=100`)).body.data;
    expect(list.map((s) => s.enrollment.rollNo)).toEqual(list.map((_, i) => i + 1));
    const names = list.map((s) => `${s.firstName} ${s.lastName ?? ''}`.trim().toLowerCase());
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'en')));
  });

  it('keeps the roll number of a student who left and skips it when renumbering', async () => {
    const list = (await A.admin.get(`/api/v1/students?sectionId=${A.classes['Class 1'].A}&limit=100`)).body.data;
    const leaver = list[1];
    await A.admin.post(`/api/v1/students/${leaver.id}/leave`, { reason: 'Moved away' });
    const res = await A.admin.post('/api/v1/students/roll-numbers', { sectionId: A.classes['Class 1'].A, orderBy: 'NAME' });
    expect(res.status).toBe(200);
    expect((await A.admin.get(`/api/v1/students/${leaver.id}`)).body.data.enrollment.rollNo).toBe(2);
    const after = (await A.admin.get(`/api/v1/students?sectionId=${A.classes['Class 1'].A}&limit=100`)).body.data.map((s) => s.enrollment.rollNo);
    expect(after).toEqual([1, ...after.slice(1).map((_, i) => i + 3)]);
    await A.admin.post(`/api/v1/students/${leaver.id}/undo-leave`, { reason: 'Came back' });
  });

  it('returns the academic history', async () => {
    const res = await A.admin.get(`/api/v1/students/${student.id}`);
    expect(res.body.data.history).toEqual([expect.objectContaining({ academicYear: '2026-27', className: 'Class 1', sectionName: 'B', status: 'ENROLLED' })]);
  });
});

describe('admission application → student', () => {
  it('converts an approved application once', async () => {
    const settings = await A.superAdmin.get('/api/v1/settings/branding');
    await A.superAdmin.put('/api/v1/settings/branding', { branding: { ...settings.body.data.branding, admissionsOpen: true }, publicSite: settings.body.data.publicSite });
    await new BrowserClient(app, A.host).post('/api/v1/public/admissions', { studentName: 'Kabir Singh Sodhi', classApplied: 'Class 1', parentName: 'Harpreet Singh', phone: '9811122334', gender: 'MALE', dateOfBirth: '2019-01-02' });
    const appId = String((await A.tenant.models.AdmissionApplication.findOne({ studentName: 'Kabir Singh Sodhi' }).lean())._id);

    const early = await A.admin.post(`/api/v1/admissions/${appId}/convert`, { classId: A.classes['Class 1'].id, sectionId: A.classes['Class 1'].B });
    expect(early.status).toBe(409);
    await A.admin.patch(`/api/v1/admissions/${appId}`, { status: 'APPROVED' });

    const res = await A.admin.post(`/api/v1/admissions/${appId}/convert`, { classId: A.classes['Class 1'].id, sectionId: A.classes['Class 1'].B });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ firstName: 'Kabir', lastName: 'Singh Sodhi', dob: '2019-01-02', guardian: { name: 'Harpreet Singh', phone: '+919811122334' } });
    expect((await A.admin.get(`/api/v1/admissions/${appId}`)).body.data.studentId).toBe(res.body.data.id);
    expect((await A.admin.post(`/api/v1/admissions/${appId}/convert`, { classId: A.classes['Class 1'].id, sectionId: A.classes['Class 1'].B })).status).toBe(409);
  });
});

describe('isolation', () => {
  it("never shows or changes another school's students", async () => {
    const aStudent = (await A.admin.get('/api/v1/students')).body.data[0];
    expect((await B.admin.get('/api/v1/students')).body.data).toEqual([]);
    expect((await B.admin.get(`/api/v1/students/${aStudent.id}`)).status).toBe(404);
    expect((await B.admin.patch(`/api/v1/students/${aStudent.id}`, { firstName: 'Hacked' })).status).toBe(404);
    expect((await B.admin.patch(`/api/v1/students/${aStudent.id}/enrollment`, { rollNo: 1 })).status).toBe(404);
    expect((await new BrowserClient(app, A.host).get('/api/v1/students')).status).toBe(401);
  });
});
