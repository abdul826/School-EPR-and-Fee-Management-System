import { z } from 'zod';
import { AppError, Errors } from '../../lib/errors.js';
import { auditTenant } from '../../lib/audit.js';
import { isoDate, objectId, todayIST } from '../../lib/fields.js';
import { OBJECT_ID_PATTERN, parseWith } from '../../lib/validate.js';
import { resolveYear } from '../fees/generation.service.js';
import { addDays, assertClassTeacher, assertInYear, canTeach, isStaff, loadSection, mondayOf, sectionRoster, teachingScope } from './scope.js';

// ---------- homework (FR-037) ----------

const homeworkSchema = z
  .object({
    sectionId: objectId,
    subjectId: objectId,
    title: z.string().trim().min(2, 'Enter a title').max(150),
    description: z.string().trim().max(2000).optional().nullable(),
    givenDate: isoDate.optional(),
    dueDate: isoDate,
  })
  .refine((v) => v.dueDate >= (v.givenDate ?? todayIST()), { path: ['dueDate'], message: 'The due date cannot be before the day it is given' });

async function homeworkView(tenant, rows) {
  const [subjects, sections, classes] = await Promise.all([tenant.models.Subject.find({}, { name: 1 }).lean(), tenant.models.Section.find({}, { name: 1, classId: 1 }).lean(), tenant.models.SchoolClass.find({}, { name: 1 }).lean()]);
  const subject = new Map(subjects.map((s) => [String(s._id), s.name]));
  const section = new Map(sections.map((s) => [String(s._id), s]));
  const cls = new Map(classes.map((c) => [String(c._id), c.name]));
  return rows.map((h) => ({
    id: String(h._id),
    sectionId: String(h.sectionId),
    className: cls.get(String(h.classId)) ?? null,
    sectionName: section.get(String(h.sectionId))?.name ?? null,
    subjectId: String(h.subjectId),
    subjectName: subject.get(String(h.subjectId)) ?? null,
    title: h.title,
    description: h.description ?? null,
    givenDate: h.givenDate,
    dueDate: h.dueDate,
    teacherName: h.teacherName ?? null,
  }));
}

export async function createHomework(tenant, auth, input, meta) {
  const data = parseWith(homeworkSchema, input);
  const year = await resolveYear(tenant);
  const section = await loadSection(tenant, data.sectionId);
  if (!(await tenant.models.Subject.exists({ _id: data.subjectId, isActive: true }))) throw Errors.validation([{ path: 'subjectId', message: 'Choose a subject' }]);
  if (!(await canTeach(tenant, auth, year, section._id, data.subjectId))) throw Errors.notFound('Section not found');
  const givenDate = data.givenDate ?? todayIST();
  assertInYear(year, givenDate, 'givenDate');
  const homework = await tenant.models.Homework.create({ ...data, givenDate, academicYearId: year._id, classId: section.classId, teacherName: auth.user.fullName, createdBy: auth.userId });
  await auditTenant(tenant, meta, { action: 'HOMEWORK_POSTED', actorId: auth.userId, actorRole: auth.role, entityType: 'Homework', entityId: homework._id, metadata: { sectionId: data.sectionId, subjectId: data.subjectId, title: data.title } });
  return (await homeworkView(tenant, [homework.toObject()]))[0];
}

/** A teacher lists homework of sections they are class teacher of or teach in; the office lists any section. */
async function assertCanSeeSection(tenant, auth, year, sectionId) {
  const scope = await teachingScope(tenant, auth, year);
  if (!scope) return;
  const ok = scope.sections.has(String(sectionId)) || [...scope.pairs].some((p) => p.startsWith(`${sectionId}:`));
  if (!ok) throw Errors.notFound('Section not found');
}

export async function listHomework(tenant, auth, query) {
  const { sectionId } = parseWith(z.object({ sectionId: objectId }), query);
  const year = await resolveYear(tenant);
  await loadSection(tenant, sectionId);
  await assertCanSeeSection(tenant, auth, year, sectionId);
  const rows = await tenant.models.Homework.find({ sectionId, academicYearId: year._id, deletedAt: null }).sort({ givenDate: -1, createdAt: -1 }).limit(100).lean();
  return homeworkView(tenant, rows);
}

export async function deleteHomework(tenant, auth, id, meta) {
  if (!OBJECT_ID_PATTERN.test(String(id))) throw Errors.notFound('Homework not found');
  const homework = await tenant.models.Homework.findOne({ _id: id, deletedAt: null }).lean();
  if (!homework) throw Errors.notFound('Homework not found');
  const section = await tenant.models.Section.findById(homework.sectionId, { classTeacherId: 1 }).lean();
  const mine = String(homework.createdBy) === String(auth.userId);
  const classTeacher = auth.role === 'TEACHER' && String(section?.classTeacherId) === String(auth.user.staffId);
  if (!isStaff(auth) && !mine && !classTeacher) throw Errors.notFound('Homework not found');
  await tenant.models.Homework.updateOne({ _id: id }, { $set: { deletedAt: new Date() } });
  await auditTenant(tenant, meta, { action: 'HOMEWORK_REMOVED', actorId: auth.userId, actorRole: auth.role, entityType: 'Homework', entityId: homework._id, metadata: { title: homework.title } });
  return { deleted: true };
}

// ---------- weekly conduct (FR-038) ----------

const weekQuery = z.object({ sectionId: objectId, week: isoDate.optional() });
const score = z.number().int().min(0, 'Scores are from 0 to 10').max(10, 'Scores are from 0 to 10');

const conductView = (r) => ({ studies: r.studies, dress: r.dress, discipline: r.discipline, hygiene: r.hygiene, remarks: r.remarks ?? null });

/** The week's conduct sheet of a section: every enrolled student with their four scores and remark. */
export async function getConduct(tenant, auth, query) {
  const f = parseWith(weekQuery, query);
  const section = await loadSection(tenant, f.sectionId);
  assertClassTeacher(auth, section);
  const year = await resolveYear(tenant);
  const weekStart = mondayOf(f.week ?? todayIST());
  const roster = await sectionRoster(tenant, year, section._id);
  const ratings = await tenant.models.ConductRating.find({ enrollmentId: { $in: roster.map((r) => r.enrollmentId) }, weekStart }).lean();
  const byEnrollment = new Map(ratings.map((r) => [String(r.enrollmentId), r]));
  return { weekStart, weekEnd: addDays(weekStart, 5), students: roster.map((r) => ({ ...r, rating: byEnrollment.has(r.enrollmentId) ? conductView(byEnrollment.get(r.enrollmentId)) : null })) };
}

const conductSchema = z.object({
  sectionId: objectId,
  week: isoDate,
  entries: z.array(z.object({ enrollmentId: objectId, studies: score, dress: score, discipline: score, hygiene: score, remarks: z.string().trim().max(300).optional().nullable() })).min(1).max(300),
});

export async function saveConduct(tenant, auth, input, meta) {
  const data = parseWith(conductSchema, input);
  const section = await loadSection(tenant, data.sectionId);
  assertClassTeacher(auth, section);
  const year = await resolveYear(tenant);
  const weekStart = mondayOf(data.week);
  if (weekStart > todayIST()) throw Errors.validation([{ path: 'week', message: 'Conduct cannot be rated for a week that has not started' }]);
  assertInYear(year, weekStart < year.startDate ? year.startDate : weekStart, 'week');
  const roster = new Map((await sectionRoster(tenant, year, section._id)).map((r) => [r.enrollmentId, r]));
  const bad = data.entries.findIndex((e) => !roster.has(e.enrollmentId));
  if (bad >= 0) throw Errors.validation([{ path: `entries.${bad}.enrollmentId`, message: 'This student is not in the section' }]);
  await tenant.models.ConductRating.bulkWrite(
    data.entries.map((e) => {
      const r = roster.get(e.enrollmentId);
      return {
        updateOne: {
          filter: { enrollmentId: r.enrollmentId, weekStart },
          update: { $set: { studies: e.studies, dress: e.dress, discipline: e.discipline, hygiene: e.hygiene, remarks: e.remarks || null, ratedBy: auth.userId, sectionId: r.sectionId }, $setOnInsert: { academicYearId: year._id, studentId: r.studentId } },
          upsert: true,
        },
      };
    }),
    { ordered: false }
  );
  await auditTenant(tenant, meta, { action: 'CONDUCT_RATED', actorId: auth.userId, actorRole: auth.role, entityType: 'Section', entityId: section._id, metadata: { weekStart, count: data.entries.length } });
  return getConduct(tenant, auth, { sectionId: data.sectionId, week: weekStart });
}
