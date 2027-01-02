import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { createTestContext } from './helpers/testContext.js';
import { setupSchool, signIn, studentInput, PASSWORD } from './helpers/school.js';

let ctx;
let app;
let A;
let B;
let T2;
const sub = {};
const st = {};
let exam;

const enroll = async (k, first, section) => {
  st[k] = (await A.admin.post('/api/v1/students', studentInput(A.classes, { firstName: first, sectionId: A.classes['Class 1'][section] }))).body.data;
};

beforeAll(async () => {
  ctx = await createTestContext();
  app = createApp(ctx);
  A = await setupSchool(ctx, app, 'school-a');
  B = await setupSchool(ctx, app, 'school-b', { teacherPhone: '9800000998' });
  for (const name of ['English', 'Maths', 'Science']) sub[name] = (await A.admin.post('/api/v1/subjects', { name })).body.data;
  await enroll('asha', 'Asha', 'A');
  await enroll('bilal', 'Bilal', 'A');
  await enroll('chitra', 'Chitra', 'A');
  await enroll('dev', 'Dev', 'B');
  // A second teacher who teaches only Maths in Class 1-B (through the timetable).
  const staff = (await A.admin.post('/api/v1/staff', { fullName: 'Maths Teacher', staffType: 'TEACHING', phone: '9800000777' })).body.data;
  await A.admin.post(`/api/v1/staff/${staff.id}/access`, { password: PASSWORD });
  T2 = await signIn(app, A.host, '9800000777');
  await T2.post('/api/v1/auth/change-password', { currentPassword: PASSWORD, newPassword: `${PASSWORD}x` });
  await A.tenant.models.TimetableSlot.create({ academicYearId: A.year.id, classId: A.classes['Class 1'].id, sectionId: A.classes['Class 1'].B, day: 1, period: 1, subjectId: sub.Maths.id, teacherId: staff.id });
});

afterAll(async () => {
  await ctx?.cleanup();
});

const subjects = () => [
  { subjectId: sub.English.id, maxMarks: 100, passMarks: 33, date: '2026-09-21', startTime: '09:00', endTime: '12:00' },
  { subjectId: sub.Maths.id, maxMarks: 100, passMarks: 33, date: '2026-09-22', startTime: '09:00', endTime: '12:00' },
];
const grid = (client, subjectId, section = 'A') => client.get(`/api/v1/exams/${exam.id}/marks?sectionId=${A.classes['Class 1'][section]}&subjectId=${subjectId}`);
const save = (client, subjectId, entries, section = 'A') => client.put(`/api/v1/exams/${exam.id}/marks`, { sectionId: A.classes['Class 1'][section], subjectId, entries });
const enrollmentOf = async (k) => String((await A.tenant.models.StudentEnrollment.findOne({ studentId: st[k].id }).lean())._id);

describe('grading policy (Q-06)', () => {
  it('defaults to 33% overall and every subject passed; only the School Super Admin changes it', async () => {
    expect((await A.admin.get('/api/v1/settings/grading')).body.data).toEqual({ overallPassPercent: 33, subjectPassRequired: true, gradeBands: [] });
    expect((await A.admin.put('/api/v1/settings/grading', { overallPassPercent: 40, subjectPassRequired: true })).status).toBe(403);
    expect((await A.teacher.get('/api/v1/settings/grading')).status).toBe(403);
    expect((await A.superAdmin.put('/api/v1/settings/grading', { overallPassPercent: 140, subjectPassRequired: true })).status).toBe(400);
    expect((await A.superAdmin.put('/api/v1/settings/grading', { overallPassPercent: 40, subjectPassRequired: true, gradeBands: [{ minPercent: 60, grade: 'A' }, { minPercent: 60, grade: 'B' }] })).status).toBe(400);
    const saved = await A.superAdmin.put('/api/v1/settings/grading', { overallPassPercent: 40, subjectPassRequired: true, gradeBands: [{ minPercent: 40, grade: 'C' }, { minPercent: 75, grade: 'A' }] });
    expect(saved.body.data.gradeBands).toEqual([{ minPercent: 75, grade: 'A' }, { minPercent: 40, grade: 'C' }]);
  });
});

describe('exams', () => {
  it('are set up by the office with subjects, marks and the date sheet', async () => {
    const base = { classId: A.classes['Class 1'].id, name: 'Half Yearly', type: 'HALF_YEARLY', subjects: subjects() };
    expect((await A.teacher.post('/api/v1/exams', base)).status).toBe(403);
    expect((await A.admin.post('/api/v1/exams', { ...base, subjects: [] })).status).toBe(400);
    expect((await A.admin.post('/api/v1/exams', { ...base, subjects: [{ ...subjects()[0], passMarks: 120 }] })).status).toBe(400);
    expect((await A.admin.post('/api/v1/exams', { ...base, subjects: [subjects()[0], subjects()[0]] })).status).toBe(400);
    expect((await A.admin.post('/api/v1/exams', { ...base, subjects: [{ ...subjects()[0], startTime: '12:00', endTime: '09:00' }] })).status).toBe(400);
    const res = await A.admin.post('/api/v1/exams', { ...base, instructions: 'Bring your admit card.' });
    expect(res.status).toBe(201);
    exam = res.body.data;
    expect(exam).toMatchObject({ status: 'DRAFT', className: 'Class 1', subjects: [{ subjectName: 'English', date: '2026-09-21' }, { subjectName: 'Maths' }] });
    expect((await A.admin.post('/api/v1/exams', { ...base, name: 'half  yearly' })).status).toBe(409);
    expect((await B.admin.get(`/api/v1/exams/${exam.id}`)).status).toBe(404);
  });

  it('are visible to teachers of that class only', async () => {
    expect((await A.teacher.get('/api/v1/exams')).body.data.map((e) => e.name)).toEqual(['Half Yearly']);
    expect((await T2.get(`/api/v1/exams/${exam.id}`)).status).toBe(200);
    const other = (await A.admin.post('/api/v1/exams', { classId: A.classes['Class 2'].id, name: 'Class 2 test', type: 'UNIT_TEST', subjects: [subjects()[0]] })).body.data;
    expect((await A.teacher.get(`/api/v1/exams/${other.id}`)).status).toBe(404);
    expect((await A.teacher.get('/api/v1/exams')).body.data).toHaveLength(1);
    expect((await A.admin.get('/api/v1/exams')).body.data).toHaveLength(2);
    expect((await A.admin.delete(`/api/v1/exams/${other.id}`)).status).toBe(200);
  });
});

describe('marks', () => {
  it('are entered by the class teacher for every subject, and by a subject teacher only for that subject and section', async () => {
    const g = await grid(A.teacher, sub.English.id);
    expect(g.status).toBe(200);
    expect(g.body.data).toMatchObject({ locked: false, subject: { subjectName: 'English', maxMarks: 100 } });
    expect(g.body.data.students.map((x) => x.name)).toEqual(['Asha Kumar', 'Bilal Kumar', 'Chitra Kumar']);
    expect((await grid(A.teacher, sub.English.id, 'B')).status).toBe(404);
    expect((await grid(T2, sub.Maths.id, 'B')).status).toBe(200);
    expect((await grid(T2, sub.English.id, 'B')).status).toBe(404);
    expect((await grid(T2, sub.Maths.id, 'A')).status).toBe(404);
    expect((await grid(A.teacher, sub.Science.id)).status).toBe(400);
  });

  it('are checked: within the maximum, one decimal at most, absent means no marks, students of the section only', async () => {
    const asha = await enrollmentOf('asha');
    for (const entry of [{ enrollmentId: asha, marks: 101 }, { enrollmentId: asha, marks: 45.25 }, { enrollmentId: asha, marks: -1 }, { enrollmentId: asha, marks: 40, absent: true }, { enrollmentId: await enrollmentOf('dev'), marks: 40 }]) {
      expect((await save(A.teacher, sub.English.id, [entry])).status).toBe(400);
    }
    expect(await A.tenant.models.ExamMark.countDocuments()).toBe(0);
  });

  it('give percentages, Pass / Fail by the school rule, grades, and competition ranks', async () => {
    const e = { asha: await enrollmentOf('asha'), bilal: await enrollmentOf('bilal'), chitra: await enrollmentOf('chitra'), dev: await enrollmentOf('dev') };
    expect((await save(A.teacher, sub.English.id, [{ enrollmentId: e.asha, marks: 90 }, { enrollmentId: e.bilal, marks: 70.5 }, { enrollmentId: e.chitra, marks: 20 }])).status).toBe(200);
    expect((await save(A.teacher, sub.Maths.id, [{ enrollmentId: e.asha, marks: 80 }, { enrollmentId: e.bilal, marks: 99.5 }, { enrollmentId: e.chitra, absent: true }])).status).toBe(200);
    expect((await save(T2, sub.Maths.id, [{ enrollmentId: e.dev, marks: 100 }], 'B')).status).toBe(200);

    const res = await A.admin.get(`/api/v1/exams/${exam.id}/results`);
    const row = (name) => res.body.data.rows.find((r) => r.name === name);
    expect(row('Asha Kumar')).toMatchObject({ total: 170, maxTotal: 200, percent: 85, result: 'PASS', grade: 'A', classRank: 1, sectionRank: 1 });
    expect(row('Bilal Kumar')).toMatchObject({ total: 170, percent: 85, result: 'PASS', classRank: 1, sectionRank: 1 });
    // 20 / 200 = 10%: fails overall and in both subjects (absent counts as not passed).
    expect(row('Chitra Kumar')).toMatchObject({ percent: 10, result: 'FAIL', grade: null, classRank: 3, sectionRank: 3 });
    expect(row('Chitra Kumar').subjects.map((x) => [x.subjectName, x.absent, x.passed])).toEqual([['English', false, false], ['Maths', true, false]]);
    expect(row('Dev Kumar')).toMatchObject({ result: 'INCOMPLETE', classRank: null });
    expect(res.body.data.summary).toMatchObject({ students: 4, passed: 2, failed: 1, incomplete: 1 });
    expect(res.body.data.rows[0].classSize).toBe(3);

    // A subject failure fails the student even above the overall percentage, unless the school turns that off.
    await save(A.teacher, sub.English.id, [{ enrollmentId: e.chitra, marks: 100 }]);
    await save(A.teacher, sub.Maths.id, [{ enrollmentId: e.chitra, marks: 30 }]);
    expect((await A.admin.get(`/api/v1/exams/${exam.id}/results`)).body.data.rows.find((r) => r.name === 'Chitra Kumar')).toMatchObject({ percent: 65, result: 'FAIL' });
    await A.superAdmin.put('/api/v1/settings/grading', { overallPassPercent: 40, subjectPassRequired: false, gradeBands: [] });
    expect((await A.admin.get(`/api/v1/exams/${exam.id}/results`)).body.data.rows.find((r) => r.name === 'Chitra Kumar')).toMatchObject({ result: 'PASS', grade: null });
    await A.superAdmin.put('/api/v1/settings/grading', { overallPassPercent: 40, subjectPassRequired: true, gradeBands: [] });
  });

  it('show teachers only the results of their own sections', async () => {
    expect((await A.teacher.get(`/api/v1/exams/${exam.id}/results`)).body.data.rows.map((r) => r.name).sort()).toEqual(['Asha Kumar', 'Bilal Kumar', 'Chitra Kumar']);
    expect((await T2.get(`/api/v1/exams/${exam.id}/results`)).body.data.rows.map((r) => r.name)).toEqual(['Dev Kumar']);
  });
});

describe('publishing', () => {
  it('needs every mark entered, then locks marks and the exam for everyone until it is unpublished with a reason', async () => {
    expect((await A.teacher.post(`/api/v1/exams/${exam.id}/publish`)).status).toBe(403);
    const early = await A.admin.post(`/api/v1/exams/${exam.id}/publish`);
    expect(early.status).toBe(409);
    expect(early.body.error.code).toBe('MARKS_INCOMPLETE');
    expect(early.body.error.details[0].message).toContain('Dev Kumar (B): English');

    const dev = await enrollmentOf('dev');
    expect((await save(A.admin, sub.English.id, [{ enrollmentId: dev, marks: 50 }], 'B')).status).toBe(200);
    const pub = await A.admin.post(`/api/v1/exams/${exam.id}/publish`);
    expect(pub.status).toBe(200);
    expect(pub.body.data.status).toBe('PUBLISHED');
    expect((await A.admin.post(`/api/v1/exams/${exam.id}/publish`)).status).toBe(409);

    for (const client of [A.teacher, A.admin]) {
      const locked = await save(client, sub.English.id, [{ enrollmentId: await enrollmentOf('asha'), marks: 10 }]);
      expect(locked.status).toBe(409);
      expect(locked.body.error.code).toBe('MARKS_LOCKED');
    }
    expect((await grid(A.teacher, sub.English.id)).body.data.locked).toBe(true);
    expect((await A.admin.patch(`/api/v1/exams/${exam.id}`, { name: 'Renamed' })).status).toBe(409);
    expect((await A.admin.delete(`/api/v1/exams/${exam.id}`)).status).toBe(409);

    expect((await A.admin.post(`/api/v1/exams/${exam.id}/unpublish`, {})).status).toBe(400);
    expect((await A.teacher.post(`/api/v1/exams/${exam.id}/unpublish`, { reason: 'Fix marks' })).status).toBe(403);
    expect((await A.admin.post(`/api/v1/exams/${exam.id}/unpublish`, { reason: 'Maths paper rechecked' })).body.data.status).toBe('DRAFT');
    expect((await save(A.teacher, sub.English.id, [{ enrollmentId: await enrollmentOf('asha'), marks: 91 }])).status).toBe(200);
    expect(await A.tenant.models.AuditLog.countDocuments({ action: { $in: ['RESULTS_PUBLISHED', 'RESULTS_UNPUBLISHED'] } })).toBe(2);
  });

  it('never lets marks change after the results are published, even when both happen at once', async () => {
    const asha = await enrollmentOf('asha');
    const [pub, saved] = await Promise.all([A.admin.post(`/api/v1/exams/${exam.id}/publish`), save(A.teacher, sub.English.id, [{ enrollmentId: asha, marks: 55 }])]);
    // Either the marks landed first and publishing went through, or publishing noticed the change and must be repeated.
    expect([200, 409]).toContain(pub.status);
    expect([200, 409]).toContain(saved.status);
    if (pub.status === 409) expect((await A.admin.post(`/api/v1/exams/${exam.id}/publish`)).status).toBe(200);
    const published = await A.tenant.models.Exam.findById(exam.id).lean();
    const mark = await A.tenant.models.ExamMark.findOne({ examId: exam.id, enrollmentId: asha, subjectId: sub.English.id }).lean();
    expect(mark.updatedAt.getTime()).toBeLessThanOrEqual(published.publishedAt.getTime());
    expect((await save(A.teacher, sub.English.id, [{ enrollmentId: asha, marks: 56 }])).status).toBe(409);
  });

  it('refuses changes that would break marks already entered', async () => {
    await A.admin.post(`/api/v1/exams/${exam.id}/unpublish`, { reason: 'Change maximum' });
    expect((await A.admin.patch(`/api/v1/exams/${exam.id}`, { subjects: [subjects()[0]] })).status).toBe(409);
    expect((await A.admin.patch(`/api/v1/exams/${exam.id}`, { subjects: [{ ...subjects()[0], maxMarks: 50, passMarks: 20 }, subjects()[1]] })).status).toBe(409);
    expect((await A.admin.patch(`/api/v1/exams/${exam.id}`, { instructions: 'Reach by 8:45' })).body.data.instructions).toBe('Reach by 8:45');
    expect((await A.admin.delete(`/api/v1/exams/${exam.id}`)).status).toBe(409);
  });
});

const pagesOf = (pdf) => (pdf.body.toString('latin1').match(/\/Type \/Page[^s]/g) ?? []).length;

describe('admit cards and report cards', () => {
  const pages = pagesOf;

  it('list who will be printed with the fees each still owes, so defaulters can be left out', async () => {
    const head = (await A.admin.post('/api/v1/fees/heads', { name: 'Tuition' })).body.data;
    await A.admin.put('/api/v1/fees/structures', { academicYearId: A.year.id, classId: A.classes['Class 1'].id, items: [{ feeHeadId: head.id, amountPaise: 100000 }] });
    expect((await A.admin.post('/api/v1/fees/generate', { periodFrom: '2026-04', periodTo: '2026-04', classIds: [A.classes['Class 1'].id], dryRun: false })).status).toBe(201);
    await A.admin.post('/api/v1/payments/collect', { studentId: st.asha.id, method: 'CASH', amountPaise: 100000, upTo: '2026-04', paymentDate: '2026-04-05' }, { 'Idempotency-Key': 'exam-print-pay-1' });
    const list = (await A.admin.get(`/api/v1/exams/${exam.id}/print-list?dueUpTo=2026-04`)).body.data;
    expect(list).toHaveLength(4);
    const due = Object.fromEntries(list.map((x) => [x.name, x.duePaise]));
    expect(due['Asha Kumar']).toBe(0);
    expect(due['Bilal Kumar']).toBeGreaterThan(0);
    expect((await A.admin.get(`/api/v1/exams/${exam.id}/print-list?sectionId=${A.classes['Class 1'].B}`)).body.data.map((x) => x.name)).toEqual(['Dev Kumar']);
    expect((await A.teacher.get(`/api/v1/exams/${exam.id}/print-list`)).status).toBe(403);
  });

  it('print two admit cards per A4 page, before the results, leaving out chosen students', async () => {
    const all = await A.admin.getBinary(`/api/v1/exams/${exam.id}/admit-cards/pdf`);
    expect(all.status).toBe(200);
    expect(all.headers['content-type']).toMatch(/pdf/);
    expect(pages(all)).toBe(2);
    const bilal = await enrollmentOf('bilal');
    const dev = await enrollmentOf('dev');
    expect(pages(await A.admin.getBinary(`/api/v1/exams/${exam.id}/admit-cards/pdf?exclude=${bilal},${dev}`))).toBe(1);
    expect((await A.teacher.getBinary(`/api/v1/exams/${exam.id}/admit-cards/pdf`)).status).toBe(403);
  });

  it('print report cards only for published results, one page per student', async () => {
    const draft = await A.admin.get(`/api/v1/exams/${exam.id}/report-cards/pdf`);
    expect(draft.status).toBe(409);
    expect(draft.body.error.code).toBe('RESULTS_NOT_PUBLISHED');
    expect((await A.admin.post(`/api/v1/exams/${exam.id}/publish`)).status).toBe(200);
    expect(pages(await A.admin.getBinary(`/api/v1/exams/${exam.id}/report-cards/pdf`))).toBe(4);
    expect(pages(await A.admin.getBinary(`/api/v1/exams/${exam.id}/report-cards/pdf?sectionId=${A.classes['Class 1'].A}&exclude=${await enrollmentOf('chitra')}`))).toBe(2);
    expect((await B.admin.getBinary(`/api/v1/exams/${exam.id}/report-cards/pdf`)).status).toBe(404);
  });
});

describe('things that happen at the same moment as publishing', () => {
  it('publishing is refused when marks change while it is being checked, and works on the next try', async () => {
    const asha = await enrollmentOf('asha');
    await A.admin.post(`/api/v1/exams/${exam.id}/unpublish`, { reason: 'Checking concurrency' });
    const original = A.tenant.models.ExamMark.find.bind(A.tenant.models.ExamMark);
    const spy = vi.spyOn(A.tenant.models.ExamMark, 'find').mockImplementationOnce((...args) => ({
      // A teacher saves a mark in the middle of the publish checks.
      lean: async () => {
        await save(A.teacher, sub.English.id, [{ enrollmentId: asha, marks: 77 }]);
        return original(...args).lean();
      },
    }));
    const raced = await A.admin.post(`/api/v1/exams/${exam.id}/publish`);
    spy.mockRestore();
    expect(raced.status).toBe(409);
    expect((await A.tenant.models.Exam.findById(exam.id).lean()).status).toBe('DRAFT');
    expect((await A.admin.post(`/api/v1/exams/${exam.id}/publish`)).status).toBe(200);
  });

  it('an exam edit is refused when marks are saved while it is being checked', async () => {
    await A.admin.post(`/api/v1/exams/${exam.id}/unpublish`, { reason: 'Checking concurrency again' });
    const asha = await enrollmentOf('asha');
    const original = A.tenant.models.ExamMark.exists.bind(A.tenant.models.ExamMark);
    const spy = vi.spyOn(A.tenant.models.ExamMark, 'exists').mockImplementationOnce((...args) => ({
      then: (resolve, reject) => save(A.teacher, sub.English.id, [{ enrollmentId: asha, marks: 99 }]).then(() => original(...args)).then(resolve, reject),
    }));
    const raced = await A.admin.patch(`/api/v1/exams/${exam.id}`, { subjects: [{ ...subjects()[0], maxMarks: 100 }, subjects()[1]] });
    spy.mockRestore();
    expect(raced.status).toBe(409);
    expect((await A.admin.patch(`/api/v1/exams/${exam.id}`, { subjects: [{ ...subjects()[0], maxMarks: 100 }, subjects()[1]] })).status).toBe(200);
    await A.admin.post(`/api/v1/exams/${exam.id}/publish`);
  });

  it('a student who joins after publishing gets no report card (instead of a page of Fail), and a moved student keeps their marks', async () => {
    const cards = async () => pagesOf(await A.admin.getBinary(`/api/v1/exams/${exam.id}/report-cards/pdf`));
    const before = await cards();
    await enroll('late', 'Late', 'A');
    expect(await cards()).toBe(before);
    // Moving a student to another section of the class: marks entered earlier still show in the new section's grid.
    expect((await A.admin.patch(`/api/v1/students/${st.bilal.id}/enrollment`, { sectionId: A.classes['Class 1'].B })).status).toBe(200);
    await A.admin.post(`/api/v1/exams/${exam.id}/unpublish`, { reason: 'Student moved' });
    const moved = (await grid(A.admin, sub.English.id, 'B')).body.data.students.find((x) => x.studentId === st.bilal.id);
    expect(moved.marks).toBe(70.5);
    expect((await A.admin.get(`/api/v1/exams/${exam.id}/results`)).body.data.rows.find((r) => r.name === 'Bilal Kumar')).toMatchObject({ sectionName: 'B', total: 170 });
  });
});
