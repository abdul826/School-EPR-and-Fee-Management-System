import { z } from 'zod';
import { Errors } from '../../lib/errors.js';
import { auditTenant } from '../../lib/audit.js';
import { OBJECT_ID_PATTERN, parseWith } from '../../lib/validate.js';
import { withTransaction } from '../../lib/transaction.js';
import { objectId } from '../../lib/fields.js';
import { generateTemporaryPassword, hashPassword, strongPasswordSchema } from '../../lib/password.js';
import { revokeAllUserSessions } from '../auth/auth.service.js';
import { resolveYear, unlinkParent } from '../students/students.service.js';

/**
 * Give Access (FR-005) with one parent login per guardian mobile number (Q-14, ADR-028).
 * Every provisioned password must be changed at first sign-in (Q-03).
 */

const classSchema = z
  .object({
    academicYearId: objectId.optional(),
    classId: objectId,
    sectionId: objectId,
    mode: z.enum(['SHARED', 'INDIVIDUAL']),
    password: strongPasswordSchema.optional(),
  })
  .refine((v) => v.mode !== 'SHARED' || v.password, { path: ['password'], message: 'Enter the common password for the class' });

const singleSchema = z.object({ password: strongPasswordSchema.optional() });

const studentName = (s) => [s.firstName, s.lastName].filter(Boolean).join(' ');

function audit(tenant, actor, meta, action, entityId, metadata) {
  return auditTenant(tenant, meta, { action, actorId: actor.userId, actorRole: actor.role, entityType: 'Student', entityId, metadata });
}

/**
 * Links each phone group of students to a PARENT login (creating or re-activating it).
 * `passwords` maps phone → `{ plain, temporary, hash }`, hashed before the transaction
 * so bcrypt work does not keep the transaction open.
 */
async function linkGroups(ctx, tenant, actor, groups, passwords, session) {
  const { User, Student } = tenant.models;
  const result = { created: 0, linked: 0, credentials: [], skipped: [], revokeUserIds: [] };

  for (const [phone, students] of groups) {
    const existing = await User.findOne({ phone, deletedAt: null }).session(session).lean();
    if (existing && existing.role !== 'PARENT') {
      for (const s of students) result.skipped.push({ studentId: String(s._id), name: studentName(s), reason: 'This mobile number already belongs to a staff or teacher login' });
      continue;
    }
    const ids = students.map((s) => s._id);
    let userId;
    if (existing?.isActive) {
      await User.updateOne({ _id: existing._id }, { $addToSet: { linkedStudentIds: { $each: ids } } }, { session });
      userId = existing._id;
      result.linked += students.length;
    } else {
      const { plain, temporary, hash: passwordHash } = passwords.get(phone);
      if (existing) {
        await User.updateOne(
          { _id: existing._id },
          {
            $set: { isActive: true, passwordHash, mustChangePassword: true, failedLogins: 0, passwordChangedAt: new Date(), fullName: students[0].guardian.name },
            $addToSet: { linkedStudentIds: { $each: ids } },
            $unset: { lockedUntil: 1 },
            $inc: { sessionVersion: 1 },
          },
          { session }
        );
        userId = existing._id;
      } else {
        const [user] = await User.create(
          [{ fullName: students[0].guardian.name, phone, role: 'PARENT', passwordHash, mustChangePassword: true, linkedStudentIds: ids, createdBy: actor.userId }],
          { session }
        );
        userId = user._id;
      }
      result.created += 1;
      result.linked += students.length;
      if (temporary) result.credentials.push({ phone, guardianName: students[0].guardian.name, students: students.map(studentName), temporaryPassword: plain });
    }
    await Student.updateMany({ _id: { $in: ids } }, { $set: { parentUserId: userId } }, { session });
  }
  return result;
}

function groupByPhone(students) {
  const groups = new Map();
  for (const s of students) {
    if (!groups.has(s.guardian.phone)) groups.set(s.guardian.phone, []);
    groups.get(s.guardian.phone).push(s);
  }
  return groups;
}

/** One hash for a shared password; a fresh temporary password per family otherwise. */
async function preparePasswords(ctx, groups, sharedPassword) {
  const cost = ctx.config.auth.bcryptCost;
  const passwords = new Map();
  if (sharedPassword) {
    const hash = await hashPassword(sharedPassword, cost);
    for (const phone of groups.keys()) passwords.set(phone, { plain: sharedPassword, temporary: false, hash });
    return passwords;
  }
  for (const phone of groups.keys()) {
    const plain = generateTemporaryPassword();
    passwords.set(phone, { plain, temporary: true, hash: await hashPassword(plain, cost) });
  }
  return passwords;
}

/** "Give class access": a common password for the whole section, or a generated one per family. */
export async function grantClassAccess(ctx, tenant, actor, input, meta) {
  const data = parseWith(classSchema, input);
  const year = await resolveYear(tenant, data.academicYearId);
  const section = await tenant.models.Section.findOne({ _id: data.sectionId, classId: data.classId }).lean();
  if (!section) throw Errors.validation([{ path: 'sectionId', message: 'Choose a section of this class' }]);

  const enrollments = await tenant.models.StudentEnrollment.find({ academicYearId: year._id, sectionId: section._id, status: 'ENROLLED' }, { studentId: 1 }).lean();
  const students = await tenant.models.Student.find({ _id: { $in: enrollments.map((e) => e.studentId) }, deletedAt: null, status: 'ACTIVE' }).lean();
  const pending = students.filter((s) => !s.parentUserId);
  const alreadyHadAccess = students.length - pending.length;

  const groups = groupByPhone(pending);
  const passwords = await preparePasswords(ctx, groups, data.mode === 'SHARED' ? data.password : null);
  const result = await withTransaction(ctx, (session) => linkGroups(ctx, tenant, actor, groups, passwords, session)).catch((err) => {
    if (err?.code === 11000) throw Errors.conflict('A login was created at the same time. Please try again.');
    throw err;
  });

  await audit(tenant, actor, meta, 'CLASS_ACCESS_GRANTED', undefined, {
    academicYear: year.name,
    sectionId: String(section._id),
    mode: data.mode,
    parentsCreated: result.created,
    studentsLinked: result.linked,
    skipped: result.skipped.length,
  });
  return { students: students.length, alreadyHadAccess, parentsCreated: result.created, studentsLinked: result.linked, skipped: result.skipped, credentials: result.credentials };
}

async function loadStudent(tenant, id) {
  if (!OBJECT_ID_PATTERN.test(String(id))) throw Errors.notFound('Student not found');
  const student = await tenant.models.Student.findOne({ _id: id, deletedAt: null }).lean();
  if (!student) throw Errors.notFound('Student not found');
  return student;
}

/** Individual Give Access (one click on a student). Links to an existing parent login of the same mobile if there is one. */
export async function grantStudentAccess(ctx, tenant, actor, id, input, meta) {
  const { password } = parseWith(singleSchema, input);
  const student = await loadStudent(tenant, id);
  if (student.status !== 'ACTIVE') throw Errors.conflict('Only active students can be given access');
  if (student.parentUserId) throw Errors.conflict('This student already has a parent login');

  const groups = groupByPhone([student]);
  const passwords = await preparePasswords(ctx, groups, password ?? null);
  const result = await withTransaction(ctx, (session) => linkGroups(ctx, tenant, actor, groups, passwords, session));
  if (result.skipped.length) throw Errors.conflict(result.skipped[0].reason);

  await audit(tenant, actor, meta, 'STUDENT_ACCESS_GRANTED', student._id, { parentCreated: result.created === 1 });
  return {
    login: student.guardian.phone,
    linkedToExistingParent: result.created === 0,
    temporaryPassword: result.credentials[0]?.temporaryPassword ?? null,
  };
}

/** Removes this child from the parent login; the login is disabled when no children remain. */
export async function revokeStudentAccess(ctx, tenant, actor, id, meta) {
  const student = await loadStudent(tenant, id);
  if (!student.parentUserId) throw Errors.conflict('This student has no parent login');
  let deactivated = null;
  await withTransaction(ctx, async (session) => {
    deactivated = await unlinkParent(ctx, tenant, student, session);
  });
  if (deactivated) await revokeAllUserSessions(ctx, tenant, deactivated, 'NO_LINKED_STUDENTS');
  await audit(tenant, actor, meta, 'STUDENT_ACCESS_REVOKED', student._id, { parentDisabled: Boolean(deactivated) });
  return { parentDisabled: Boolean(deactivated) };
}

/** New temporary password for the parent login (shared by all siblings). */
export async function resetParentPassword(ctx, tenant, actor, id, meta) {
  const student = await loadStudent(tenant, id);
  if (!student.parentUserId) throw Errors.conflict('This student has no parent login');
  const temporaryPassword = generateTemporaryPassword();
  await tenant.models.User.updateOne(
    { _id: student.parentUserId, role: 'PARENT' },
    {
      $set: { passwordHash: await hashPassword(temporaryPassword, ctx.config.auth.bcryptCost), mustChangePassword: true, failedLogins: 0, passwordChangedAt: new Date() },
      $unset: { lockedUntil: 1 },
      $inc: { sessionVersion: 1 },
    }
  );
  await revokeAllUserSessions(ctx, tenant, student.parentUserId, 'PASSWORD_RESET');
  await audit(tenant, actor, meta, 'PARENT_PASSWORD_RESET', student._id, { parentUserId: String(student.parentUserId) });
  return { login: student.guardian.phone, temporaryPassword };
}
