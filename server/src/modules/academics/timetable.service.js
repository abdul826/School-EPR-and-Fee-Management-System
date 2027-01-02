import { z } from 'zod';
import { AppError, Errors } from '../../lib/errors.js';
import { auditTenant } from '../../lib/audit.js';
import { isoDate, objectId, todayIST } from '../../lib/fields.js';
import { OBJECT_ID_PATTERN, parseWith } from '../../lib/validate.js';
import { resolveYear } from '../fees/generation.service.js';
import { assertInYear, dayOfWeek, isStaff, loadSection } from './scope.js';

export const PERIODS = 8;
export const DAYS = [1, 2, 3, 4, 5, 6]; // Monday … Saturday

// ---------- views ----------

async function names(tenant) {
  const [subjects, staff, classes, sections] = await Promise.all([
    tenant.models.Subject.find({}, { name: 1 }).lean(),
    tenant.models.Staff.find({}, { fullName: 1 }).lean(),
    tenant.models.SchoolClass.find({}, { name: 1 }).lean(),
    tenant.models.Section.find({}, { name: 1, classId: 1 }).lean(),
  ]);
  return {
    subject: new Map(subjects.map((s) => [String(s._id), s.name])),
    teacher: new Map(staff.map((s) => [String(s._id), s.fullName])),
    cls: new Map(classes.map((c) => [String(c._id), c.name])),
    section: new Map(sections.map((s) => [String(s._id), s.name])),
    classOfSection: new Map(sections.map((s) => [String(s._id), String(s.classId)])),
  };
}

const slotView = (s, n) => ({
  id: String(s._id),
  day: s.day,
  period: s.period,
  sectionId: String(s.sectionId),
  classId: String(s.classId),
  className: n.cls.get(String(s.classId)) ?? null,
  sectionName: n.section.get(String(s.sectionId)) ?? null,
  subjectId: String(s.subjectId),
  subjectName: n.subject.get(String(s.subjectId)) ?? null,
  teacherId: s.teacherId ? String(s.teacherId) : null,
  teacherName: s.teacherId ? (n.teacher.get(String(s.teacherId)) ?? null) : null,
});

// ---------- who may read ----------

/** A teacher reads the timetable of a section they are class teacher of or teach in, and their own timetable. */
async function assertCanReadSection(tenant, auth, year, section) {
  if (isStaff(auth)) return;
  const staffId = auth.user.staffId;
  if (auth.role === 'TEACHER' && staffId) {
    if (String(section.classTeacherId) === String(staffId)) return;
    if (await tenant.models.TimetableSlot.exists({ academicYearId: year._id, sectionId: section._id, teacherId: staffId })) return;
  }
  throw Errors.notFound('Section not found');
}

export async function sectionTimetable(tenant, auth, sectionId) {
  const year = await resolveYear(tenant);
  const section = await loadSection(tenant, sectionId);
  await assertCanReadSection(tenant, auth, year, section);
  const [slots, n] = await Promise.all([tenant.models.TimetableSlot.find({ academicYearId: year._id, sectionId: section._id }).lean(), names(tenant)]);
  return { sectionId: String(section._id), className: n.cls.get(String(section.classId)), sectionName: section.name, periods: PERIODS, days: DAYS, slots: slots.map((s) => slotView(s, n)) };
}

export async function teacherTimetable(tenant, auth, staffId) {
  if (!OBJECT_ID_PATTERN.test(String(staffId))) throw Errors.notFound('Teacher not found');
  if (!isStaff(auth) && String(auth.user.staffId) !== String(staffId)) throw Errors.notFound('Teacher not found');
  const year = await resolveYear(tenant);
  const staff = await tenant.models.Staff.findById(staffId, { fullName: 1 }).lean();
  if (!staff) throw Errors.notFound('Teacher not found');
  const today = todayIST();
  const [slots, covers, n] = await Promise.all([
    tenant.models.TimetableSlot.find({ academicYearId: year._id, teacherId: staffId }).lean(),
    tenant.models.Substitution.find({ substituteTeacherId: staffId, date: { $gte: today } }).sort({ date: 1, period: 1 }).limit(60).lean(),
    names(tenant),
  ]);
  return {
    teacherId: String(staff._id),
    teacherName: staff.fullName,
    periods: PERIODS,
    days: DAYS,
    slots: slots.map((s) => slotView(s, n)),
    covers: covers.map((c) => ({ id: String(c._id), date: c.date, period: c.period, className: n.cls.get(String(c.classId)) ?? null, sectionName: n.section.get(String(c.sectionId)) ?? null, subjectName: n.subject.get(String(c.subjectId)) ?? null, absentTeacherName: n.teacher.get(String(c.absentTeacherId)) ?? null })),
  };
}

// ---------- editing (office) ----------

const slotSchema = z.object({
  sectionId: objectId,
  day: z.number().int().min(1).max(6),
  period: z.number().int().min(1).max(PERIODS),
  subjectId: objectId,
  teacherId: objectId.nullable().optional(),
});

/** Who is teaching the same period elsewhere: the clash that must never be saved. */
async function findClash(tenant, yearId, { teacherId, day, period }, exceptSectionId) {
  if (!teacherId) return null;
  return tenant.models.TimetableSlot.findOne({ academicYearId: yearId, teacherId, day, period, sectionId: { $ne: exceptSectionId } }).lean();
}

export async function setSlot(tenant, actor, input, meta) {
  const data = parseWith(slotSchema, input);
  const year = await resolveYear(tenant);
  const section = await loadSection(tenant, data.sectionId);
  if (!(await tenant.models.Subject.exists({ _id: data.subjectId, isActive: true }))) throw Errors.validation([{ path: 'subjectId', message: 'Choose a subject' }]);
  if (data.teacherId && !(await tenant.models.Staff.exists({ _id: data.teacherId, staffType: 'TEACHING', isActive: true }))) throw Errors.validation([{ path: 'teacherId', message: 'Choose a teacher' }]);

  const n = await names(tenant);
  const clash = await findClash(tenant, year._id, data, section._id);
  if (clash) throw new AppError(409, 'TEACHER_CLASH', `${n.teacher.get(String(data.teacherId))} already teaches ${n.cls.get(String(clash.classId))} ${n.section.get(String(clash.sectionId))} in period ${data.period} on this day`, [{ path: 'teacherId', message: 'Teacher is busy in this period' }]);

  // Cover arranged for the old teacher or subject of this period no longer fits once it changes.
  const before = await tenant.models.TimetableSlot.findOne({ academicYearId: year._id, sectionId: section._id, day: data.day, period: data.period }).lean();
  const changed = before && (String(before.subjectId) !== data.subjectId || String(before.teacherId ?? '') !== String(data.teacherId ?? ''));
  let slot;
  try {
    slot = await tenant.models.TimetableSlot.findOneAndUpdate(
      { academicYearId: year._id, sectionId: section._id, day: data.day, period: data.period },
      { $set: { subjectId: data.subjectId, teacherId: data.teacherId ?? null, classId: section.classId } },
      { upsert: true, returnDocument: 'after' }
    ).lean();
  } catch (err) {
    // Two offices saving at the same moment: the unique index decides, the loser gets the same clear answer.
    if (err?.code === 11000) throw new AppError(409, 'TEACHER_CLASH', 'This teacher was just given another class in this period', [{ path: 'teacherId', message: 'Teacher is busy in this period' }]);
    throw err;
  }
  if (changed) await dropFutureCover(tenant, section._id, data.period, data.day);
  await auditTenant(tenant, meta, { action: 'TIMETABLE_SLOT_SET', actorId: actor.userId, actorRole: actor.role, entityType: 'Section', entityId: section._id, metadata: { day: data.day, period: data.period, subjectId: data.subjectId, teacherId: data.teacherId ?? null } });
  return slotView(slot, n);
}

/** Removes cover still to come for one period of one weekday of a section. */
async function dropFutureCover(tenant, sectionId, period, day) {
  const covers = await tenant.models.Substitution.find({ sectionId, period, date: { $gte: todayIST() } }, { date: 1 }).lean();
  const gone = covers.filter((c) => dayOfWeek(c.date) === day).map((c) => c._id);
  if (gone.length) await tenant.models.Substitution.deleteMany({ _id: { $in: gone } });
}

const clearSchema = z.object({ sectionId: objectId, day: z.coerce.number().int().min(1).max(6), period: z.coerce.number().int().min(1).max(PERIODS) });

export async function clearSlot(tenant, actor, query, meta) {
  const data = parseWith(clearSchema, query);
  const year = await resolveYear(tenant);
  const slot = await tenant.models.TimetableSlot.findOneAndDelete({ academicYearId: year._id, sectionId: data.sectionId, day: data.day, period: data.period }).lean();
  if (!slot) throw Errors.notFound('That period is already empty');
  // Cover arranged for a period that no longer exists is removed with it.
  await dropFutureCover(tenant, slot.sectionId, data.period, data.day);
  await auditTenant(tenant, meta, { action: 'TIMETABLE_SLOT_CLEARED', actorId: actor.userId, actorRole: actor.role, entityType: 'Section', entityId: slot.sectionId, metadata: { day: data.day, period: data.period } });
  return { deleted: true };
}

// ---------- free teachers & substitutions (FR-036) ----------

const dateQuery = z.object({ date: isoDate, teacherId: objectId.optional() });

async function busyOnDay(tenant, year, date) {
  const day = dayOfWeek(date);
  if (day === 0) throw Errors.validation([{ path: 'date', message: 'Sunday has no classes' }]);
  assertInYear(year, date);
  const [slots, subs, absent] = await Promise.all([
    tenant.models.TimetableSlot.find({ academicYearId: year._id, day }).lean(),
    tenant.models.Substitution.find({ date }).lean(),
    tenant.models.StaffAttendance.find({ date, status: { $in: ['ABSENT', 'LEAVE'] } }, { staffId: 1 }).lean(),
  ]);
  return { day, slots, subs, absent: new Set(absent.map((a) => String(a.staffId))) };
}

function freeTeachers(teachers, ctx, period, exceptId) {
  const busy = new Set([...ctx.slots.filter((s) => s.period === period && s.teacherId).map((s) => String(s.teacherId)), ...ctx.subs.filter((s) => s.period === period).map((s) => String(s.substituteTeacherId))]);
  return teachers.filter((t) => String(t._id) !== String(exceptId) && !busy.has(String(t._id)) && !ctx.absent.has(String(t._id)));
}

/** The cover plan for one day: the absent teacher's periods, what is already arranged, and who is free in each. */
export async function coverPlan(tenant, query) {
  const f = parseWith(dateQuery, query);
  const year = await resolveYear(tenant);
  const ctx = await busyOnDay(tenant, year, f.date);
  const [teachers, n] = await Promise.all([tenant.models.Staff.find({ staffType: 'TEACHING', isActive: true }, { fullName: 1 }).sort({ fullName: 1 }).lean(), names(tenant)]);
  const absentIds = f.teacherId ? new Set([f.teacherId]) : ctx.absent;
  const periods = [];
  for (let period = 1; period <= PERIODS; period += 1) {
    const free = freeTeachers(teachers, ctx, period, null);
    periods.push({
      period,
      freeTeachers: free.map((t) => ({ teacherId: String(t._id), name: t.fullName })),
      freeCount: free.length,
      needs: ctx.slots
        .filter((s) => s.period === period && s.teacherId && absentIds.has(String(s.teacherId)))
        .map((s) => {
          const cover = ctx.subs.find((x) => String(x.sectionId) === String(s.sectionId) && x.period === period);
          return { ...slotView(s, n), absentTeacherName: n.teacher.get(String(s.teacherId)), substitution: cover ? { id: String(cover._id), substituteTeacherId: String(cover.substituteTeacherId), substituteName: n.teacher.get(String(cover.substituteTeacherId)) } : null };
        }),
    });
  }
  return { date: f.date, day: ctx.day, absentTeacherIds: [...absentIds], periods };
}

const coverSchema = z.object({ date: isoDate, period: z.number().int().min(1).max(PERIODS), sectionId: objectId, substituteTeacherId: objectId });

export async function assignCover(tenant, actor, input, meta) {
  const data = parseWith(coverSchema, input);
  const year = await resolveYear(tenant);
  if (data.date < todayIST()) throw Errors.validation([{ path: 'date', message: 'Cover cannot be arranged for a day that has passed' }]);
  const ctx = await busyOnDay(tenant, year, data.date);
  const slot = ctx.slots.find((s) => String(s.sectionId) === data.sectionId && s.period === data.period);
  if (!slot?.teacherId) throw Errors.validation([{ path: 'period', message: 'No teacher is timetabled for this class in that period' }]);
  const substitute = await tenant.models.Staff.findOne({ _id: data.substituteTeacherId, staffType: 'TEACHING', isActive: true }, { fullName: 1 }).lean();
  if (!substitute) throw Errors.validation([{ path: 'substituteTeacherId', message: 'Choose a teacher' }]);
  if (String(slot.teacherId) === data.substituteTeacherId) throw Errors.validation([{ path: 'substituteTeacherId', message: 'The absent teacher cannot cover their own period' }]);
  const free = freeTeachers([substitute], ctx, data.period, null);
  if (!free.length) throw new AppError(409, 'TEACHER_NOT_FREE', `${substitute.fullName} is not free in period ${data.period} on this day`);
  if (ctx.subs.some((s) => String(s.sectionId) === data.sectionId && s.period === data.period)) throw Errors.conflict('Cover is already arranged for this period. Remove it first.');
  let cover;
  try {
    cover = await tenant.models.Substitution.create({ academicYearId: year._id, date: data.date, period: data.period, sectionId: slot.sectionId, classId: slot.classId, subjectId: slot.subjectId, absentTeacherId: slot.teacherId, substituteTeacherId: data.substituteTeacherId, assignedBy: actor.userId });
  } catch (err) {
    if (err?.code === 11000) throw new AppError(409, 'TEACHER_NOT_FREE', 'That teacher or period was just given other cover');
    throw err;
  }
  await auditTenant(tenant, meta, { action: 'COVER_ASSIGNED', actorId: actor.userId, actorRole: actor.role, entityType: 'Substitution', entityId: cover._id, metadata: { date: data.date, period: data.period, sectionId: data.sectionId, absentTeacherId: String(slot.teacherId), substituteTeacherId: data.substituteTeacherId } });
  return { id: String(cover._id), date: data.date, period: data.period, sectionId: data.sectionId, substituteTeacherId: data.substituteTeacherId };
}

export async function removeCover(tenant, actor, id, meta) {
  if (!OBJECT_ID_PATTERN.test(String(id))) throw Errors.notFound('Cover not found');
  const cover = await tenant.models.Substitution.findOneAndDelete({ _id: id, date: { $gte: todayIST() } }).lean();
  if (!cover) throw Errors.notFound('Cover not found');
  await auditTenant(tenant, meta, { action: 'COVER_REMOVED', actorId: actor.userId, actorRole: actor.role, entityType: 'Substitution', entityId: cover._id, metadata: { date: cover.date, period: cover.period } });
  return { deleted: true };
}
