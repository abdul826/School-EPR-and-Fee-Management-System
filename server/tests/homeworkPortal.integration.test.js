import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { createTestContext } from './helpers/testContext.js';
import { setupSchool, signIn, studentInput, PASSWORD } from './helpers/school.js';
import { createSchoolUser } from './helpers/http.js';

let ctx;
let app;
let A;
let B;
let P1;
let P2;
let STU;
let T2;
const st = {};
const sub = {};
let exam;
const TODAY = '2026-07-15'; // Wednesday
const sec1A = () => A.classes['Class 1'].A;
const sec1B = () => A.classes['Class 1'].B;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${TODAY}T10:00:00+05:30`) });
  ctx = await createTestContext();
  app = createApp(ctx);
  A = await setupSchool(ctx, app, 'school-a');
  B = await setupSchool(ctx, app, 'school-b', { teacherPhone: '9800000998' });
  for (const name of ['English', 'Maths']) sub[name] = (await A.admin.post('/api/v1/subjects', { name })).body.data;
  const add = async (k, first, sectionId) => (st[k] = (await A.admin.post('/api/v1/students', studentInput(A.classes, { firstName: first, sectionId }))).body.data);
  await add('asha', 'Asha', sec1A());
  await add('bilal', 'Bilal', sec1A());
  await add('dev', 'Dev', sec1B());
  // Maths teacher of Class 1-B only.
  const staff = (await A.admin.post('/api/v1/staff', { fullName: 'Maths Teacher', staffType: 'TEACHING', phone: '9800000777' })).body.data;
  await A.admin.post(`/api/v1/staff/${staff.id}/access`, { password: PASSWORD });
  T2 = await signIn(app, A.host, '9800000777');
  await T2.post('/api/v1/auth/change-password', { currentPassword: PASSWORD, newPassword: `${PASSWORD}x` });
  await A.admin.put('/api/v1/timetable/slots', { sectionId: sec1B(), day: 1, period: 1, subjectId: sub.Maths.id, teacherId: staff.id });
  await A.admin.put('/api/v1/timetable/slots', { sectionId: sec1A(), day: 1, period: 2, subjectId: sub.English.id, teacherId: null });

  await createSchoolUser(ctx, A.tenant, { fullName: 'Parent One', role: 'PARENT', phone: '+919811100001', password: PASSWORD, linkedStudentIds: [st.asha.id, st.bilal.id] });
  await createSchoolUser(ctx, A.tenant, { fullName: 'Parent Two', role: 'PARENT', phone: '+919811100002', password: PASSWORD, linkedStudentIds: [st.dev.id] });
  await createSchoolUser(ctx, A.tenant, { fullName: 'Asha Student', role: 'STUDENT', phone: '+919811100003', password: PASSWORD, linkedStudentIds: [st.asha.id] });
  P1 = await signIn(app, A.host, '9811100001');
  P2 = await signIn(app, A.host, '9811100002');
  STU = await signIn(app, A.host, '9811100003');
});

afterAll(async () => {
  await ctx?.cleanup();
  vi.useRealTimers();
});

describe('homework', () => {
  it('is posted by the class teacher for any subject, by a subject teacher only for theirs, and by the office', async () => {
    const body = { sectionId: sec1A(), subjectId: sub.Maths.id, title: 'Chapter 3 exercises', description: 'Do questions 1 to 10', dueDate: '2026-07-17' };
    expect((await A.teacher.post('/api/v1/homework', body)).status).toBe(201);
    expect((await A.teacher.post('/api/v1/homework', { ...body, sectionId: sec1B() })).status).toBe(404);
    expect((await T2.post('/api/v1/homework', { ...body, sectionId: sec1B(), title: 'Fractions' })).status).toBe(201);
    expect((await T2.post('/api/v1/homework', { ...body, sectionId: sec1B(), subjectId: sub.English.id })).status).toBe(404);
    expect((await T2.post('/api/v1/homework', body)).status).toBe(404);
    expect((await A.admin.post('/api/v1/homework', { ...body, title: 'Office note', dueDate: '2026-07-20' })).status).toBe(201);
    expect((await A.teacher.post('/api/v1/homework', { ...body, title: 'X' })).status).toBe(400);
    expect((await A.teacher.post('/api/v1/homework', { ...body, dueDate: '2026-07-10' })).status).toBe(400);
    expect((await B.admin.post('/api/v1/homework', body)).status).toBe(404);
    expect((await A.teacher.get(`/api/v1/homework?sectionId=${sec1A()}`)).body.data.map((h) => h.title)).toEqual(expect.arrayContaining(['Chapter 3 exercises', 'Office note']));
    expect((await A.teacher.get(`/api/v1/homework?sectionId=${sec1B()}`)).status).toBe(404);
    expect((await T2.get(`/api/v1/homework?sectionId=${sec1B()}`)).body.data).toHaveLength(1);
  });

  it('can be removed by who posted it, the class teacher or the office, and then disappears', async () => {
    const mine = (await T2.get(`/api/v1/homework?sectionId=${sec1B()}`)).body.data[0];
    expect((await A.teacher.delete(`/api/v1/homework/${mine.id}`)).status).toBe(404);
    expect((await T2.delete(`/api/v1/homework/${mine.id}`)).status).toBe(200);
    expect((await T2.get(`/api/v1/homework?sectionId=${sec1B()}`)).body.data).toHaveLength(0);
    const theirs = (await A.teacher.get(`/api/v1/homework?sectionId=${sec1A()}`)).body.data.find((h) => h.title === 'Office note');
    expect((await A.teacher.delete(`/api/v1/homework/${theirs.id}`)).status).toBe(200); // class teacher of that section
  });
});

describe('weekly conduct', () => {
  it('is rated by the class teacher for the week (Monday to Saturday), four scores from 0 to 10 and a remark', async () => {
    const sheet = (await A.teacher.get('/api/v1/conduct?sectionId=' + sec1A())).body.data;
    expect(sheet).toMatchObject({ weekStart: '2026-07-13', weekEnd: '2026-07-18' });
    expect(sheet.students.map((s) => s.rating)).toEqual([null, null]);
    const [asha, bilal] = sheet.students;
    const put = (entries, week = TODAY, client = A.teacher, section = sec1A()) => client.put('/api/v1/conduct', { sectionId: section, week, entries });
    const good = { studies: 8, dress: 9, discipline: 7, hygiene: 10, remarks: 'Improving' };
    for (const bad of [{ ...good, studies: 11 }, { ...good, dress: -1 }, { ...good, hygiene: 7.5 }, { ...good, discipline: undefined }]) {
      expect((await put([{ enrollmentId: asha.enrollmentId, ...bad }])).status).toBe(400);
    }
    expect((await put([{ enrollmentId: asha.enrollmentId, ...good }], '2026-07-20')).status).toBe(400); // week not started
    expect((await put([{ enrollmentId: asha.enrollmentId, ...good }], TODAY, A.teacher, sec1B())).status).toBe(404);
    const saved = await put([{ enrollmentId: asha.enrollmentId, ...good }, { enrollmentId: bilal.enrollmentId, studies: 5, dress: 5, discipline: 5, hygiene: 5 }], '2026-07-16'); // Thursday → same week
    expect(saved.status).toBe(200);
    expect(saved.body.data.students[0].rating).toEqual({ ...good });
    // Rating again corrects the same week; it does not add a second record.
    await put([{ enrollmentId: asha.enrollmentId, ...good, studies: 9 }]);
    expect(await A.tenant.models.ConductRating.countDocuments({ weekStart: '2026-07-13' })).toBe(2);
    expect((await A.admin.get('/api/v1/conduct?sectionId=' + sec1B())).status).toBe(200);
    expect((await T2.get('/api/v1/conduct?sectionId=' + sec1B())).status).toBe(404); // subject teachers do not rate conduct
    expect((await B.admin.get('/api/v1/conduct?sectionId=' + sec1A())).status).toBe(404);
  });
});

describe('what a parent or student sees', () => {
  beforeAll(async () => {
    const asha = (await A.teacher.get(`/api/v1/attendance/students?sectionId=${sec1A()}&date=${TODAY}`)).body.data.students;
    await A.teacher.put('/api/v1/attendance/students', { sectionId: sec1A(), date: TODAY, allPresent: true, entries: [{ enrollmentId: asha[1].enrollmentId, status: 'ABSENT' }] });
    await A.teacher.put('/api/v1/attendance/students', { sectionId: sec1A(), date: '2026-07-14', allPresent: true });
    await A.teacher.post('/api/v1/homework', { sectionId: sec1A(), subjectId: sub.English.id, title: 'Reading diary', dueDate: '2026-07-18' });
    exam = (
      await A.admin.post('/api/v1/exams', {
        classId: A.classes['Class 1'].id,
        name: 'Unit Test 1',
        type: 'UNIT_TEST',
        subjects: [
          { subjectId: sub.English.id, maxMarks: 50, passMarks: 17, date: '2026-07-22', startTime: '09:00', endTime: '10:30' },
          { subjectId: sub.Maths.id, maxMarks: 50, passMarks: 17, date: '2026-07-10' },
        ],
      })
    ).body.data;
    const enr = async (k) => String((await A.tenant.models.StudentEnrollment.findOne({ studentId: st[k].id }).lean())._id);
    const marks = (subjectId, entries, section) => A.admin.put(`/api/v1/exams/${exam.id}/marks`, { sectionId: section, subjectId, entries });
    for (const section of [sec1A(), sec1B()]) {
      const roster = (await A.admin.get(`/api/v1/exams/${exam.id}/marks?sectionId=${section}&subjectId=${sub.English.id}`)).body.data.students;
      for (const subject of [sub.English.id, sub.Maths.id]) await marks(subject, roster.map((r) => ({ enrollmentId: r.enrollmentId, marks: r.studentId === st.asha.id ? 45 : 30 })), section);
    }
    expect(await enr('asha')).toBeTruthy();
  });

  it('lists only the linked children, for a parent and for a student themselves', async () => {
    expect((await P1.get('/api/v1/portal/academics/children')).body.data.map((c) => [c.name, c.className, c.sectionName]).sort()).toEqual([['Asha Kumar', 'Class 1', 'A'], ['Bilal Kumar', 'Class 1', 'A']]);
    expect((await P2.get('/api/v1/portal/academics/children')).body.data.map((c) => c.name)).toEqual(['Dev Kumar']);
    expect((await STU.get('/api/v1/portal/academics/children')).body.data.map((c) => c.name)).toEqual(['Asha Kumar']);
    expect((await A.admin.get('/api/v1/portal/academics/children')).status).toBe(403);
    expect((await A.teacher.get('/api/v1/portal/academics/children')).status).toBe(403);
  });

  it("never shows another family's child", async () => {
    for (const path of ['attendance', 'homework', 'conduct', 'results', 'exam-schedule', 'timetable']) {
      expect((await P2.get(`/api/v1/portal/academics/children/${st.asha.id}/${path}`)).status).toBe(404);
      expect((await STU.get(`/api/v1/portal/academics/children/${st.bilal.id}/${path}`)).status).toBe(404); // a sibling is not "themselves"
    }
    expect((await P2.getBinary(`/api/v1/portal/academics/children/${st.asha.id}/report-cards/pdf`)).status).toBe(404);
  });

  it('shows attendance for the month and the whole session', async () => {
    const bilal = (await P1.get(`/api/v1/portal/academics/children/${st.bilal.id}/attendance?month=2026-07`)).body.data;
    expect(bilal).toMatchObject({ month: '2026-07', present: 1, absent: 1, percent: 50, session: { present: 1, absent: 1, percent: 50 } });
    expect(bilal.days).toEqual([{ date: '2026-07-14', status: 'PRESENT' }, { date: TODAY, status: 'ABSENT' }]);
    expect((await P1.get(`/api/v1/portal/academics/children/${st.asha.id}/attendance?month=July`)).status).toBe(400);
  });

  it("shows the section's homework and the latest conduct", async () => {
    const hw = (await P1.get(`/api/v1/portal/academics/children/${st.asha.id}/homework`)).body.data;
    expect(hw.map((h) => h.title)).toContain('Reading diary');
    expect(hw.find((h) => h.title === 'Reading diary')).toMatchObject({ subjectName: 'English', dueDate: '2026-07-18', overdue: false });
    const conduct = (await P1.get(`/api/v1/portal/academics/children/${st.asha.id}/conduct`)).body.data;
    expect(conduct).toMatchObject([{ weekStart: '2026-07-13', studies: 9, dress: 9, discipline: 7, hygiene: 10, average: 8.8, remarks: 'Improving' }]);
    expect((await P2.get(`/api/v1/portal/academics/children/${st.dev.id}/conduct`)).body.data).toEqual([]);
  });

  it('shows results only after they are published, with Pass / Fail, percentage and ranks; and the report card', async () => {
    expect((await P1.get(`/api/v1/portal/academics/children/${st.asha.id}/results`)).body.data).toEqual([]);
    expect((await P1.getBinary(`/api/v1/portal/academics/children/${st.asha.id}/report-cards/pdf`)).body.subarray(0, 4).toString()).toBe('%PDF');
    expect((await A.admin.post(`/api/v1/exams/${exam.id}/publish`)).status).toBe(200);
    const asha = (await P1.get(`/api/v1/portal/academics/children/${st.asha.id}/results`)).body.data;
    expect(asha).toHaveLength(1);
    expect(asha[0]).toMatchObject({ name: 'Unit Test 1', total: 90, maxTotal: 100, percent: 90, result: 'PASS', classRank: 1, classSize: 3, sectionRank: 1 });
    expect(asha[0].subjects.map((x) => [x.subjectName, x.marks])).toEqual([['English', 45], ['Maths', 45]]);
    expect((await P1.get(`/api/v1/portal/academics/children/${st.bilal.id}/results`)).body.data[0]).toMatchObject({ percent: 60, classRank: 2 });
    expect((await STU.get(`/api/v1/portal/academics/children/${st.asha.id}/results`)).body.data).toHaveLength(1);
    const pdf = await P1.getBinary(`/api/v1/portal/academics/children/${st.asha.id}/report-cards/pdf`);
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toMatch(/pdf/);
  });

  it('shows the date sheet of exams still to come, and the section timetable', async () => {
    const schedule = (await P1.get(`/api/v1/portal/academics/children/${st.asha.id}/exam-schedule`)).body.data;
    expect(schedule).toHaveLength(1);
    expect(schedule[0].subjects).toEqual([{ subjectName: 'English', date: '2026-07-22', startTime: '09:00', endTime: '10:30', maxMarks: 50 }]); // Maths (10 July) is past
    const tt = (await P1.get(`/api/v1/portal/academics/children/${st.asha.id}/timetable`)).body.data;
    expect(tt).toMatchObject({ className: 'Class 1', sectionName: 'A' });
    expect(tt.slots).toHaveLength(1);
    expect((await new (P1.constructor)(app, A.host).get('/api/v1/portal/academics/children')).status).toBe(401);
  });

  it('leaves the parent fee screens as they were (parents only)', async () => {
    expect((await P1.get('/api/v1/portal/children')).status).toBe(200);
    expect((await STU.get('/api/v1/portal/children')).status).toBe(403);
  });
});

describe("the teacher's portal overview", () => {
  it('lists the sections a teacher is class teacher of or teaches, with only the subjects they may act on', async () => {
    const classTeacher = (await A.teacher.get('/api/v1/portal/teacher/overview')).body.data;
    expect(classTeacher.sections).toEqual([expect.objectContaining({ label: 'Class 1 \u2013 A', isClassTeacher: true })]);
    expect(classTeacher.sections[0].subjects.map((s) => s.name)).toEqual(['English', 'Maths']);
    const maths = (await T2.get('/api/v1/portal/teacher/overview')).body.data;
    expect(maths.name).toBe('Maths Teacher');
    expect(maths.sections).toEqual([expect.objectContaining({ label: 'Class 1 \u2013 B', isClassTeacher: false, subjects: [expect.objectContaining({ name: 'Maths' })] })]);
    expect(maths.sections[0].subjects).toHaveLength(1);
    expect((await A.admin.get('/api/v1/portal/teacher/overview')).status).toBe(403);
    expect((await P1.get('/api/v1/portal/teacher/overview')).status).toBe(403);
    expect((await new (P1.constructor)(app, A.host).get('/api/v1/portal/teacher/overview')).status).toBe(401);
  });
});
