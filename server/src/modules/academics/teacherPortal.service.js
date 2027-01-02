import { Errors } from '../../lib/errors.js';
import { resolveYear } from '../fees/generation.service.js';

/**
 * What a teacher's portal needs in one call: the sections they are class teacher of (all subjects) and the sections and
 * subjects they teach through the timetable, so the portal can offer only what the server will allow.
 */
export async function teacherOverview(tenant, auth) {
  const staffId = auth.user.staffId;
  if (!staffId) throw Errors.notFound('This login is not linked to a teacher record');
  const year = await resolveYear(tenant);
  const [mine, slots, classes, sections, subjects, staff] = await Promise.all([
    tenant.models.Section.find({ classTeacherId: staffId, isActive: true }, { _id: 1 }).lean(),
    tenant.models.TimetableSlot.find({ academicYearId: year._id, teacherId: staffId }, { sectionId: 1, subjectId: 1 }).lean(),
    tenant.models.SchoolClass.find({}, { name: 1, order: 1 }).lean(),
    tenant.models.Section.find({ isActive: true }, { name: 1, classId: 1 }).lean(),
    tenant.models.Subject.find({ isActive: true }, { name: 1 }).sort({ name: 1 }).lean(),
    tenant.models.Staff.findById(staffId, { fullName: 1 }).lean(),
  ]);
  const classTeacher = new Set(mine.map((s) => String(s._id)));
  const taught = new Map();
  for (const s of slots) taught.set(String(s.sectionId), new Set([...(taught.get(String(s.sectionId)) ?? []), String(s.subjectId)]));
  const className = new Map(classes.map((c) => [String(c._id), c]));
  const list = sections
    .filter((s) => classTeacher.has(String(s._id)) || taught.has(String(s._id)))
    .map((s) => {
      const cls = className.get(String(s.classId));
      const isClassTeacher = classTeacher.has(String(s._id));
      const allowed = isClassTeacher ? subjects : subjects.filter((x) => taught.get(String(s._id))?.has(String(x._id)));
      return { sectionId: String(s._id), classId: String(s.classId), label: `${cls?.name ?? ''} – ${s.name}`, order: cls?.order ?? 0, isClassTeacher, subjects: allowed.map((x) => ({ id: String(x._id), name: x.name })) };
    })
    .sort((a, b) => a.order - b.order || a.label.localeCompare(b.label))
    .map(({ order, ...rest }) => rest);
  return { staffId: String(staffId), name: staff?.fullName ?? auth.user.fullName, sections: list };
}
