import mongoose from 'mongoose';
import { z } from 'zod';
import { AppError, Errors } from '../../lib/errors.js';
import { auditTenant } from '../../lib/audit.js';
import { isoDate, keyOf, objectId } from '../../lib/fields.js';
import { OBJECT_ID_PATTERN, parseWith } from '../../lib/validate.js';
import { withTransaction } from '../../lib/transaction.js';
import { resolveYear } from '../fees/generation.service.js';
import { canTeach, loadSection, sectionRoster, teachingScope } from './scope.js';
import { admitCardsPdf, reportCardsPdf } from './examPdf.js';

// ---------- grading policy (Q-06) ----------

const DEFAULT_GRADING = { overallPassPercent: 33, subjectPassRequired: true, gradeBands: [] };

export async function getGrading(tenant) {
  const s = await tenant.models.SchoolSettings.findOne({ singletonKey: 'settings' }, { grading: 1 }).lean();
  const g = s?.grading ?? {};
  return { overallPassPercent: g.overallPassPercent ?? 33, subjectPassRequired: g.subjectPassRequired ?? true, gradeBands: (g.gradeBands ?? []).map((b) => ({ minPercent: b.minPercent, grade: b.grade })) };
}

const gradingSchema = z
  .object({
    overallPassPercent: z.number({ error: 'Enter the pass percentage' }).min(0).max(100),
    subjectPassRequired: z.boolean(),
    gradeBands: z.array(z.object({ minPercent: z.number().min(0).max(100), grade: z.string().trim().min(1).max(4) })).max(12).default([]),
  })
  .refine((v) => new Set(v.gradeBands.map((b) => b.minPercent)).size === v.gradeBands.length, { path: ['gradeBands'], message: 'Each grade needs a different starting percentage' });

export async function updateGrading(tenant, actor, input, meta) {
  const data = parseWith(gradingSchema, input);
  data.gradeBands.sort((a, b) => b.minPercent - a.minPercent);
  await tenant.models.SchoolSettings.updateOne({ singletonKey: 'settings' }, { $set: { grading: data } });
  await auditTenant(tenant, meta, { action: 'GRADING_UPDATED', actorId: actor.userId, actorRole: actor.role, entityType: 'SchoolSettings', metadata: data });
  return getGrading(tenant);
}

// ---------- exams ----------

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM');
const examSubjectInput = z
  .object({
    subjectId: objectId,
    maxMarks: z.number().int().min(1).max(1000),
    passMarks: z.number().min(0).max(1000),
    date: isoDate.optional().nullable(),
    startTime: time.optional().nullable(),
    endTime: time.optional().nullable(),
  })
  .refine((v) => v.passMarks <= v.maxMarks, { path: ['passMarks'], message: 'Pass marks cannot be more than the maximum' })
  .refine((v) => !v.startTime || !v.endTime || v.endTime > v.startTime, { path: ['endTime'], message: 'The exam must end after it starts' });

const examFields = {
  name: z.string().trim().min(2, 'Enter the exam name').max(80),
  type: z.enum(['UNIT_TEST', 'HALF_YEARLY', 'ANNUAL', 'OTHER']),
  subjects: z.array(examSubjectInput).min(1, 'Add at least one subject').max(20),
  instructions: z.string().trim().max(1000).optional().nullable(),
};
const createSchema = z.object({ classId: objectId, ...examFields });
const updateSchema = z.object(examFields).partial();

const examView = (e, names = {}) => ({
  id: String(e._id),
  classId: String(e.classId),
  className: names.classes?.get(String(e.classId)) ?? null,
  name: e.name,
  type: e.type,
  status: e.status,
  subjects: e.subjects.map((x) => ({ subjectId: String(x.subjectId), subjectName: x.subjectName, maxMarks: x.maxMarks, passMarks: x.passMarks, date: x.date ?? null, startTime: x.startTime ?? null, endTime: x.endTime ?? null })),
  instructions: e.instructions ?? null,
  publishedAt: e.publishedAt ?? null,
});

async function classNames(tenant) {
  const classes = await tenant.models.SchoolClass.find({}, { name: 1 }).lean();
  return { classes: new Map(classes.map((c) => [String(c._id), c.name])) };
}

async function subjectsWithNames(tenant, subjects) {
  const ids = subjects.map((x) => x.subjectId);
  if (new Set(ids).size !== ids.length) throw Errors.validation([{ path: 'subjects', message: 'A subject is listed twice' }]);
  const found = await tenant.models.Subject.find({ _id: { $in: ids } }, { name: 1 }).lean();
  const nameOf = new Map(found.map((x) => [String(x._id), x.name]));
  if (nameOf.size !== ids.length) throw Errors.validation([{ path: 'subjects', message: 'Choose subjects of this school' }]);
  return subjects.map((x) => ({ ...x, date: x.date ?? undefined, startTime: x.startTime ?? undefined, endTime: x.endTime ?? undefined, subjectName: nameOf.get(x.subjectId) }));
}

export async function loadExam(tenant, id) {
  if (!OBJECT_ID_PATTERN.test(String(id))) throw Errors.notFound('Exam not found');
  const exam = await tenant.models.Exam.findById(id).lean();
  if (!exam) throw Errors.notFound('Exam not found');
  return exam;
}

/** Teachers see exams of the classes they teach; a teacher with no link to the class gets "not found". */
async function assertCanSeeExam(tenant, auth, year, exam) {
  const scope = await teachingScope(tenant, auth, year);
  if (!scope) return;
  const sections = await tenant.models.Section.find({ classId: exam.classId }, { _id: 1 }).lean();
  const ok = sections.some((s) => scope.sections.has(String(s._id)) || exam.subjects.some((x) => scope.pairs.has(`${s._id}:${x.subjectId}`)));
  if (!ok) throw Errors.notFound('Exam not found');
}

export async function listExams(tenant, auth, query = {}) {
  const year = await resolveYear(tenant);
  const filter = { academicYearId: year._id };
  if (OBJECT_ID_PATTERN.test(query.classId ?? '')) filter.classId = query.classId;
  let exams = await tenant.models.Exam.find(filter).sort({ createdAt: 1 }).lean();
  const scope = await teachingScope(tenant, auth, year);
  if (scope) {
    const sections = await tenant.models.Section.find({}, { classId: 1 }).lean();
    const classOfSection = new Map(sections.map((s) => [String(s._id), String(s.classId)]));
    const classes = new Set([...scope.sections].map((id) => classOfSection.get(id)));
    for (const pair of scope.pairs) classes.add(classOfSection.get(pair.split(':')[0]));
    exams = exams.filter((e) => classes.has(String(e.classId)));
  }
  const names = await classNames(tenant);
  return exams.map((e) => examView(e, names));
}

export async function getExam(tenant, auth, id) {
  const exam = await loadExam(tenant, id);
  await assertCanSeeExam(tenant, auth, await resolveYear(tenant), exam);
  return examView(exam, await classNames(tenant));
}

export async function createExam(tenant, actor, input, meta) {
  const data = parseWith(createSchema, input);
  const year = await resolveYear(tenant);
  if (!(await tenant.models.SchoolClass.exists({ _id: data.classId }))) throw Errors.validation([{ path: 'classId', message: 'Choose a class' }]);
  const subjects = await subjectsWithNames(tenant, data.subjects);
  try {
    const exam = await tenant.models.Exam.create({ ...data, subjects, nameKey: keyOf(data.name), academicYearId: year._id, createdBy: actor.userId });
    await auditTenant(tenant, meta, { action: 'EXAM_CREATED', actorId: actor.userId, actorRole: actor.role, entityType: 'Exam', entityId: exam._id, metadata: { name: data.name, classId: data.classId } });
    return examView(exam.toObject(), await classNames(tenant));
  } catch (err) {
    if (err?.code === 11000) throw Errors.conflict('This class already has an exam with that name');
    throw err;
  }
}

export async function updateExam(tenant, actor, id, input, meta) {
  const data = parseWith(updateSchema, input);
  const exam = await loadExam(tenant, id);
  if (exam.status === 'PUBLISHED') throw new AppError(409, 'EXAM_PUBLISHED', 'Unpublish the results before changing the exam');
  const set = { ...data };
  if (data.name) set.nameKey = keyOf(data.name);
  if (data.subjects) {
    set.subjects = await subjectsWithNames(tenant, data.subjects);
    const kept = new Set(data.subjects.map((x) => x.subjectId));
    const removed = exam.subjects.filter((x) => !kept.has(String(x.subjectId))).map((x) => x.subjectId);
    if (removed.length && (await tenant.models.ExamMark.exists({ examId: exam._id, subjectId: { $in: removed } }))) throw Errors.conflict('Marks were already entered for a subject you removed');
    const maxOf = new Map(data.subjects.map((x) => [x.subjectId, x.maxMarks]));
    for (const [subjectId, max] of maxOf) {
      if (await tenant.models.ExamMark.exists({ examId: exam._id, subjectId, marks: { $gt: max } })) throw Errors.conflict('Some marks entered are higher than the new maximum');
    }
  }
  try {
    const saved = await tenant.models.Exam.findOneAndUpdate({ _id: exam._id, status: 'DRAFT', marksRevision: exam.marksRevision ?? 0, version: exam.version ?? 0 }, { $set: set, $inc: { version: 1 } }, { returnDocument: 'after' }).lean();
    if (!saved) {
      const now = await tenant.models.Exam.findById(exam._id, { status: 1 }).lean();
      if (now?.status === 'PUBLISHED') throw new AppError(409, 'EXAM_PUBLISHED', 'Unpublish the results before changing the exam');
      throw Errors.conflict('Marks or the exam were changed at the same moment. Please reload and try again.');
    }
    await auditTenant(tenant, meta, { action: 'EXAM_UPDATED', actorId: actor.userId, actorRole: actor.role, entityType: 'Exam', entityId: exam._id, metadata: { fields: Object.keys(data) } });
    return examView(saved, await classNames(tenant));
  } catch (err) {
    if (err?.code === 11000) throw Errors.conflict('This class already has an exam with that name');
    throw err;
  }
}

export async function deleteExam(tenant, actor, id, meta) {
  const exam = await loadExam(tenant, id);
  if (exam.status === 'PUBLISHED') throw new AppError(409, 'EXAM_PUBLISHED', 'Unpublish the results first');
  if (await tenant.models.ExamMark.exists({ examId: exam._id })) throw Errors.conflict('Marks were already entered for this exam');
  await tenant.models.Exam.deleteOne({ _id: exam._id, status: 'DRAFT' });
  await auditTenant(tenant, meta, { action: 'EXAM_DELETED', actorId: actor.userId, actorRole: actor.role, entityType: 'Exam', entityId: exam._id, metadata: { name: exam.name } });
  return { deleted: true };
}

// ---------- marks ----------

const gridQuery = z.object({ sectionId: objectId, subjectId: objectId });

async function gridContext(tenant, auth, exam, sectionId, subjectId) {
  const year = await resolveYear(tenant, exam.academicYearId);
  const section = await loadSection(tenant, sectionId);
  if (String(section.classId) !== String(exam.classId)) throw Errors.validation([{ path: 'sectionId', message: 'Choose a section of this class' }]);
  const subject = exam.subjects.find((x) => String(x.subjectId) === String(subjectId));
  if (!subject) throw Errors.validation([{ path: 'subjectId', message: 'This subject is not part of the exam' }]);
  if (!(await canTeach(tenant, auth, year, section._id, subject.subjectId))) throw Errors.notFound('Exam not found');
  return { year, section, subject };
}

/** Marks of one subject for one section: every enrolled student with what has been entered so far. */
export async function getMarksGrid(tenant, auth, examId, query) {
  const f = parseWith(gridQuery, query);
  const exam = await loadExam(tenant, examId);
  const { year, section, subject } = await gridContext(tenant, auth, exam, f.sectionId, f.subjectId);
  const roster = await sectionRoster(tenant, year, section._id);
  const marks = await tenant.models.ExamMark.find({ examId: exam._id, enrollmentId: { $in: roster.map((r) => r.enrollmentId) }, subjectId: subject.subjectId }).lean();
  const markOf = new Map(marks.map((m) => [String(m.enrollmentId), m]));
  return {
    examId: String(exam._id),
    locked: exam.status === 'PUBLISHED',
    subject: { subjectId: String(subject.subjectId), subjectName: subject.subjectName, maxMarks: subject.maxMarks, passMarks: subject.passMarks },
    students: roster.map((r) => {
      const m = markOf.get(r.enrollmentId);
      return { ...r, marks: m?.marks ?? null, absent: Boolean(m?.absent) };
    }),
  };
}

const marksSchema = z.object({
  sectionId: objectId,
  subjectId: objectId,
  entries: z
    .array(
      z.object({
        enrollmentId: objectId,
        marks: z.number().min(0).nullable().optional(),
        absent: z.boolean().default(false),
      })
    )
    .min(1)
    .max(300),
});

export async function saveMarks(ctx, tenant, auth, examId, input, meta) {
  const data = parseWith(marksSchema, input);
  const exam = await loadExam(tenant, examId);
  if (exam.status === 'PUBLISHED') throw new AppError(409, 'MARKS_LOCKED', 'Results are published, so marks are locked. Ask the office to unpublish them.');
  const { year, section, subject } = await gridContext(tenant, auth, exam, data.sectionId, data.subjectId);
  const roster = new Map((await sectionRoster(tenant, year, section._id)).map((r) => [r.enrollmentId, r]));
  const problems = [];
  data.entries.forEach((e, i) => {
    if (!roster.has(e.enrollmentId)) problems.push({ path: `entries.${i}.enrollmentId`, message: 'This student is not in the section' });
    if (e.absent && e.marks != null) problems.push({ path: `entries.${i}.marks`, message: 'An absent student cannot have marks' });
    if (e.marks != null && (e.marks > subject.maxMarks || Math.round(e.marks * 10) !== e.marks * 10)) problems.push({ path: `entries.${i}.marks`, message: `Enter marks from 0 to ${subject.maxMarks} (at most one decimal)` });
  });
  if (problems.length) throw Errors.validation(problems);

  const ops = data.entries.map((e) => {
    const r = roster.get(e.enrollmentId);
    return {
      updateOne: {
        filter: { examId: exam._id, enrollmentId: r.enrollmentId, subjectId: subject.subjectId },
        update: { $set: { marks: e.absent ? null : (e.marks ?? null), absent: e.absent, enteredBy: auth.userId, sectionId: r.sectionId }, $setOnInsert: { studentId: r.studentId } },
        upsert: true,
      },
    };
  });
  // The exam document is touched in the same transaction, so saving marks and publishing can never interleave:
  // marks either land before the results are published, or not at all.
  await withTransaction(ctx, async (session) => {
    const open = await tenant.models.Exam.updateOne({ _id: exam._id, status: 'DRAFT', version: exam.version }, { $inc: { marksRevision: 1 } }, { session });
    if (open.matchedCount !== 1) {
      const now = await tenant.models.Exam.findById(exam._id, { status: 1 }).session(session).lean();
      if (now?.status === 'PUBLISHED') throw new AppError(409, 'MARKS_LOCKED', 'Results are published, so marks are locked. Ask the office to unpublish them.');
      throw Errors.conflict('The exam was changed while you were saving. Please reload and try again.');
    }
    await tenant.models.ExamMark.bulkWrite(ops, { ordered: false, session });
  });
  await auditTenant(tenant, meta, { action: 'MARKS_SAVED', actorId: auth.userId, actorRole: auth.role, entityType: 'Exam', entityId: exam._id, metadata: { sectionId: String(section._id), subjectId: String(subject.subjectId), count: ops.length } });
  return getMarksGrid(tenant, auth, examId, { sectionId: data.sectionId, subjectId: data.subjectId });
}

// ---------- results ----------

const round2 = (n) => Math.round(n * 100) / 100;

/** Competition ranking (1, 2, 2, 4): equal percentages share a rank. */
function rank(rows, key) {
  const ranked = rows.filter((r) => r.result !== 'INCOMPLETE').sort((a, b) => b.percent - a.percent);
  let previous = null;
  ranked.forEach((r, i) => {
    r[key] = previous && previous.percent === r.percent ? previous[key] : i + 1;
    previous = r;
  });
  return ranked.length;
}

/**
 * Results of an exam for the whole class: subject marks, total, percentage, Pass / Fail by the school's rule (Q-06),
 * optional grade, and section and class ranks. A student with a subject not yet entered is INCOMPLETE and unranked.
 */
export async function computeResults(tenant, exam, grading) {
  const year = await resolveYear(tenant, exam.academicYearId);
  const sections = await tenant.models.Section.find({ classId: exam.classId }).lean();
  const [rosters, marks] = await Promise.all([Promise.all(sections.map((s) => sectionRoster(tenant, year, s._id))), tenant.models.ExamMark.find({ examId: exam._id }).lean()]);
  const markOf = new Map(marks.map((m) => [`${m.enrollmentId}:${m.subjectId}`, m]));
  const sectionName = new Map(sections.map((s) => [String(s._id), s.name]));
  const maxTotal = exam.subjects.reduce((s, x) => s + x.maxMarks, 0);

  const rows = rosters.flat().map((r) => {
    const subjects = exam.subjects.map((x) => {
      const m = markOf.get(`${r.enrollmentId}:${x.subjectId}`);
      const entered = Boolean(m && (m.absent || m.marks != null));
      const obtained = m?.absent ? 0 : (m?.marks ?? null);
      return { subjectId: String(x.subjectId), subjectName: x.subjectName, maxMarks: x.maxMarks, passMarks: x.passMarks, marks: m?.absent ? null : (m?.marks ?? null), absent: Boolean(m?.absent), entered, passed: entered ? !m.absent && obtained >= x.passMarks : null };
    });
    const complete = subjects.every((x) => x.entered);
    const total = round2(subjects.reduce((s, x) => s + (x.marks ?? 0), 0));
    const percent = maxTotal ? round2((total / maxTotal) * 100) : 0;
    const failedSubject = subjects.some((x) => x.entered && !x.passed);
    const result = !complete ? 'INCOMPLETE' : percent >= grading.overallPassPercent && !(grading.subjectPassRequired && failedSubject) ? 'PASS' : 'FAIL';
    const grade = complete ? (grading.gradeBands.find((b) => percent >= b.minPercent)?.grade ?? null) : null;
    return { ...r, sectionName: sectionName.get(r.sectionId), subjects, total, maxTotal, percent, result, grade, sectionRank: null, classRank: null };
  });
  const classSize = rank(rows, 'classRank');
  const sectionSize = new Map();
  for (const s of sections) sectionSize.set(String(s._id), rank(rows.filter((r) => r.sectionId === String(s._id)), 'sectionRank'));
  return rows.map((r) => ({ ...r, classSize, sectionSize: sectionSize.get(r.sectionId) })).sort((a, b) => (a.classRank ?? 1e9) - (b.classRank ?? 1e9) || a.name.localeCompare(b.name));
}

/** Results for staff (any section) or for a teacher of that section. */
export async function getResults(tenant, auth, examId, query = {}) {
  const exam = await loadExam(tenant, examId);
  const year = await resolveYear(tenant, exam.academicYearId);
  await assertCanSeeExam(tenant, auth, year, exam);
  let rows = await computeResults(tenant, exam, await getGrading(tenant));
  const scope = await teachingScope(tenant, auth, year);
  if (scope) rows = rows.filter((r) => scope.sections.has(r.sectionId) || exam.subjects.some((x) => scope.pairs.has(`${r.sectionId}:${x.subjectId}`)));
  if (OBJECT_ID_PATTERN.test(query.sectionId ?? '')) rows = rows.filter((r) => r.sectionId === query.sectionId);
  const counted = rows.filter((r) => r.result !== 'INCOMPLETE');
  return {
    exam: examView(exam, await classNames(tenant)),
    summary: { students: rows.length, passed: counted.filter((r) => r.result === 'PASS').length, failed: counted.filter((r) => r.result === 'FAIL').length, incomplete: rows.length - counted.length, top: counted.filter((r) => r.classRank && r.classRank <= 3).map((r) => ({ name: r.name, classRank: r.classRank, percent: r.percent })) },
    rows,
  };
}

// ---------- publish ----------

export async function publishExam(tenant, actor, id, meta) {
  const exam = await loadExam(tenant, id);
  if (exam.status === 'PUBLISHED') throw Errors.conflict('Results are already published');
  const rows = await computeResults(tenant, exam, await getGrading(tenant));
  if (!rows.length) throw Errors.conflict('No students are enrolled in this class');
  const missing = rows.filter((r) => r.result === 'INCOMPLETE');
  if (missing.length) {
    throw new AppError(409, 'MARKS_INCOMPLETE', `Marks are missing for ${missing.length} student(s). Enter them (or mark absent) before publishing.`, missing.slice(0, 20).map((r) => ({ path: r.enrollmentId, message: `${r.name} (${r.sectionName}): ${r.subjects.filter((x) => !x.entered).map((x) => x.subjectName).join(', ')}` })));
  }
  // The completeness check above is only valid for the exam and marks as they were when it was loaded.
  const saved = await tenant.models.Exam.findOneAndUpdate({ _id: exam._id, status: 'DRAFT', version: exam.version ?? 0, marksRevision: exam.marksRevision ?? 0 }, { $set: { status: 'PUBLISHED', publishedAt: new Date(), publishedBy: actor.userId }, $inc: { version: 1 } }, { returnDocument: 'after' }).lean();
  if (!saved) throw Errors.conflict('The exam or its marks were changed while publishing. Please check the results and publish again.');
  await auditTenant(tenant, meta, { action: 'RESULTS_PUBLISHED', actorId: actor.userId, actorRole: actor.role, entityType: 'Exam', entityId: exam._id, metadata: { name: exam.name, students: rows.length } });
  return examView(saved, await classNames(tenant));
}

const reasonSchema = z.object({ reason: z.string().trim().min(3, 'Enter a reason').max(300) });

export async function unpublishExam(tenant, actor, id, input, meta) {
  const { reason } = parseWith(reasonSchema, input);
  const exam = await loadExam(tenant, id);
  const saved = await tenant.models.Exam.findOneAndUpdate({ _id: exam._id, status: 'PUBLISHED' }, { $set: { status: 'DRAFT' }, $unset: { publishedAt: 1, publishedBy: 1 }, $inc: { version: 1 } }, { returnDocument: 'after' }).lean();
  if (!saved) throw Errors.conflict('Results are not published');
  await auditTenant(tenant, meta, { action: 'RESULTS_UNPUBLISHED', actorId: actor.userId, actorRole: actor.role, entityType: 'Exam', entityId: exam._id, reason, metadata: { name: exam.name } });
  return examView(saved, await classNames(tenant));
}

// ---------- report cards & admit cards (FR-034/035) ----------

const printQuery = z.object({
  sectionId: objectId.optional(),
  dueUpTo: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Choose a month (YYYY-MM)').optional(),
  exclude: z.string().max(10_000).optional(),
});

async function schoolOf(tenant) {
  const s = await tenant.models.SchoolSettings.findOne({ singletonKey: 'settings' }, { branding: 1 }).lean();
  return { name: s?.branding?.name ?? '', address: s?.branding?.address ?? null, phone: s?.branding?.phone ?? null };
}

/** Fees still due per student up to a month, so the office can leave defaulters out of the print (FR-034/035). */
async function duesByStudent(tenant, studentIds, upTo) {
  if (!upTo) return new Map();
  const rows = await tenant.models.FeeInvoice.aggregate([
    { $match: { studentId: { $in: studentIds }, isLive: true, status: { $in: ['UNPAID', 'PARTIAL'] }, billingPeriod: { $lte: upTo } } },
    { $group: { _id: '$studentId', due: { $sum: '$balancePaise' } } },
  ]);
  return new Map(rows.map((r) => [String(r._id), r.due]));
}

/** Who will be printed: every student of the class (or one section) with their fees due, for ticking off defaulters. */
export async function printList(tenant, examId, query = {}) {
  const f = parseWith(printQuery, query);
  const exam = await loadExam(tenant, examId);
  const year = await resolveYear(tenant, exam.academicYearId);
  const sections = await tenant.models.Section.find({ classId: exam.classId, ...(f.sectionId ? { _id: f.sectionId } : {}) }).lean();
  if (f.sectionId && !sections.length) throw Errors.validation([{ path: 'sectionId', message: 'Choose a section of this class' }]);
  const rosters = (await Promise.all(sections.map((s) => sectionRoster(tenant, year, s._id)))).flat();
  const dues = await duesByStudent(tenant, rosters.map((r) => new mongoose.Types.ObjectId(r.studentId)), f.dueUpTo);
  const nameOf = new Map(sections.map((s) => [String(s._id), s.name]));
  return rosters.map((r) => ({ ...r, sectionName: nameOf.get(r.sectionId), duePaise: dues.get(r.studentId) ?? 0 }));
}

const excluded = (f) => new Set((f.exclude ?? '').split(',').map((x) => x.trim()).filter(Boolean));

export async function reportCards(tenant, examId, query = {}) {
  const f = parseWith(printQuery, query);
  const exam = await loadExam(tenant, examId);
  if (exam.status !== 'PUBLISHED') throw new AppError(409, 'RESULTS_NOT_PUBLISHED', 'Publish the results before printing report cards');
  const year = await resolveYear(tenant, exam.academicYearId);
  const skip = excluded(f);
  const view = examView(exam, await classNames(tenant));
  // A student who joined after publishing has no marks: no card is better than a card full of Fail.
  const rows = (await computeResults(tenant, exam, await getGrading(tenant))).filter((r) => r.result !== 'INCOMPLETE' && (!f.sectionId || r.sectionId === f.sectionId) && !skip.has(r.enrollmentId));
  rows.sort((a, b) => a.sectionName.localeCompare(b.sectionName) || (a.rollNo ?? 1e9) - (b.rollNo ?? 1e9) || a.name.localeCompare(b.name));
  return reportCardsPdf({ school: await schoolOf(tenant), session: year.name, cards: rows.map((row) => ({ exam: view, row })) });
}

export async function admitCards(tenant, examId, query = {}) {
  const f = parseWith(printQuery, query);
  const exam = await loadExam(tenant, examId);
  const year = await resolveYear(tenant, exam.academicYearId);
  const skip = excluded(f);
  const students = (await printList(tenant, examId, { sectionId: f.sectionId })).filter((s) => !skip.has(s.enrollmentId));
  return admitCardsPdf({ school: await schoolOf(tenant), session: year.name, exam: examView(exam, await classNames(tenant)), students });
}

/** All published report cards of one student in a session, one after another (parent / student portal). */
export async function studentReportCards(tenant, studentId) {
  const year = await resolveYear(tenant);
  const enrollment = await tenant.models.StudentEnrollment.findOne({ studentId, academicYearId: year._id }).lean();
  if (!enrollment) return reportCardsPdf({ school: await schoolOf(tenant), session: year.name, cards: [] });
  const exams = await tenant.models.Exam.find({ academicYearId: year._id, classId: enrollment.classId, status: 'PUBLISHED' }).sort({ publishedAt: 1 }).lean();
  const grading = await getGrading(tenant);
  const names = await classNames(tenant);
  const cards = [];
  for (const exam of exams) {
    const row = (await computeResults(tenant, exam, grading)).find((r) => r.enrollmentId === String(enrollment._id));
    if (row && row.result !== 'INCOMPLETE') cards.push({ exam: examView(exam, names), row });
  }
  return reportCardsPdf({ school: await schoolOf(tenant), session: year.name, cards });
}
