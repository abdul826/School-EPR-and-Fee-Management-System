import { z } from 'zod';
import { AppError, Errors } from '../../lib/errors.js';
import { auditTenant } from '../../lib/audit.js';
import { isoDate, objectId, todayIST } from '../../lib/fields.js';
import { OBJECT_ID_PATTERN, parseWith } from '../../lib/validate.js';
import { resolveYear } from '../fees/generation.service.js';
import { tablePdf } from '../reports/tablePdf.js';
import { addDays, assertClassTeacher, assertInYear, daysOfMonth, dayOfWeek, isStaff, loadSection, sectionRoster } from './scope.js';

/** Teachers may correct their section's attendance for this many days back; admins for the whole session. */
export const TEACHER_EDIT_DAYS = 7;
const MONTH = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Choose a month (YYYY-MM)');

// ---------- holidays ----------

const holidaySchema = z
  .object({
    title: z.string().trim().min(2, 'Enter a name for the holiday').max(100),
    startDate: isoDate,
    endDate: isoDate.optional(),
    classIds: z.array(objectId).max(50).default([]),
  })
  .transform((v) => ({ ...v, endDate: v.endDate ?? v.startDate }))
  .refine((v) => v.endDate >= v.startDate, { path: ['endDate'], message: 'The last day cannot be before the first day' })
  .refine((v) => addDays(v.startDate, 62) >= v.endDate, { path: ['endDate'], message: 'A holiday can be at most 2 months long' });

const holidayView = (h) => ({ id: String(h._id), title: h.title, startDate: h.startDate, endDate: h.endDate, classIds: (h.classIds ?? []).map(String), wholeSchool: !h.classIds?.length });

export async function listHolidays(tenant, query = {}) {
  const year = await resolveYear(tenant);
  const from = /^\d{4}-\d{2}-\d{2}$/.test(query.from ?? '') ? query.from : year.startDate;
  const to = /^\d{4}-\d{2}-\d{2}$/.test(query.to ?? '') ? query.to : year.endDate;
  const rows = await tenant.models.Holiday.find({ startDate: { $lte: to }, endDate: { $gte: from } }).sort({ startDate: 1 }).lean();
  return rows.map(holidayView);
}

export async function createHoliday(tenant, actor, input, meta) {
  const data = parseWith(holidaySchema, input);
  const year = await resolveYear(tenant);
  assertInYear(year, data.startDate, 'startDate');
  assertInYear(year, data.endDate, 'endDate');
  if (data.classIds.length && (await tenant.models.SchoolClass.countDocuments({ _id: { $in: data.classIds } })) !== new Set(data.classIds).size) {
    throw Errors.validation([{ path: 'classIds', message: 'Choose classes of this school' }]);
  }
  // A holiday cannot silently hide attendance that was already taken on those days.
  const taken = await tenant.models.StudentAttendance.countDocuments({
    date: { $gte: data.startDate, $lte: data.endDate },
    ...(data.classIds.length ? { classId: { $in: data.classIds } } : {}),
  });
  if (taken) throw new AppError(409, 'ATTENDANCE_EXISTS', `Attendance was already taken on these days (${taken} entries). Choose other days.`);
  const holiday = await tenant.models.Holiday.create({ ...data, academicYearId: year._id, createdBy: actor.userId });
  await auditTenant(tenant, meta, { action: 'HOLIDAY_ADDED', actorId: actor.userId, actorRole: actor.role, entityType: 'Holiday', entityId: holiday._id, metadata: { title: data.title, startDate: data.startDate, endDate: data.endDate } });
  return holidayView(holiday.toObject());
}

export async function deleteHoliday(tenant, actor, id, meta) {
  if (!OBJECT_ID_PATTERN.test(String(id))) throw Errors.notFound('Holiday not found');
  const holiday = await tenant.models.Holiday.findOneAndDelete({ _id: id });
  if (!holiday) throw Errors.notFound('Holiday not found');
  await auditTenant(tenant, meta, { action: 'HOLIDAY_REMOVED', actorId: actor.userId, actorRole: actor.role, entityType: 'Holiday', entityId: holiday._id, metadata: { title: holiday.title, startDate: holiday.startDate } });
  return { deleted: true };
}

/** Why there is no attendance on a day for a class (Sunday or a holiday), or null when it is a school day. */
export async function closedReason(tenant, date, classId) {
  if (dayOfWeek(date) === 0) return { kind: 'SUNDAY', title: 'Sunday' };
  const holiday = await tenant.models.Holiday.findOne({ startDate: { $lte: date }, endDate: { $gte: date }, $or: [{ classIds: { $size: 0 } }, ...(classId ? [{ classIds: classId }] : [])] }).lean();
  return holiday ? { kind: 'HOLIDAY', title: holiday.title } : null;
}

function assertEditable(auth, year, date, closed) {
  const today = todayIST();
  assertInYear(year, date);
  if (date > today) throw Errors.validation([{ path: 'date', message: 'Attendance cannot be taken for a future date' }]);
  if (closed) throw new AppError(409, 'NO_ATTENDANCE_DAY', `No attendance on this day: ${closed.title}`);
  if (!isStaff(auth) && date < addDays(today, -TEACHER_EDIT_DAYS)) throw new AppError(403, 'EDIT_WINDOW_CLOSED', `Teachers can change attendance only for the last ${TEACHER_EDIT_DAYS} days. Ask the school office.`);
}

// ---------- student attendance ----------

const rosterSchema = z.object({ sectionId: objectId, date: isoDate.optional() });

/** The roll call of a section for a day: each enrolled student with today's mark, and whether the day is closed. */
export async function getRoster(tenant, auth, query) {
  const f = parseWith(rosterSchema, query);
  const date = f.date ?? todayIST();
  const section = await loadSection(tenant, f.sectionId);
  assertClassTeacher(auth, section);
  const year = await resolveYear(tenant);
  assertInYear(year, date);
  const [roster, closed] = await Promise.all([sectionRoster(tenant, year, section._id), closedReason(tenant, date, section.classId)]);
  // Marks belong to the ENROLLMENT: they are read by the section's current roster, so a student who changed section keeps their history.
  const marks = await tenant.models.StudentAttendance.find({ enrollmentId: { $in: roster.map((r) => r.enrollmentId) }, date }).lean();
  const statusOf = new Map(marks.map((m) => [String(m.enrollmentId), m.status]));
  const students = roster.map((r) => ({ ...r, status: statusOf.get(r.enrollmentId) ?? null }));
  const today = todayIST();
  return {
    date,
    sectionId: String(section._id),
    closed,
    editable: !closed && date <= today && (isStaff(auth) || date >= addDays(today, -TEACHER_EDIT_DAYS)),
    taken: marks.length > 0,
    counts: { total: students.length, present: students.filter((s) => s.status === 'PRESENT').length, absent: students.filter((s) => s.status === 'ABSENT').length },
    students,
  };
}

const markSchema = z
  .object({
    sectionId: objectId,
    date: isoDate,
    allPresent: z.boolean().optional(),
    entries: z.array(z.object({ enrollmentId: objectId, status: z.enum(['PRESENT', 'ABSENT']) })).max(300).default([]),
  })
  .refine((v) => v.allPresent || v.entries.length, { path: ['entries'], message: 'Mark at least one student' });

/** Saves a roll call. "Mark all present" fills everyone who is not in `entries` as present. */
export async function markAttendance(tenant, auth, input, meta) {
  const data = parseWith(markSchema, input);
  const section = await loadSection(tenant, data.sectionId);
  assertClassTeacher(auth, section);
  const year = await resolveYear(tenant);
  assertEditable(auth, year, data.date, await closedReason(tenant, data.date, section.classId));

  const roster = await sectionRoster(tenant, year, section._id);
  const byEnrollment = new Map(roster.map((r) => [r.enrollmentId, r]));
  const chosen = new Map();
  for (const e of data.entries) {
    if (!byEnrollment.has(e.enrollmentId)) throw Errors.validation([{ path: 'entries', message: 'A student is not enrolled in this section' }]);
    chosen.set(e.enrollmentId, e.status);
  }
  if (data.allPresent) for (const r of roster) if (!chosen.has(r.enrollmentId)) chosen.set(r.enrollmentId, 'PRESENT');

  const ops = [...chosen].map(([enrollmentId, status]) => {
    const r = byEnrollment.get(enrollmentId);
    return {
      updateOne: {
        filter: { enrollmentId: r.enrollmentId, date: data.date },
        update: { $set: { status, markedBy: auth.userId, classId: r.classId, sectionId: r.sectionId }, $setOnInsert: { academicYearId: year._id, studentId: r.studentId } },
        upsert: true,
      },
    };
  });
  if (ops.length) await tenant.models.StudentAttendance.bulkWrite(ops, { ordered: false });
  await auditTenant(tenant, meta, { action: 'ATTENDANCE_MARKED', actorId: auth.userId, actorRole: auth.role, entityType: 'Section', entityId: section._id, metadata: { date: data.date, count: ops.length, absent: [...chosen.values()].filter((s) => s === 'ABSENT').length } });
  return getRoster(tenant, auth, { sectionId: data.sectionId, date: data.date });
}

const monthSchema = z.object({ sectionId: objectId, month: MONTH });

/** A month of a section: each student's P/A per day with totals (the attendance register). */
export async function monthlyRegister(tenant, auth, query) {
  const f = parseWith(monthSchema, query);
  const section = await loadSection(tenant, f.sectionId);
  assertClassTeacher(auth, section);
  const year = await resolveYear(tenant);
  const days = daysOfMonth(f.month).filter((d) => d >= year.startDate && d <= year.endDate);
  if (!days.length) throw Errors.validation([{ path: 'month', message: `Choose a month inside the ${year.name} session` }]);
  const roster = await sectionRoster(tenant, year, section._id);
  const [marks, holidays] = await Promise.all([
    tenant.models.StudentAttendance.find({ enrollmentId: { $in: roster.map((r) => r.enrollmentId) }, date: { $gte: days[0], $lte: days.at(-1) } }).lean(),
    tenant.models.Holiday.find({ startDate: { $lte: days.at(-1) }, endDate: { $gte: days[0] }, $or: [{ classIds: { $size: 0 } }, { classIds: section.classId }] }).lean(),
  ]);
  const closed = new Map();
  for (const d of days) {
    if (dayOfWeek(d) === 0) closed.set(d, 'S');
    else if (holidays.some((h) => h.startDate <= d && h.endDate >= d)) closed.set(d, 'H');
  }
  const mark = new Map(marks.map((m) => [`${m.enrollmentId}:${m.date}`, m.status === 'PRESENT' ? 'P' : 'A']));
  const students = roster.map((r) => {
    const cells = days.map((d) => closed.get(d) ?? mark.get(`${r.enrollmentId}:${d}`) ?? '');
    const present = cells.filter((c) => c === 'P').length;
    const absent = cells.filter((c) => c === 'A').length;
    return { ...r, cells, present, absent, percent: present + absent ? Math.round((present / (present + absent)) * 1000) / 10 : null };
  });
  const [cls] = await Promise.all([tenant.models.SchoolClass.findById(section.classId, { name: 1 }).lean()]);
  return { month: f.month, className: cls?.name ?? null, sectionName: section.name, days, closedDays: Object.fromEntries(closed), workingDays: days.filter((d) => !closed.has(d)).length, students };
}

export async function registerPdf(tenant, auth, query) {
  const reg = await monthlyRegister(tenant, auth, query);
  const dayWidth = Math.floor(560 / reg.days.length);
  return tablePdf({
    title: `Attendance register - ${reg.className} ${reg.sectionName}`,
    subtitle: `${reg.month} - working days ${reg.workingDays} - P present, A absent, S Sunday, H holiday`,
    columns: [
      { key: 'roll', label: 'Roll', width: 26 },
      { key: 'name', label: 'Student', width: 110 },
      ...reg.days.map((d) => ({ key: d, label: String(Number(d.slice(8))), width: dayWidth, align: 'center' })),
      { key: 'p', label: 'P', width: 24, align: 'right' },
      { key: 'a', label: 'A', width: 24, align: 'right' },
      { key: 'pct', label: '%', width: 32, align: 'right' },
    ],
    rows: reg.students.map((s) => ({ roll: s.rollNo ?? '', name: s.name, ...Object.fromEntries(reg.days.map((d, i) => [d, s.cells[i]])), p: s.present, a: s.absent, pct: s.percent ?? '' })),
  });
}

/** One student's attendance in a month (parent / student portal). */
export async function studentMonth(tenant, studentId, month) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month ?? '')) throw Errors.validation([{ path: 'month', message: 'Choose a month (YYYY-MM)' }]);
  const days = daysOfMonth(month);
  const marks = await tenant.models.StudentAttendance.find({ studentId, date: { $gte: days[0], $lte: days.at(-1) } }, { date: 1, status: 1 }).sort({ date: 1 }).lean();
  const present = marks.filter((m) => m.status === 'PRESENT').length;
  return { month, days: marks.map((m) => ({ date: m.date, status: m.status })), present, absent: marks.length - present, percent: marks.length ? Math.round((present / marks.length) * 1000) / 10 : null };
}

// ---------- staff attendance (school admins) ----------

export async function getStaffAttendance(tenant, query) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(query.date ?? '') ? query.date : todayIST();
  const [staff, marks, closed] = await Promise.all([
    tenant.models.Staff.find({ isActive: true }, { fullName: 1, employeeCode: 1, staffType: 1, designation: 1 }).sort({ staffType: 1, fullName: 1 }).lean(),
    tenant.models.StaffAttendance.find({ date }).lean(),
    closedReason(tenant, date, null),
  ]);
  const statusOf = new Map(marks.map((m) => [String(m.staffId), m.status]));
  return { date, closed, staff: staff.map((s) => ({ staffId: String(s._id), name: s.fullName, employeeCode: s.employeeCode, staffType: s.staffType, designation: s.designation ?? null, status: statusOf.get(String(s._id)) ?? null })) };
}

const staffMarkSchema = z.object({
  date: isoDate,
  allPresent: z.boolean().optional(),
  entries: z.array(z.object({ staffId: objectId, status: z.enum(['PRESENT', 'ABSENT', 'LEAVE']) })).max(500).default([]),
});

export async function markStaffAttendance(tenant, auth, input, meta) {
  const data = parseWith(staffMarkSchema, input);
  const year = await resolveYear(tenant);
  assertEditable(auth, year, data.date, await closedReason(tenant, data.date, null));
  const staff = await tenant.models.Staff.find({ isActive: true }, { _id: 1 }).lean();
  const known = new Set(staff.map((s) => String(s._id)));
  const chosen = new Map();
  for (const e of data.entries) {
    if (!known.has(e.staffId)) throw Errors.validation([{ path: 'entries', message: 'Unknown staff member' }]);
    chosen.set(e.staffId, e.status);
  }
  if (data.allPresent) for (const id of known) if (!chosen.has(id)) chosen.set(id, 'PRESENT');
  if (!chosen.size) throw Errors.validation([{ path: 'entries', message: 'Mark at least one person' }]);
  await tenant.models.StaffAttendance.bulkWrite(
    [...chosen].map(([staffId, status]) => ({ updateOne: { filter: { staffId, date: data.date }, update: { $set: { status, markedBy: auth.userId } }, upsert: true } })),
    { ordered: false }
  );
  await auditTenant(tenant, meta, { action: 'STAFF_ATTENDANCE_MARKED', actorId: auth.userId, actorRole: auth.role, entityType: 'StaffAttendance', metadata: { date: data.date, count: chosen.size } });
  return getStaffAttendance(tenant, { date: data.date });
}
