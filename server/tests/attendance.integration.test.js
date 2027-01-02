import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { createTestContext } from './helpers/testContext.js';
import { setupSchool, studentInput } from './helpers/school.js';

let ctx;
let app;
let A;
let B;
const s = {};

// Attendance rules depend on "today": pin the clock to Wednesday 15 July 2026 (inside the 2026-27 session).
const TODAY = '2026-07-15';

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${TODAY}T10:00:00+05:30`) });
  ctx = await createTestContext();
  app = createApp(ctx);
  A = await setupSchool(ctx, app, 'school-a');
  B = await setupSchool(ctx, app, 'school-b', { teacherPhone: '9800000998' });
  for (const [k, first, cls, sec] of [['asha', 'Asha', 'Class 1', 'A'], ['bilal', 'Bilal', 'Class 1', 'A'], ['chitra', 'Chitra', 'Class 1', 'A'], ['dev', 'Dev', 'Class 2', 'A']]) {
    s[k] = (await A.admin.post('/api/v1/students', studentInput(A.classes, { firstName: first, classId: A.classes[cls].id, sectionId: A.classes[cls][sec] }))).body.data;
  }
});

afterAll(async () => {
  await ctx?.cleanup();
  vi.useRealTimers();
});

const sectionA1 = () => A.classes['Class 1'].A;
const roster = (client, query) => client.get(`/api/v1/attendance/students?${new URLSearchParams(query)}`);
const mark = (client, body) => client.put('/api/v1/attendance/students', body);

describe('holidays', () => {
  it('are added by the office (whole school or some classes) and seen by teachers', async () => {
    expect((await A.teacher.post('/api/v1/holidays', { title: 'Picnic', startDate: '2026-08-14' })).status).toBe(403);
    expect((await A.admin.post('/api/v1/holidays', { title: 'X', startDate: '2026-08-14' })).status).toBe(400);
    expect((await A.admin.post('/api/v1/holidays', { title: 'Backwards', startDate: '2026-08-14', endDate: '2026-08-10' })).status).toBe(400);
    expect((await A.admin.post('/api/v1/holidays', { title: 'Old year', startDate: '2025-08-14' })).status).toBe(400);
    const day = await A.admin.post('/api/v1/holidays', { title: 'Independence Day', startDate: '2026-08-15' });
    expect(day.status).toBe(201);
    expect(day.body.data).toMatchObject({ startDate: '2026-08-15', endDate: '2026-08-15', wholeSchool: true });
    const trip = await A.admin.post('/api/v1/holidays', { title: 'Class 2 trip', startDate: '2026-07-13', endDate: '2026-07-14', classIds: [A.classes['Class 2'].id] });
    expect(trip.body.data.wholeSchool).toBe(false);
    const list = (await A.teacher.get('/api/v1/holidays')).body.data;
    expect(list.map((h) => h.title)).toEqual(['Class 2 trip', 'Independence Day']);
    expect(await A.tenant.models.AuditLog.countDocuments({ action: 'HOLIDAY_ADDED' })).toBe(2);
  });
});

describe('student attendance', () => {
  it('lets the class teacher take the roll call for today, with Mark all present and absentees', async () => {
    const first = await roster(A.teacher, { sectionId: sectionA1() });
    expect(first.status).toBe(200);
    expect(first.body.data).toMatchObject({ date: TODAY, closed: null, editable: true, taken: false, counts: { total: 3, present: 0, absent: 0 } });
    expect(first.body.data.students.map((x) => x.name)).toEqual(['Asha Kumar', 'Bilal Kumar', 'Chitra Kumar']);

    const bilal = first.body.data.students.find((x) => x.studentId === s.bilal.id);
    const res = await mark(A.teacher, { sectionId: sectionA1(), date: TODAY, allPresent: true, entries: [{ enrollmentId: bilal.enrollmentId, status: 'ABSENT' }] });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ taken: true, counts: { total: 3, present: 2, absent: 1 } });

    // Correcting the same day changes the marks, it never adds a second record.
    const again = await mark(A.teacher, { sectionId: sectionA1(), date: TODAY, entries: [{ enrollmentId: bilal.enrollmentId, status: 'PRESENT' }] });
    expect(again.body.data.counts).toEqual({ total: 3, present: 3, absent: 0 });
    expect(await A.tenant.models.StudentAttendance.countDocuments({ date: TODAY })).toBe(3);
    expect(await A.tenant.models.AuditLog.countDocuments({ action: 'ATTENDANCE_MARKED' })).toBe(2);
  });

  it('keeps teachers to their own section; the office can do every section; other schools see nothing', async () => {
    const other = A.classes['Class 2'].A;
    expect((await roster(A.teacher, { sectionId: other })).status).toBe(404);
    expect((await mark(A.teacher, { sectionId: other, date: TODAY, allPresent: true })).status).toBe(404);
    expect((await roster(A.admin, { sectionId: other })).body.data.students).toHaveLength(1);
    expect((await roster(B.admin, { sectionId: sectionA1() })).status).toBe(404);
    const parent = await A.admin.get('/api/v1/attendance/students');
    expect(parent.status).toBe(400);
  });

  it('blocks Sundays, holidays of the whole school or of that class, and future dates', async () => {
    const sunday = await mark(A.admin, { sectionId: sectionA1(), date: '2026-07-12', allPresent: true });
    expect(sunday.status).toBe(409);
    expect(sunday.body.error.code).toBe('NO_ATTENDANCE_DAY');
    expect((await roster(A.admin, { sectionId: sectionA1(), date: '2026-07-12' })).body.data).toMatchObject({ closed: { kind: 'SUNDAY' }, editable: false });
    expect((await mark(A.admin, { sectionId: sectionA1(), date: '2026-08-15', allPresent: true })).status).toBe(400);

    // The Class 2 trip closes only Class 2.
    const trip = await mark(A.admin, { sectionId: A.classes['Class 2'].A, date: '2026-07-14', allPresent: true });
    expect(trip.status).toBe(409);
    expect(trip.body.error.message).toContain('Class 2 trip');
    expect((await mark(A.admin, { sectionId: sectionA1(), date: '2026-07-14', allPresent: true })).status).toBe(200);
    expect((await mark(A.admin, { sectionId: sectionA1(), date: '2026-07-16', allPresent: true })).status).toBe(400);
  });

  it('lets teachers correct only the last 7 days; the office can correct any day of the session', async () => {
    const old = await mark(A.teacher, { sectionId: sectionA1(), date: '2026-07-01', allPresent: true });
    expect(old.status).toBe(403);
    expect(old.body.error.code).toBe('EDIT_WINDOW_CLOSED');
    expect((await mark(A.teacher, { sectionId: sectionA1(), date: '2026-07-08', allPresent: true })).status).toBe(200);
    expect((await mark(A.admin, { sectionId: sectionA1(), date: '2026-07-01', allPresent: true })).status).toBe(200);
    expect((await roster(A.teacher, { sectionId: sectionA1(), date: '2026-07-01' })).body.data.editable).toBe(false);
  });

  it('refuses a student of another section and an empty roll call', async () => {
    const dev = (await roster(A.admin, { sectionId: A.classes['Class 2'].A })).body.data.students[0];
    expect((await mark(A.admin, { sectionId: sectionA1(), date: TODAY, entries: [{ enrollmentId: dev.enrollmentId, status: 'ABSENT' }] })).status).toBe(400);
    expect((await mark(A.admin, { sectionId: sectionA1(), date: TODAY, entries: [] })).status).toBe(400);
  });

  it('does not let a holiday hide attendance that was already taken', async () => {
    const res = await A.admin.post('/api/v1/holidays', { title: 'Rain', startDate: TODAY });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ATTENDANCE_EXISTS');
    // Another class that took no attendance that day can still get it.
    expect((await A.admin.post('/api/v1/holidays', { title: 'Class 3 only', startDate: TODAY, classIds: [A.classes['Class 3'].id] })).status).toBe(201);
  });

  it('builds the monthly register with P / A, Sundays, holidays and totals, also as a PDF', async () => {
    const reg = (await A.teacher.get(`/api/v1/attendance/register?sectionId=${sectionA1()}&month=2026-07`)).body.data;
    expect(reg).toMatchObject({ month: '2026-07', className: 'Class 1', sectionName: 'A' });
    expect(reg.days).toHaveLength(31);
    expect(reg.closedDays['2026-07-05']).toBe('S');
    const asha = reg.students.find((x) => x.studentId === s.asha.id);
    const cell = (d) => asha.cells[reg.days.indexOf(d)];
    expect([cell('2026-07-01'), cell('2026-07-05'), cell('2026-07-15'), cell('2026-07-20')]).toEqual(['P', 'S', 'P', '']);
    expect(asha).toMatchObject({ present: 4, absent: 0, percent: 100 });
    expect(reg.workingDays).toBe(27);
    const classTwo = (await A.admin.get(`/api/v1/attendance/register?sectionId=${A.classes['Class 2'].A}&month=2026-07`)).body.data;
    expect(classTwo.closedDays['2026-07-13']).toBe('H');

    const pdf = await A.teacher.getBinary(`/api/v1/attendance/register/pdf?sectionId=${sectionA1()}&month=2026-07`);
    expect(pdf.status).toBe(200);
    expect(pdf.body.subarray(0, 4).toString()).toBe('%PDF');
    expect((await A.teacher.get(`/api/v1/attendance/register?sectionId=${A.classes['Class 2'].A}&month=2026-07`)).status).toBe(404);
    expect((await A.admin.get(`/api/v1/attendance/register?sectionId=${sectionA1()}&month=2025-01`)).status).toBe(400);
  });
});

describe('staff attendance', () => {
  it('is taken by the office only, with Mark all present and leave', async () => {
    expect((await A.teacher.get('/api/v1/attendance/staff')).status).toBe(403);
    const list = (await A.admin.get('/api/v1/attendance/staff')).body.data;
    expect(list.staff).toHaveLength(1);
    const res = await A.admin.put('/api/v1/attendance/staff', { date: TODAY, allPresent: true, entries: [{ staffId: list.staff[0].staffId, status: 'LEAVE' }] });
    expect(res.status).toBe(200);
    expect(res.body.data.staff[0].status).toBe('LEAVE');
    expect((await A.admin.put('/api/v1/attendance/staff', { date: '2026-07-12', allPresent: true })).status).toBe(409);
    expect((await A.admin.put('/api/v1/attendance/staff', { date: TODAY, entries: [{ staffId: '000000000000000000000000', status: 'PRESENT' }] })).status).toBe(400);
  });
});

describe('a student who changes section', () => {
  it('keeps their attendance history: it follows the student, not the section they were in when it was taken', async () => {
    expect((await A.admin.patch(`/api/v1/students/${s.chitra.id}/enrollment`, { sectionId: A.classes['Class 1'].B })).status).toBe(200);
    const oldRoster = (await roster(A.admin, { sectionId: sectionA1() })).body.data;
    expect(oldRoster.students.map((x) => x.studentId)).not.toContain(s.chitra.id);
    const reg = (await A.admin.get(`/api/v1/attendance/register?sectionId=${A.classes['Class 1'].B}&month=2026-07`)).body.data;
    const chitra = reg.students.find((x) => x.studentId === s.chitra.id);
    expect(chitra.cells[reg.days.indexOf('2026-07-15')]).toBe('P');
    expect(chitra.present).toBeGreaterThan(0);
    // Today's roll call in the new section shows the mark that was taken in the old one, and a correction updates it in place.
    const today = (await roster(A.admin, { sectionId: A.classes['Class 1'].B })).body.data;
    expect(today.students.find((x) => x.studentId === s.chitra.id).status).toBe('PRESENT');
    const before = await A.tenant.models.StudentAttendance.countDocuments({ studentId: s.chitra.id });
    await mark(A.admin, { sectionId: A.classes['Class 1'].B, date: TODAY, entries: [{ enrollmentId: today.students.find((x) => x.studentId === s.chitra.id).enrollmentId, status: 'ABSENT' }] });
    expect(await A.tenant.models.StudentAttendance.countDocuments({ studentId: s.chitra.id })).toBe(before);
    expect(String((await A.tenant.models.StudentAttendance.findOne({ studentId: s.chitra.id, date: TODAY }).lean()).sectionId)).toBe(A.classes['Class 1'].B);
  });
});
