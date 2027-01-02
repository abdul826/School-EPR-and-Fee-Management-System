import { Errors } from '../../lib/errors.js';
import { OBJECT_ID_PATTERN } from '../../lib/validate.js';

export const STAFF_ROLES = ['SCHOOL_SUPER_ADMIN', 'SCHOOL_ADMIN'];
export const isStaff = (auth) => STAFF_ROLES.includes(auth.role);

// ---------- dates (all dates are YYYY-MM-DD strings in school time) ----------

const asDate = (d) => new Date(`${d}T00:00:00Z`);
export const dayOfWeek = (d) => asDate(d).getUTCDay(); // 0 = Sunday
export const addDays = (d, n) => new Date(asDate(d).getTime() + n * 86_400_000).toISOString().slice(0, 10);
export const mondayOf = (d) => addDays(d, -((dayOfWeek(d) + 6) % 7));
export function daysOfMonth(month) {
  const [y, m] = month.split('-').map(Number);
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
}

export function assertInYear(year, date, path = 'date') {
  if (date < year.startDate || date > year.endDate) throw Errors.validation([{ path, message: `Choose a date inside the ${year.name} session` }]);
}

// ---------- teacher scope (roles matrix: teachers act only for their own sections / subjects) ----------

export async function loadSection(tenant, sectionId) {
  if (!OBJECT_ID_PATTERN.test(String(sectionId ?? ''))) throw Errors.validation([{ path: 'sectionId', message: 'Choose a section' }]);
  const section = await tenant.models.Section.findById(sectionId).lean();
  if (!section) throw Errors.notFound('Section not found');
  return section;
}

/** Class teachers run attendance and conduct for their own section; admins for every section. Others: "not found". */
export function assertClassTeacher(auth, section) {
  if (isStaff(auth)) return;
  if (auth.role === 'TEACHER' && auth.user.staffId && String(section.classTeacherId) === String(auth.user.staffId)) return;
  throw Errors.notFound('Section not found');
}

/** Marks and homework: the class teacher, or a teacher who teaches that subject in that section (timetable). */
export async function canTeach(tenant, auth, year, sectionId, subjectId) {
  if (isStaff(auth)) return true;
  if (auth.role !== 'TEACHER' || !auth.user.staffId) return false;
  const section = await tenant.models.Section.findById(sectionId, { classTeacherId: 1 }).lean();
  if (section && String(section.classTeacherId) === String(auth.user.staffId)) return true;
  return Boolean(await tenant.models.TimetableSlot.exists({ academicYearId: year._id, sectionId, subjectId, teacherId: auth.user.staffId }));
}

/** Every (section, subject) a teacher may act on in a year: class-teacher sections (all subjects) and timetable periods. */
export async function teachingScope(tenant, auth, year) {
  if (isStaff(auth)) return null;
  const staffId = auth.user.staffId;
  if (auth.role !== 'TEACHER' || !staffId) return { sections: new Set(), pairs: new Set() };
  const [own, slots] = await Promise.all([
    tenant.models.Section.find({ classTeacherId: staffId }, { _id: 1 }).lean(),
    tenant.models.TimetableSlot.find({ academicYearId: year._id, teacherId: staffId }, { sectionId: 1, subjectId: 1 }).lean(),
  ]);
  return { sections: new Set(own.map((s) => String(s._id))), pairs: new Set(slots.map((s) => `${s.sectionId}:${s.subjectId}`)) };
}

export const scopeAllows = (scope, sectionId, subjectId) => !scope || scope.sections.has(String(sectionId)) || scope.pairs.has(`${sectionId}:${subjectId}`);

/** Enrolled students of a section in a year, in roll-number order. */
export async function sectionRoster(tenant, year, sectionId) {
  const { StudentEnrollment, Student } = tenant.models;
  const enrollments = await StudentEnrollment.find({ academicYearId: year._id, sectionId, status: 'ENROLLED' }).lean();
  const students = await Student.find({ _id: { $in: enrollments.map((e) => e.studentId) }, deletedAt: null, status: 'ACTIVE' }, { firstName: 1, lastName: 1, admissionNo: 1, guardian: 1 }).lean();
  const byId = new Map(students.map((s) => [String(s._id), s]));
  return enrollments
    .filter((e) => byId.has(String(e.studentId)))
    .map((e) => {
      const s = byId.get(String(e.studentId));
      return { enrollmentId: String(e._id), studentId: String(s._id), rollNo: e.rollNo ?? null, name: [s.firstName, s.lastName].filter(Boolean).join(' '), admissionNo: s.admissionNo, fatherName: s.guardian?.fatherName ?? s.guardian?.name ?? null, classId: String(e.classId), sectionId: String(e.sectionId) };
    })
    .sort((a, b) => (a.rollNo ?? 1e9) - (b.rollNo ?? 1e9) || a.name.localeCompare(b.name));
}
