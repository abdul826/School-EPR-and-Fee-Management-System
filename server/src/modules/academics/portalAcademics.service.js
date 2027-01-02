import mongoose from 'mongoose';
import { Errors } from '../../lib/errors.js';
import { todayIST } from '../../lib/fields.js';
import { OBJECT_ID_PATTERN } from '../../lib/validate.js';
import { resolveYear } from '../fees/generation.service.js';
import { computeResults, getGrading, studentReportCards } from './exams.service.js';
import { studentMonth } from './attendance.service.js';
import { sectionTimetable } from './timetable.service.js';

/** The child must be linked to the signed-in login (parent: by guardian mobile, student: themselves); anything else "does not exist". */
export function assertChild(auth, studentId) {
  const linked = (auth.user.linkedStudentIds ?? []).map(String);
  if (!OBJECT_ID_PATTERN.test(String(studentId)) || !linked.includes(String(studentId))) throw Errors.notFound('Student not found');
}

async function enrollmentOf(tenant, studentId) {
  const year = await resolveYear(tenant);
  const enrollment = await tenant.models.StudentEnrollment.findOne({ studentId, academicYearId: year._id }).lean();
  if (!enrollment) throw Errors.notFound('This student is not enrolled in the current session');
  return { year, enrollment };
}

export async function listChildren(tenant, auth) {
  const ids = (auth.user.linkedStudentIds ?? []).map(String);
  if (!ids.length) return [];
  const year = await resolveYear(tenant);
  const [students, enrollments, classes, sections] = await Promise.all([
    tenant.models.Student.find({ _id: { $in: ids }, deletedAt: null }, { firstName: 1, lastName: 1, admissionNo: 1, status: 1 }).lean(),
    tenant.models.StudentEnrollment.find({ studentId: { $in: ids }, academicYearId: year._id }).lean(),
    tenant.models.SchoolClass.find({}, { name: 1 }).lean(),
    tenant.models.Section.find({}, { name: 1 }).lean(),
  ]);
  const cls = new Map(classes.map((c) => [String(c._id), c.name]));
  const sec = new Map(sections.map((s) => [String(s._id), s.name]));
  const enrolled = new Map(enrollments.map((e) => [String(e.studentId), e]));
  return students.map((s) => {
    const e = enrolled.get(String(s._id));
    return { id: String(s._id), name: [s.firstName, s.lastName].filter(Boolean).join(' '), admissionNo: s.admissionNo, status: s.status, className: e ? cls.get(String(e.classId)) : null, sectionName: e ? sec.get(String(e.sectionId)) : null, rollNo: e?.rollNo ?? null };
  });
}

/** Attendance: the chosen month day by day, and the whole session in numbers. */
export async function attendance(tenant, auth, studentId, month) {
  assertChild(auth, studentId);
  const { year } = await enrollmentOf(tenant, studentId);
  const [detail, totals] = await Promise.all([studentMonth(tenant, studentId, month ?? todayIST().slice(0, 7)), tenant.models.StudentAttendance.aggregate([{ $match: { studentId: new mongoose.Types.ObjectId(studentId), academicYearId: year._id } }, { $group: { _id: '$status', n: { $sum: 1 } } }])]);
  const count = (s) => totals.find((t) => t._id === s)?.n ?? 0;
  const present = count('PRESENT');
  const absent = count('ABSENT');
  return { ...detail, session: { present, absent, percent: present + absent ? Math.round((present / (present + absent)) * 1000) / 10 : null } };
}

export async function homework(tenant, auth, studentId) {
  assertChild(auth, studentId);
  const { year, enrollment } = await enrollmentOf(tenant, studentId);
  const [rows, subjects] = await Promise.all([tenant.models.Homework.find({ sectionId: enrollment.sectionId, academicYearId: year._id, deletedAt: null }).sort({ givenDate: -1, createdAt: -1 }).limit(50).lean(), tenant.models.Subject.find({}, { name: 1 }).lean()]);
  const subject = new Map(subjects.map((s) => [String(s._id), s.name]));
  const today = todayIST();
  return rows.map((h) => ({ id: String(h._id), subjectName: subject.get(String(h.subjectId)) ?? null, title: h.title, description: h.description ?? null, givenDate: h.givenDate, dueDate: h.dueDate, teacherName: h.teacherName ?? null, overdue: h.dueDate < today }));
}

/** The latest eight weeks of conduct, newest first, with the average of the four scores. */
export async function conduct(tenant, auth, studentId) {
  assertChild(auth, studentId);
  const { year } = await enrollmentOf(tenant, studentId);
  const rows = await tenant.models.ConductRating.find({ studentId, academicYearId: year._id }).sort({ weekStart: -1 }).limit(8).lean();
  return rows.map((r) => ({ weekStart: r.weekStart, studies: r.studies, dress: r.dress, discipline: r.discipline, hygiene: r.hygiene, average: Math.round(((r.studies + r.dress + r.discipline + r.hygiene) / 4) * 10) / 10, remarks: r.remarks ?? null }));
}

/** Published results only: exam, subject marks, total, percentage, Pass / Fail and ranks. Unpublished marks are never shown. */
export async function results(tenant, auth, studentId) {
  assertChild(auth, studentId);
  const { year, enrollment } = await enrollmentOf(tenant, studentId);
  const exams = await tenant.models.Exam.find({ academicYearId: year._id, classId: enrollment.classId, status: 'PUBLISHED' }).sort({ publishedAt: -1 }).lean();
  const grading = await getGrading(tenant);
  const out = [];
  for (const exam of exams) {
    const row = (await computeResults(tenant, exam, grading)).find((r) => r.enrollmentId === String(enrollment._id));
    if (!row || row.result === 'INCOMPLETE') continue;
    out.push({ examId: String(exam._id), name: exam.name, type: exam.type, publishedAt: exam.publishedAt, subjects: row.subjects.map((x) => ({ subjectName: x.subjectName, maxMarks: x.maxMarks, passMarks: x.passMarks, marks: x.marks, absent: x.absent, passed: x.passed })), total: row.total, maxTotal: row.maxTotal, percent: row.percent, result: row.result, grade: row.grade, classRank: row.classRank, classSize: row.classSize, sectionRank: row.sectionRank, sectionSize: row.sectionSize });
  }
  return out;
}

export async function reportCardPdf(tenant, auth, studentId) {
  assertChild(auth, studentId);
  return studentReportCards(tenant, studentId);
}

/** Date sheet of the exams still to come (published or not), subject by subject. */
export async function examSchedule(tenant, auth, studentId) {
  assertChild(auth, studentId);
  const { year, enrollment } = await enrollmentOf(tenant, studentId);
  const today = todayIST();
  const exams = await tenant.models.Exam.find({ academicYearId: year._id, classId: enrollment.classId }).sort({ createdAt: 1 }).lean();
  return exams
    .map((e) => ({ examId: String(e._id), name: e.name, type: e.type, instructions: e.instructions ?? null, subjects: e.subjects.filter((x) => x.date && x.date >= today).map((x) => ({ subjectName: x.subjectName, date: x.date, startTime: x.startTime ?? null, endTime: x.endTime ?? null, maxMarks: x.maxMarks })).sort((a, b) => a.date.localeCompare(b.date)) }))
    .filter((e) => e.subjects.length);
}

export async function timetable(tenant, auth, studentId) {
  assertChild(auth, studentId);
  const { enrollment } = await enrollmentOf(tenant, studentId);
  // A student's timetable is their section's: read it as the office would, the child is already proven to be theirs.
  return sectionTimetable(tenant, { role: 'SCHOOL_ADMIN', user: {} }, enrollment.sectionId);
}
