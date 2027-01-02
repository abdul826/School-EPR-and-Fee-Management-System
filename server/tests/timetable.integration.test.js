import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { createTestContext } from './helpers/testContext.js';
import { setupSchool, signIn, PASSWORD } from './helpers/school.js';

let ctx;
let app;
let A;
let B;
const sub = {};
const t = {};
const TODAY = '2026-07-15'; // a Wednesday
const MONDAY = '2026-07-20';

const mkTeacher = async (key, name, phone) => {
  const staff = (await A.admin.post('/api/v1/staff', { fullName: name, staffType: 'TEACHING', phone })).body.data;
  t[key] = { id: staff.id };
  await A.admin.post(`/api/v1/staff/${staff.id}/access`, { password: PASSWORD });
  t[key].client = await signIn(app, A.host, phone);
  await t[key].client.post('/api/v1/auth/change-password', { currentPassword: PASSWORD, newPassword: `${PASSWORD}x` });
};

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${TODAY}T10:00:00+05:30`) });
  ctx = await createTestContext();
  app = createApp(ctx);
  A = await setupSchool(ctx, app, 'school-a');
  B = await setupSchool(ctx, app, 'school-b', { teacherPhone: '9800000998' });
  for (const name of ['English', 'Maths', 'Science']) sub[name] = (await A.admin.post('/api/v1/subjects', { name })).body.data;
  await mkTeacher('ravi', 'Ravi Sir', '9800000701');
  await mkTeacher('sita', 'Sita Madam', '9800000702');
  await mkTeacher('mohan', 'Mohan Sir', '9800000703');
  t.clerk = (await A.admin.post('/api/v1/staff', { fullName: 'Office Clerk', staffType: 'NON_TEACHING', phone: '9800000704' })).body.data;
});

afterAll(async () => {
  await ctx?.cleanup();
  vi.useRealTimers();
});

const sec = (cls, s) => A.classes[cls][s];
const setSlot = (client, body) => client.put('/api/v1/timetable/slots', body);
const slot = (cls, s, day, period, subject, teacher) => ({ sectionId: sec(cls, s), day, period, subjectId: sub[subject].id, teacherId: teacher ? t[teacher].id : null });

describe('timetable', () => {
  it('is edited by the office only, period by period', async () => {
    expect((await setSlot(A.teacher, slot('Class 1', 'A', 1, 1, 'Maths', 'ravi'))).status).toBe(403);
    expect((await setSlot(A.admin, { ...slot('Class 1', 'A', 7, 1, 'Maths', 'ravi') })).status).toBe(400);
    expect((await setSlot(A.admin, { ...slot('Class 1', 'A', 1, 9, 'Maths', 'ravi') })).status).toBe(400);
    expect((await setSlot(A.admin, { ...slot('Class 1', 'A', 1, 1, 'Maths', 'ravi'), teacherId: t.clerk.id })).status).toBe(400);
    expect((await setSlot(A.admin, slot('Class 1', 'A', 1, 1, 'Maths', 'ravi'))).status).toBe(200);
    expect((await setSlot(A.admin, slot('Class 1', 'A', 1, 2, 'English', 'sita'))).status).toBe(200);
    expect((await setSlot(A.admin, slot('Class 1', 'B', 1, 1, 'English', 'sita'))).status).toBe(200);
    expect((await setSlot(A.admin, slot('Class 1', 'B', 1, 2, 'Science', 'mohan'))).status).toBe(200);
    // Changing a period replaces it, it does not add a second one.
    expect((await setSlot(A.admin, slot('Class 1', 'A', 1, 1, 'Science', 'ravi'))).body.data).toMatchObject({ subjectName: 'Science', teacherName: 'Ravi Sir' });
    const grid = (await A.admin.get(`/api/v1/timetable/section/${sec('Class 1', 'A')}`)).body.data;
    expect(grid).toMatchObject({ className: 'Class 1', sectionName: 'A', periods: 8 });
    expect(grid.slots).toHaveLength(2);
    expect(await A.tenant.models.AuditLog.countDocuments({ action: 'TIMETABLE_SLOT_SET' })).toBe(5);
  });

  it('never double-books a teacher in the same period of the same day', async () => {
    const clash = await setSlot(A.admin, slot('Class 2', 'A', 1, 1, 'Maths', 'ravi'));
    expect(clash.status).toBe(409);
    expect(clash.body.error.code).toBe('TEACHER_CLASH');
    expect(clash.body.error.message).toContain('Class 1 A');
    expect(await A.tenant.models.TimetableSlot.countDocuments({ sectionId: sec('Class 2', 'A') })).toBe(0);
    // Same teacher, another period or another day is fine; the same period of the same section can be re-saved.
    expect((await setSlot(A.admin, slot('Class 2', 'A', 1, 3, 'Maths', 'ravi'))).status).toBe(200);
    expect((await setSlot(A.admin, slot('Class 2', 'A', 2, 1, 'Maths', 'ravi'))).status).toBe(200);
    expect((await setSlot(A.admin, slot('Class 1', 'A', 1, 1, 'Science', 'ravi'))).status).toBe(200);
    // Moving a class to a free teacher, and leaving a period without a teacher, are fine.
    expect((await setSlot(A.admin, slot('Class 1', 'A', 3, 1, 'Maths', null))).body.data.teacherId).toBeNull();
    expect((await setSlot(A.admin, slot('Class 1', 'A', 3, 1, 'Maths', null))).status).toBe(200);
  });

  it('holds even when two saves arrive at the same moment', async () => {
    const results = await Promise.all([setSlot(A.admin, slot('Class 3', 'A', 4, 5, 'Maths', 'mohan')), setSlot(A.admin, slot('Class 3', 'B', 4, 5, 'English', 'mohan')), setSlot(A.admin, slot('Class 2', 'B', 4, 5, 'Science', 'mohan'))]);
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409).every((r) => r.body.error.code === 'TEACHER_CLASH')).toBe(true);
    expect(await A.tenant.models.TimetableSlot.countDocuments({ teacherId: t.mohan.id, day: 4, period: 5 })).toBe(1);
  });

  it('is read by teachers only for their own sections and their own timetable', async () => {
    expect((await A.teacher.get(`/api/v1/timetable/section/${sec('Class 1', 'A')}`)).status).toBe(200); // class teacher
    expect((await t.sita.client.get(`/api/v1/timetable/section/${sec('Class 1', 'A')}`)).status).toBe(200); // teaches there
    expect((await t.sita.client.get(`/api/v1/timetable/section/${sec('Class 3', 'A')}`)).status).toBe(404);
    const own = await t.ravi.client.get(`/api/v1/timetable/teacher/${t.ravi.id}`);
    expect(own.status).toBe(200);
    expect(own.body.data).toMatchObject({ teacherName: 'Ravi Sir' });
    expect(own.body.data.slots.length).toBe(3);
    expect((await t.ravi.client.get(`/api/v1/timetable/teacher/${t.sita.id}`)).status).toBe(404);
    expect((await A.admin.get(`/api/v1/timetable/teacher/${t.sita.id}`)).status).toBe(200);
    expect((await B.admin.get(`/api/v1/timetable/section/${sec('Class 1', 'A')}`)).status).toBe(404);
  });

  it('can clear a period', async () => {
    expect((await A.teacher.delete(`/api/v1/timetable/slots?sectionId=${sec('Class 1', 'A')}&day=3&period=1`)).status).toBe(403);
    expect((await A.admin.delete(`/api/v1/timetable/slots?sectionId=${sec('Class 1', 'A')}&day=3&period=1`)).status).toBe(200);
    expect((await A.admin.delete(`/api/v1/timetable/slots?sectionId=${sec('Class 1', 'A')}&day=3&period=1`)).status).toBe(404);
  });
});

describe('substitution', () => {
  it('shows the free teachers of every period for a day, without the absent or busy ones', async () => {
    // Monday: Ravi teaches 1-A p1 (Science); Sita teaches 1-A p2 and 1-B p1; Mohan teaches 1-B p2. Ravi is on leave.
    await A.admin.put('/api/v1/attendance/staff', { date: '2026-07-15', entries: [{ staffId: t.ravi.id, status: 'LEAVE' }] });
    const plan = await A.admin.get(`/api/v1/substitutions?date=${TODAY}`);
    expect(plan.status).toBe(200);
    // Wednesday (day 3): nobody is timetabled, so all but the absent teacher are free in every period.
    const p1 = plan.body.data.periods[0];
    // The class teacher of the fixture school has no periods either.
    expect(p1.freeTeachers.map((x) => x.name).sort()).toEqual(['Class Teacher', 'Mohan Sir', 'Sita Madam']);
    expect(p1.freeCount).toBe(3);
    expect(plan.body.data.absentTeacherIds).toEqual([t.ravi.id]);
    expect((await A.admin.get('/api/v1/substitutions?date=2026-07-19')).status).toBe(400);
    expect((await A.teacher.get(`/api/v1/substitutions?date=${TODAY}`)).status).toBe(403);
  });

  it('arranges cover from a free teacher, with the absent teacher, class and subject taken from the timetable', async () => {
    const mondayPlan = (await A.admin.get(`/api/v1/substitutions?date=${MONDAY}&teacherId=${t.ravi.id}`)).body.data;
    const need = mondayPlan.periods[0].needs[0];
    expect(need).toMatchObject({ className: 'Class 1', sectionName: 'A', subjectName: 'Science', absentTeacherName: 'Ravi Sir', substitution: null });
    expect(mondayPlan.periods[0].freeTeachers.map((x) => x.name)).toEqual(['Class Teacher', 'Mohan Sir']); // Sita teaches 1-B in period 1; Ravi is the absent one

    const body = { date: MONDAY, period: 1, sectionId: sec('Class 1', 'A'), substituteTeacherId: t.mohan.id };
    expect((await A.teacher.post('/api/v1/substitutions', body)).status).toBe(403);
    const cover = await A.admin.post('/api/v1/substitutions', body);
    expect(cover.status).toBe(201);
    const saved = await A.tenant.models.Substitution.findById(cover.body.data.id).lean();
    expect(String(saved.absentTeacherId)).toBe(t.ravi.id);
    expect(String(saved.subjectId)).toBe(sub.Science.id);
    expect((await A.admin.get(`/api/v1/substitutions?date=${MONDAY}&teacherId=${t.ravi.id}`)).body.data.periods[0].needs[0].substitution).toMatchObject({ substituteName: 'Mohan Sir' });
    // The cover duty shows on the covering teacher's own timetable.
    expect((await t.mohan.client.get(`/api/v1/timetable/teacher/${t.mohan.id}`)).body.data.covers).toMatchObject([{ date: MONDAY, period: 1, className: 'Class 1', absentTeacherName: 'Ravi Sir' }]);
  });

  it('refuses a teacher who is busy, absent, already covering, or the absent teacher; and a period nobody teaches', async () => {
    const base = { date: MONDAY, sectionId: sec('Class 1', 'A') };
    const busy = await A.admin.post('/api/v1/substitutions', { ...base, period: 2, substituteTeacherId: t.mohan.id });
    expect(busy.status).toBe(409); // Mohan teaches 1-B in period 2 on Monday
    expect(busy.body.error.code).toBe('TEACHER_NOT_FREE');
    expect((await A.admin.post('/api/v1/substitutions', { ...base, period: 1, substituteTeacherId: t.ravi.id })).status).toBe(400);
    expect((await A.admin.post('/api/v1/substitutions', { ...base, period: 1, substituteTeacherId: t.sita.id })).status).toBe(409); // already has cover
    expect((await A.admin.post('/api/v1/substitutions', { ...base, period: 5, substituteTeacherId: t.sita.id })).status).toBe(400); // no teacher timetabled
    expect((await A.admin.post('/api/v1/substitutions', { ...base, period: 2, substituteTeacherId: t.clerk.id })).status).toBe(400);
    expect((await A.admin.post('/api/v1/substitutions', { ...base, date: '2026-07-13', period: 1, substituteTeacherId: t.mohan.id })).status).toBe(400); // in the past
    await A.admin.put('/api/v1/attendance/staff', { date: TODAY, entries: [{ staffId: t.sita.id, status: 'ABSENT' }] });
    expect((await A.admin.get(`/api/v1/substitutions?date=${TODAY}`)).body.data.periods[0].freeTeachers.map((x) => x.name)).toEqual(['Class Teacher', 'Mohan Sir']);
  });

  it('counts a teacher with cover as busy for that period, and lets the office remove cover', async () => {
    const plan = (await A.admin.get(`/api/v1/substitutions?date=${MONDAY}`)).body.data;
    expect(plan.periods[0].freeTeachers.map((x) => x.name)).not.toContain('Mohan Sir');
    const cover = await A.tenant.models.Substitution.findOne({ date: MONDAY }).lean();
    expect((await A.admin.delete(`/api/v1/substitutions/${cover._id}`)).status).toBe(200);
    expect((await A.admin.delete(`/api/v1/substitutions/${cover._id}`)).status).toBe(404);
    expect(await A.tenant.models.AuditLog.countDocuments({ action: { $in: ['COVER_ASSIGNED', 'COVER_REMOVED'] } })).toBe(2);
  });

  it('is removed together with the period it covers', async () => {
    const body = { date: MONDAY, period: 1, sectionId: sec('Class 1', 'A'), substituteTeacherId: t.mohan.id };
    expect((await A.admin.post('/api/v1/substitutions', body)).status).toBe(201);
    expect((await A.admin.delete(`/api/v1/timetable/slots?sectionId=${sec('Class 1', 'A')}&day=1&period=1`)).status).toBe(200);
    expect(await A.tenant.models.Substitution.countDocuments({ date: MONDAY })).toBe(0);
  });
});

describe('cover and timetable changes', () => {
  it('drops cover that no longer fits when the period gets another subject or teacher, and keeps it when nothing changes', async () => {
    expect((await setSlot(A.admin, slot('Class 1', 'A', 1, 1, 'Science', 'ravi'))).status).toBe(200);
    const body = { date: MONDAY, period: 1, sectionId: sec('Class 1', 'A'), substituteTeacherId: t.mohan.id };
    expect((await A.admin.post('/api/v1/substitutions', body)).status).toBe(201);
    expect((await setSlot(A.admin, slot('Class 1', 'A', 1, 1, 'Science', 'ravi'))).status).toBe(200);
    expect(await A.tenant.models.Substitution.countDocuments({ date: MONDAY })).toBe(1);
    expect((await setSlot(A.admin, slot('Class 1', 'A', 1, 1, 'English', 'ravi'))).status).toBe(200);
    expect(await A.tenant.models.Substitution.countDocuments({ date: MONDAY })).toBe(0);
    expect((await A.admin.post('/api/v1/substitutions', body)).status).toBe(201);
    expect((await setSlot(A.admin, slot('Class 1', 'A', 1, 1, 'English', 'sita'))).status).toBe(409); // Sita teaches 1-B that period
    expect((await setSlot(A.admin, slot('Class 1', 'A', 1, 1, 'English', null))).status).toBe(200);
    expect(await A.tenant.models.Substitution.countDocuments({ date: MONDAY })).toBe(0);
  });
});
