import { z } from 'zod';
import { AppError, Errors } from '../../lib/errors.js';
import { auditTenant } from '../../lib/audit.js';
import { OBJECT_ID_PATTERN, parseWith } from '../../lib/validate.js';
import { keyOf, optionalText } from '../../lib/fields.js';
import { assertCanView } from './students.service.js';

const studentName = (s) => [s.firstName, s.lastName].filter(Boolean).join(' ');
const reasonSchema = z.object({ reason: z.string().trim().min(3, 'Enter a reason').max(300) });
const restoreSchema = z.object({ admissionNo: optionalText(30) });
const resolveSchema = z.object({ note: z.string().trim().min(3, 'Enter what was done').max(500) });

function audit(tenant, actor, meta, action, entityId, metadata, reason) {
  return auditTenant(tenant, meta, { action, actorId: actor.userId, actorRole: actor.role, entityType: 'Student', entityId, metadata, reason });
}

function validId(id) {
  if (!OBJECT_ID_PATTERN.test(String(id))) throw Errors.notFound('Student not found');
}

/** Delete = move to the Recycle Bin (FR-012). Nothing is erased; history and certificates stay. */
export async function moveToRecycleBin(tenant, actor, id, input, meta) {
  const { reason } = parseWith(reasonSchema, input);
  validId(id);
  const student = await tenant.models.Student.findOneAndUpdate(
    { _id: id, deletedAt: null },
    { $set: { deletedAt: new Date(), deletedBy: actor.userId, deleteReason: reason } },
    { returnDocument: 'before' }
  ).lean();
  if (!student) throw Errors.notFound('Student not found');
  await audit(tenant, actor, meta, 'STUDENT_DELETED', student._id, { admissionNo: student.admissionNo }, reason);
  return { id: String(student._id), deleted: true };
}

export async function listRecycleBin(tenant) {
  const { Student, User } = tenant.models;
  const deleted = await Student.find({ deletedAt: { $ne: null } }).sort({ deletedAt: -1 }).limit(500).lean();
  const keys = deleted.map((s) => s.admissionNoKey);
  const active = new Set((await Student.find({ admissionNoKey: { $in: keys }, deletedAt: null }, { admissionNoKey: 1 }).lean()).map((s) => s.admissionNoKey));
  const users = new Map((await User.find({ _id: { $in: deleted.map((s) => s.deletedBy).filter(Boolean) } }, { fullName: 1 }).lean()).map((u) => [String(u._id), u.fullName]));
  return deleted.map((s) => ({
    id: String(s._id),
    admissionNo: s.admissionNo,
    fullName: studentName(s),
    status: s.status,
    deletedAt: s.deletedAt,
    deletedBy: users.get(String(s.deletedBy)) ?? null,
    deleteReason: s.deleteReason ?? null,
    admissionNoInUse: active.has(s.admissionNoKey),
  }));
}

/** Restore (SCHOOL_SUPER_ADMIN). If the admission number was reused meanwhile, a new one must be given (M-15). */
export async function restoreFromRecycleBin(tenant, actor, id, input, meta) {
  const { admissionNo } = parseWith(restoreSchema, input);
  validId(id);
  const { Student } = tenant.models;
  const student = await Student.findOne({ _id: id, deletedAt: { $ne: null } }).lean();
  if (!student) throw Errors.notFound('Student not found in the recycle bin');

  const key = admissionNo ? keyOf(admissionNo) : student.admissionNoKey;
  const clash = await Student.findOne({ admissionNoKey: key, deletedAt: null }).lean();
  if (clash) {
    throw new AppError(409, 'ADMISSION_NO_CONFLICT', `Admission number ${admissionNo ?? student.admissionNo} is now used by ${studentName(clash)}. Restore with a new admission number.`);
  }
  const $set = { deletedAt: null };
  if (admissionNo) Object.assign($set, { admissionNo, admissionNoKey: key });
  try {
    const restored = await Student.updateOne({ _id: student._id, deletedAt: { $ne: null } }, { $set, $unset: { deletedBy: 1, deleteReason: 1 } });
    if (restored.modifiedCount !== 1) throw Errors.conflict('The student was restored at the same time');
  } catch (err) {
    if (err?.code === 11000) throw new AppError(409, 'ADMISSION_NO_CONFLICT', 'That admission number was taken at the same time. Choose another.');
    throw err;
  }
  await audit(tenant, actor, meta, 'STUDENT_RESTORED', student._id, { admissionNo: admissionNo ?? student.admissionNo, ...(admissionNo ? { previousAdmissionNo: student.admissionNo } : {}) });
  return { id: String(student._id), admissionNo: admissionNo ?? student.admissionNo };
}

/** Report to Office (teacher flag, FR-008 in the demo): teachers only for students of their own section. */
export async function reportToOffice(tenant, auth, id, input, meta) {
  const { reason } = parseWith(reasonSchema, input);
  validId(id);
  const student = await tenant.models.Student.findOne({ _id: id, deletedAt: null }).lean();
  if (!student) throw Errors.notFound('Student not found');
  await assertCanView(tenant, auth, student);
  if (student.teacherReport?.isFlagged) throw Errors.conflict('This student is already reported to the office');
  await tenant.models.Student.updateOne(
    { _id: student._id },
    { $set: { teacherReport: { isFlagged: true, reason, reportedBy: auth.userId, reportedAt: new Date() } } }
  );
  await audit(tenant, auth, meta, 'STUDENT_REPORTED', student._id, {}, reason);
  return { isFlagged: true, reason };
}

export async function resolveReport(tenant, actor, id, input, meta) {
  const { note } = parseWith(resolveSchema, input);
  validId(id);
  const student = await tenant.models.Student.findOne({ _id: id, deletedAt: null }).lean();
  if (!student) throw Errors.notFound('Student not found');
  if (!student.teacherReport?.isFlagged) throw Errors.conflict('There is no open report for this student');
  await tenant.models.Student.updateOne(
    { _id: student._id },
    { $set: { 'teacherReport.isFlagged': false, 'teacherReport.resolvedBy': actor.userId, 'teacherReport.resolvedAt': new Date(), 'teacherReport.resolutionNote': note } }
  );
  await audit(tenant, actor, meta, 'STUDENT_REPORT_RESOLVED', student._id, { reportReason: student.teacherReport.reason }, note);
  return { isFlagged: false };
}
