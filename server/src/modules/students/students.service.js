import mongoose from 'mongoose';
import { z } from 'zod';
import { AppError, Errors } from '../../lib/errors.js';
import { auditTenant } from '../../lib/audit.js';
import { OBJECT_ID_PATTERN, parseWith } from '../../lib/validate.js';
import { withTransaction } from '../../lib/transaction.js';
import {
  escapeRegex,
  indianMobile,
  isoDate,
  keyOf,
  objectId,
  optionalEmail,
  optionalIsoDate,
  optionalPaise,
  optionalText,
  requiredText,
  todayIST,
} from '../../lib/fields.js';
import { nextSequence } from '../../db/tenant/models/Counter.js';
import { CATEGORIES, STUDENT_STATUSES } from '../../db/tenant/models/Student.js';
import { revokeAllUserSessions } from '../auth/auth.service.js';

const { ObjectId } = mongoose.Types;
const oid = (v) => new ObjectId(String(v));
const isDuplicate = (err) => err?.code === 11000;
export const STAFF_ROLES = Object.freeze(['SCHOOL_SUPER_ADMIN', 'SCHOOL_ADMIN']);

// ---------- schemas ----------

const optionalCategory = z
  .union([z.literal(''), z.enum(CATEGORIES)])
  .nullish()
  .transform((v) => (v ? v : undefined));

const transportSchema = z
  .object({
    uses: z.boolean().default(false),
    modeId: objectId.nullish(),
    busId: objectId.nullish(),
    stoppageId: objectId.nullish(),
    monthlyFeePaise: optionalPaise,
  })
  .default({ uses: false });

const identityFields = {
  firstName: requiredText(60, 'Enter the first name'),
  lastName: optionalText(60),
  gender: z.enum(['MALE', 'FEMALE', 'OTHER'], { message: 'Choose a gender' }),
  dob: optionalIsoDate,
  category: optionalCategory,
  subCategory: optionalText(40),
  address: optionalText(300),
  guardian: z.object({
    name: requiredText(120, "Enter the parent / guardian's name"),
    fatherName: optionalText(120),
    motherName: optionalText(120),
    phone: indianMobile,
    email: optionalEmail,
  }),
  admissionDate: optionalIsoDate,
  transport: transportSchema,
  previousDuesPaise: optionalPaise,
  admissionNo: optionalText(30),
};

export const createStudentSchema = z.object({
  ...identityFields,
  academicYearId: objectId.optional(),
  classId: objectId,
  sectionId: objectId,
  rollNo: z.coerce.number().int().min(1).max(9999).nullish(),
});

const updateStudentSchema = z.object({
  ...identityFields,
  firstName: identityFields.firstName.optional(),
  gender: identityFields.gender.optional(),
  guardian: identityFields.guardian.partial().optional(),
  transport: transportSchema.optional(),
});

const enrollmentUpdateSchema = z.object({
  classId: objectId.optional(),
  sectionId: objectId.optional(),
  rollNo: z.coerce.number().int().min(1).max(9999).nullable().optional(),
});

const rollNumbersSchema = z.object({
  academicYearId: objectId.optional(),
  sectionId: objectId,
  orderBy: z.enum(['NAME', 'ADMISSION_NO']).default('NAME'),
});

const bool = z.enum(['true', 'false']).optional();
const listSchema = z.object({
  academicYearId: objectId.optional(),
  classId: objectId.optional(),
  sectionId: objectId.optional(),
  status: z.enum([...STUDENT_STATUSES, 'ALL']).default('ACTIVE'),
  q: z.string().trim().max(100).optional(),
  gender: z.enum(['MALE', 'FEMALE', 'OTHER']).optional(),
  category: z.enum(CATEGORIES).optional(),
  subCategory: z.string().trim().max(40).optional(),
  usesTransport: bool,
  busId: objectId.optional(),
  stoppageId: objectId.optional(),
  modeId: objectId.optional(),
  admission: z.enum(['NEW', 'OLD']).optional(),
  reported: bool,
  hasAccess: bool,
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(500).default(50),
});

// ---------- helpers ----------

function audit(tenant, actor, meta, action, entityId, metadata, reason) {
  return auditTenant(tenant, meta, { action, actorId: actor.userId, actorRole: actor.role, entityType: 'Student', entityId, metadata, reason });
}

export async function resolveYear(tenant, academicYearId) {
  const { AcademicYear } = tenant.models;
  const year = academicYearId ? await AcademicYear.findById(academicYearId).lean() : await AcademicYear.findOne({ isCurrent: true }).lean();
  if (!year) {
    throw academicYearId
      ? Errors.validation([{ path: 'academicYearId', message: 'Session not found' }])
      : new AppError(409, 'NO_CURRENT_SESSION', 'Set up the current academic session first (Settings → Academic setup)');
  }
  return year;
}

export async function resolveClassSection(tenant, classId, sectionId) {
  const [cls, section] = await Promise.all([
    tenant.models.SchoolClass.findOne({ _id: classId, isActive: true }).lean(),
    tenant.models.Section.findOne({ _id: sectionId, isActive: true }).lean(),
  ]);
  if (!cls) throw Errors.validation([{ path: 'classId', message: 'Choose an active class' }]);
  if (!section || String(section.classId) !== String(cls._id)) throw Errors.validation([{ path: 'sectionId', message: 'Choose an active section of this class' }]);
  return { cls, section };
}

/** Validates transport references; fills the monthly fee from the stoppage default when not given. */
async function normaliseTransport(tenant, transport) {
  if (!transport?.uses) return { uses: false };
  const { TransportMode, Bus, Stoppage } = tenant.models;
  const checks = [
    ['modeId', TransportMode],
    ['busId', Bus],
    ['stoppageId', Stoppage],
  ];
  const result = { uses: true };
  for (const [field, Model] of checks) {
    if (!transport[field]) continue;
    const doc = await Model.findOne({ _id: transport[field], isActive: true }).lean();
    if (!doc) throw Errors.validation([{ path: `transport.${field}`, message: 'Choose an active option' }]);
    result[field] = doc._id;
    if (field === 'stoppageId' && transport.monthlyFeePaise === undefined && doc.defaultMonthlyFeePaise !== undefined) {
      result.monthlyFeePaise = doc.defaultMonthlyFeePaise;
    }
  }
  if (transport.monthlyFeePaise !== undefined) result.monthlyFeePaise = transport.monthlyFeePaise;
  return result;
}

async function admissionPrefix(tenant) {
  const settings = await tenant.models.SchoolSettings.findOne({ singletonKey: 'settings' }).lean();
  const raw = settings?.academic?.admissionNoPrefix || settings?.branding?.shortCode || 'ADM';
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '') || 'ADM';
}

/** `DPS-2026-0001` (Q-13). Skips numbers already taken by manually entered admission numbers. */
export async function generateAdmissionNo(tenant, year, session) {
  const prefix = await admissionPrefix(tenant);
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const seq = await nextSequence(tenant, `admission-no:${year.startYear}`);
    const candidate = `${prefix}-${year.startYear}-${String(seq).padStart(4, '0')}`;
    // Read inside the caller's transaction so numbers inserted earlier in the same import are seen.
    if (!(await tenant.models.Student.exists({ admissionNoKey: keyOf(candidate), deletedAt: null }).session(session ?? null))) return candidate;
  }
  throw Errors.conflict('Could not generate a free admission number; enter one manually');
}

async function assertAdmissionNoFree(tenant, admissionNo, exceptId) {
  const clash = await tenant.models.Student.findOne({ admissionNoKey: keyOf(admissionNo), deletedAt: null, ...(exceptId ? { _id: { $ne: exceptId } } : {}) }).lean();
  if (clash) throw Errors.conflict(`Admission number ${admissionNo} is already used by ${clash.firstName} ${clash.lastName ?? ''}`.trim());
}

/** Sections whose class teacher is this teacher (teacher scope, roles matrix). */
export async function teacherSectionIds(tenant, auth) {
  if (auth.role !== 'TEACHER') return null;
  if (!auth.user.staffId) return [];
  const sections = await tenant.models.Section.find({ classTeacherId: auth.user.staffId }, { _id: 1 }).lean();
  return sections.map((s) => s._id);
}

function guardianView(g = {}) {
  return { name: g.name, fatherName: g.fatherName ?? null, motherName: g.motherName ?? null, phone: g.phone, email: g.email ?? null };
}

export function studentView(s, enrollment, extras = {}) {
  return {
    id: String(s._id),
    admissionNo: s.admissionNo,
    firstName: s.firstName,
    lastName: s.lastName ?? null,
    fullName: [s.firstName, s.lastName].filter(Boolean).join(' '),
    gender: s.gender,
    dob: s.dob ?? null,
    category: s.category ?? null,
    subCategory: s.subCategory ?? null,
    address: s.address ?? null,
    guardian: guardianView(s.guardian),
    admissionDate: s.admissionDate,
    admissionAcademicYearId: String(s.admissionAcademicYearId),
    transport: {
      uses: Boolean(s.transport?.uses),
      modeId: s.transport?.modeId ? String(s.transport.modeId) : null,
      busId: s.transport?.busId ? String(s.transport.busId) : null,
      stoppageId: s.transport?.stoppageId ? String(s.transport.stoppageId) : null,
      monthlyFeePaise: s.transport?.monthlyFeePaise ?? null,
    },
    previousDuesPaise: s.previousDuesPaise ?? 0,
    status: s.status,
    hasAccess: Boolean(s.parentUserId),
    leftInfo: s.leftInfo?.leftDate ? { leftDate: s.leftInfo.leftDate, reason: s.leftInfo.reason ?? null, tcCertificateId: s.leftInfo.tcCertificateId ? String(s.leftInfo.tcCertificateId) : null } : null,
    teacherReport: s.teacherReport?.isFlagged ? { isFlagged: true, reason: s.teacherReport.reason, reportedAt: s.teacherReport.reportedAt } : { isFlagged: false },
    enrollment: enrollment
      ? {
          id: String(enrollment._id),
          academicYearId: String(enrollment.academicYearId),
          classId: String(enrollment.classId),
          className: extras.className ?? null,
          sectionId: String(enrollment.sectionId),
          sectionName: extras.sectionName ?? null,
          rollNo: enrollment.rollNo ?? null,
          status: enrollment.status,
        }
      : null,
    isNewAdmission: enrollment ? String(enrollment.academicYearId) === String(s.admissionAcademicYearId) : null,
  };
}

async function loadStudent(tenant, id, { includeDeleted = false } = {}) {
  if (!OBJECT_ID_PATTERN.test(String(id))) throw Errors.notFound('Student not found');
  const student = await tenant.models.Student.findOne({ _id: id, ...(includeDeleted ? {} : { deletedAt: null }) }).lean();
  if (!student) throw Errors.notFound('Student not found');
  return student;
}

/** Teachers may only open students currently enrolled in their own sections. */
export async function assertCanView(tenant, auth, student) {
  const scope = await teacherSectionIds(tenant, auth);
  if (!scope) return;
  const enrollment = student.currentEnrollmentId ? await tenant.models.StudentEnrollment.findById(student.currentEnrollmentId).lean() : null;
  if (!enrollment || !scope.some((id) => String(id) === String(enrollment.sectionId))) throw Errors.notFound('Student not found');
}

/** Removes the parent link when a guardian phone changes (the parent login belongs to the old number). */
export async function unlinkParent(ctx, tenant, student, session) {
  if (!student.parentUserId) return;
  const { User, Student } = tenant.models;
  await Student.updateOne({ _id: student._id }, { $set: { parentUserId: null } }, { session });
  const parent = await User.findOneAndUpdate({ _id: student.parentUserId }, { $pull: { linkedStudentIds: student._id } }, { returnDocument: 'after', session }).lean();
  if (parent && parent.linkedStudentIds.length === 0 && parent.isActive) {
    await User.updateOne({ _id: parent._id }, { $set: { isActive: false }, $inc: { sessionVersion: 1 } }, { session });
    return parent._id;
  }
  return null;
}

// ---------- create ----------

/** Creates the student and the first enrollment in one transaction. Used by the form, admission conversion and import. */
export async function createStudentRecord(ctx, tenant, actor, data, { session, year, classSection, applicationId } = {}) {
  const { Student, StudentEnrollment } = tenant.models;
  const admissionNo = data.admissionNo ?? (await generateAdmissionNo(tenant, year, session));
  const [student] = await Student.create(
    [
      {
        admissionNo,
        admissionNoKey: keyOf(admissionNo),
        firstName: data.firstName,
        lastName: data.lastName,
        gender: data.gender,
        dob: data.dob,
        category: data.category,
        subCategory: data.subCategory,
        address: data.address,
        guardian: data.guardian,
        admissionDate: data.admissionDate ?? todayIST(),
        admissionAcademicYearId: year._id,
        admissionApplicationId: applicationId,
        transport: data.transport,
        previousDuesPaise: data.previousDuesPaise ?? 0,
        createdBy: actor.userId,
      },
    ],
    { session }
  );
  const [enrollment] = await StudentEnrollment.create(
    [{ studentId: student._id, academicYearId: year._id, classId: classSection.cls._id, sectionId: classSection.section._id, rollNo: data.rollNo ?? null }],
    { session }
  );
  await Student.updateOne({ _id: student._id }, { $set: { currentEnrollmentId: enrollment._id } }, { session });
  return { student: { ...student.toObject(), currentEnrollmentId: enrollment._id }, enrollment: enrollment.toObject() };
}

function duplicateToConflict(err) {
  if (!isDuplicate(err)) return err;
  if (err.keyPattern?.rollNo) return Errors.conflict('This roll number is already used in the section');
  if (err.keyPattern?.admissionNoKey) return Errors.conflict('This admission number is already used');
  return Errors.conflict('Duplicate record');
}

export async function createStudent(ctx, tenant, actor, input, meta) {
  const data = parseWith(createStudentSchema, input);
  const year = await resolveYear(tenant, data.academicYearId);
  const classSection = await resolveClassSection(tenant, data.classId, data.sectionId);
  data.transport = await normaliseTransport(tenant, data.transport);
  if (data.admissionNo) await assertAdmissionNoFree(tenant, data.admissionNo);

  const { student, enrollment } = await withTransaction(ctx, (session) => createStudentRecord(ctx, tenant, actor, data, { session, year, classSection })).catch((err) => {
    throw duplicateToConflict(err);
  });
  await audit(tenant, actor, meta, 'STUDENT_CREATED', student._id, { admissionNo: student.admissionNo, class: classSection.cls.name, section: classSection.section.name, year: year.name });
  return studentView(student, enrollment, { className: classSection.cls.name, sectionName: classSection.section.name });
}

// ---------- list ----------

export async function listStudents(tenant, auth, query) {
  const f = parseWith(listSchema, query);
  const scope = await teacherSectionIds(tenant, auth);
  // Teachers see only the current session: their class-teacher role is not tied to past years.
  const year = await resolveYear(tenant, scope ? undefined : f.academicYearId);

  const enrollmentMatch = { academicYearId: year._id };
  if (f.classId) enrollmentMatch.classId = oid(f.classId);
  if (f.sectionId) enrollmentMatch.sectionId = oid(f.sectionId);
  if (scope) enrollmentMatch.sectionId = f.sectionId ? (scope.some((s) => String(s) === f.sectionId) ? oid(f.sectionId) : { $in: [] }) : { $in: scope };

  const studentMatch = { 's.deletedAt': null };
  if (f.status !== 'ALL') studentMatch['s.status'] = f.status;
  if (f.gender) studentMatch['s.gender'] = f.gender;
  if (f.category) studentMatch['s.category'] = f.category;
  if (f.subCategory) studentMatch['s.subCategory'] = new RegExp(`^${escapeRegex(f.subCategory)}$`, 'i');
  if (f.usesTransport) studentMatch['s.transport.uses'] = f.usesTransport === 'true';
  if (f.busId) studentMatch['s.transport.busId'] = oid(f.busId);
  if (f.stoppageId) studentMatch['s.transport.stoppageId'] = oid(f.stoppageId);
  if (f.modeId) studentMatch['s.transport.modeId'] = oid(f.modeId);
  if (f.admission === 'NEW') studentMatch['s.admissionAcademicYearId'] = year._id;
  if (f.admission === 'OLD') studentMatch['s.admissionAcademicYearId'] = { $ne: year._id };
  if (f.reported) studentMatch['s.teacherReport.isFlagged'] = f.reported === 'true' ? true : { $ne: true };
  if (f.hasAccess) studentMatch['s.parentUserId'] = f.hasAccess === 'true' ? { $ne: null } : null;
  if (f.q) {
    const pattern = new RegExp(escapeRegex(f.q), 'i');
    const or = [{ 's.firstName': pattern }, { 's.lastName': pattern }, { 's.admissionNo': pattern }, { 's.guardian.name': pattern }];
    const digits = f.q.replace(/\D/g, '');
    if (digits.length >= 4) or.push({ 's.guardian.phone': new RegExp(escapeRegex(digits)) });
    const parts = f.q.split(/\s+/).filter(Boolean);
    if (parts.length > 1) or.push({ 's.firstName': new RegExp(`^${escapeRegex(parts[0])}`, 'i'), 's.lastName': new RegExp(`^${escapeRegex(parts.slice(1).join(' '))}`, 'i') });
    studentMatch.$or = or;
  }

  const [result] = await tenant.models.StudentEnrollment.aggregate([
    { $match: enrollmentMatch },
    { $lookup: { from: 'students', localField: 'studentId', foreignField: '_id', as: 's' } },
    { $unwind: '$s' },
    { $match: studentMatch },
    { $lookup: { from: 'classes', localField: 'classId', foreignField: '_id', as: 'cls' } },
    { $lookup: { from: 'sections', localField: 'sectionId', foreignField: '_id', as: 'sec' } },
    { $set: { cls: { $first: '$cls' }, sec: { $first: '$sec' } } },
    { $sort: { 'cls.order': 1, 'sec.nameKey': 1, rollNo: 1, 's.firstName': 1, 's.lastName': 1, _id: 1 } },
    {
      $facet: {
        items: [{ $skip: (f.page - 1) * f.limit }, { $limit: f.limit }],
        total: [{ $count: 'n' }],
        genders: [{ $group: { _id: '$s.gender', n: { $sum: 1 } } }],
      },
    },
  ]);

  const counts = Object.fromEntries(result.genders.map((g) => [g._id, g.n]));
  return {
    items: result.items.map((row) => studentView(row.s, row, { className: row.cls?.name, sectionName: row.sec?.name })),
    meta: {
      page: f.page,
      limit: f.limit,
      total: result.total[0]?.n ?? 0,
      academicYear: { id: String(year._id), name: year.name, isCurrent: Boolean(year.isCurrent) },
      summary: { boys: counts.MALE ?? 0, girls: counts.FEMALE ?? 0, other: counts.OTHER ?? 0, total: result.total[0]?.n ?? 0 },
    },
  };
}

// ---------- read ----------

export async function getStudent(tenant, auth, id) {
  const student = await loadStudent(tenant, id);
  await assertCanView(tenant, auth, student);
  const { StudentEnrollment, AcademicYear, SchoolClass, Section } = tenant.models;
  const enrollments = await StudentEnrollment.find({ studentId: student._id }).lean();
  const [years, classes, sections] = await Promise.all([
    AcademicYear.find({ _id: { $in: enrollments.map((e) => e.academicYearId) } }).lean(),
    SchoolClass.find({ _id: { $in: enrollments.map((e) => e.classId) } }).lean(),
    Section.find({ _id: { $in: enrollments.map((e) => e.sectionId) } }).lean(),
  ]);
  const name = (list, eid) => list.find((x) => String(x._id) === String(eid))?.name ?? null;
  const yearOf = (eid) => years.find((y) => String(y._id) === String(eid));
  const history = enrollments
    .map((e) => ({
      id: String(e._id),
      academicYearId: String(e.academicYearId),
      academicYear: name(years, e.academicYearId),
      startYear: yearOf(e.academicYearId)?.startYear ?? 0,
      className: name(classes, e.classId),
      sectionName: name(sections, e.sectionId),
      rollNo: e.rollNo ?? null,
      status: e.status,
      closedAt: e.closedAt ?? null,
    }))
    .sort((a, b) => b.startYear - a.startYear);
  const current = enrollments.find((e) => String(e._id) === String(student.currentEnrollmentId));
  return {
    ...studentView(student, current, current ? { className: name(classes, current.classId), sectionName: name(sections, current.sectionId) } : {}),
    history,
  };
}

// ---------- update ----------

export async function updateStudent(ctx, tenant, actor, id, input, meta) {
  const raw = input ?? {};
  const data = parseWith(updateStudentSchema, raw);
  const student = await loadStudent(tenant, id);
  const $set = {};
  const $unset = {};

  for (const key of ['firstName', 'gender', 'lastName', 'dob', 'category', 'subCategory', 'address', 'admissionDate', 'previousDuesPaise']) {
    if (!(key in raw)) continue;
    if (data[key] !== undefined) $set[key] = data[key];
    else if (key === 'previousDuesPaise') $set[key] = 0;
    else if (!['firstName', 'gender', 'admissionDate'].includes(key)) $unset[key] = 1;
  }
  if (raw.guardian) {
    const g = raw.guardian;
    for (const key of ['name', 'fatherName', 'motherName', 'phone', 'email']) {
      if (!(key in g)) continue;
      if (data.guardian[key]) $set[`guardian.${key}`] = data.guardian[key];
      else if (key === 'name' || key === 'phone') throw Errors.validation([{ path: `guardian.${key}`, message: 'This field is required' }]);
      else $unset[`guardian.${key}`] = 1;
    }
  }
  if ('transport' in raw) $set.transport = await normaliseTransport(tenant, data.transport);
  if ('admissionNo' in raw) {
    if (!data.admissionNo) throw Errors.validation([{ path: 'admissionNo', message: 'Admission number cannot be empty' }]);
    if (keyOf(data.admissionNo) !== student.admissionNoKey) {
      await assertAdmissionNoFree(tenant, data.admissionNo, student._id);
      Object.assign($set, { admissionNo: data.admissionNo, admissionNoKey: keyOf(data.admissionNo) });
    }
  }
  if (!Object.keys($set).length && !Object.keys($unset).length) throw Errors.validation([{ path: '', message: 'Nothing to update' }]);

  const phoneChanged = $set['guardian.phone'] && $set['guardian.phone'] !== student.guardian.phone;
  let deactivatedParent = null;
  await withTransaction(ctx, async (session) => {
    await tenant.models.Student.updateOne({ _id: student._id }, { $set, $unset }, { session });
    if (phoneChanged) deactivatedParent = await unlinkParent(ctx, tenant, student, session);
  }).catch((err) => {
    throw duplicateToConflict(err);
  });
  if (deactivatedParent) await revokeAllUserSessions(ctx, tenant, deactivatedParent, 'NO_LINKED_STUDENTS');

  const changed = Object.keys({ ...$set, ...$unset }).filter((k) => k !== 'admissionNoKey');
  await audit(tenant, actor, meta, 'STUDENT_UPDATED', student._id, {
    changed,
    ...($set.admissionNo ? { admissionNo: { from: student.admissionNo, to: $set.admissionNo } } : {}),
    ...(phoneChanged && student.parentUserId ? { parentUnlinked: true } : {}),
  });
  return getStudent(tenant, { role: actor.role, user: {} }, student._id);
}

/** Moves a student to another class/section or sets the roll number, in the current enrollment only. */
export async function updateEnrollment(ctx, tenant, actor, id, input, meta) {
  const raw = input ?? {};
  const data = parseWith(enrollmentUpdateSchema, raw);
  const student = await loadStudent(tenant, id);
  const { StudentEnrollment } = tenant.models;
  const enrollment = student.currentEnrollmentId ? await StudentEnrollment.findById(student.currentEnrollmentId).lean() : null;
  if (!enrollment || enrollment.status !== 'ENROLLED' || student.status !== 'ACTIVE') throw Errors.conflict('Only active, enrolled students can be moved');

  const $set = {};
  if (data.classId || data.sectionId) {
    const { cls, section } = await resolveClassSection(tenant, data.classId ?? enrollment.classId, data.sectionId ?? enrollment.sectionId);
    $set.classId = cls._id;
    $set.sectionId = section._id;
    if (String(section._id) !== String(enrollment.sectionId) && !('rollNo' in raw)) $set.rollNo = null;
  }
  if ('rollNo' in raw) $set.rollNo = data.rollNo ?? null;
  if (!Object.keys($set).length) throw Errors.validation([{ path: '', message: 'Nothing to update' }]);

  try {
    await StudentEnrollment.updateOne({ _id: enrollment._id }, { $set });
  } catch (err) {
    throw duplicateToConflict(err);
  }
  await audit(tenant, actor, meta, 'STUDENT_ENROLLMENT_UPDATED', student._id, {
    before: { classId: String(enrollment.classId), sectionId: String(enrollment.sectionId), rollNo: enrollment.rollNo ?? null },
    after: Object.fromEntries(Object.entries($set).map(([k, v]) => [k, v === null ? null : String(v)])),
  });
  return getStudent(tenant, { role: actor.role, user: {} }, student._id);
}

/** "Update roll numbers": numbers the active students of a section by name or admission number; numbers held by closed enrollments (left etc.) stay as history and are skipped. */
export async function assignRollNumbers(ctx, tenant, actor, input, meta) {
  const data = parseWith(rollNumbersSchema, input);
  const year = await resolveYear(tenant, data.academicYearId);
  const section = await tenant.models.Section.findById(data.sectionId).lean();
  if (!section) throw Errors.validation([{ path: 'sectionId', message: 'Section not found' }]);
  const { StudentEnrollment } = tenant.models;

  const rows = await StudentEnrollment.aggregate([
    { $match: { academicYearId: year._id, sectionId: section._id, status: 'ENROLLED' } },
    { $lookup: { from: 'students', localField: 'studentId', foreignField: '_id', as: 's' } },
    { $unwind: '$s' },
    { $match: { 's.deletedAt': null, 's.status': 'ACTIVE' } },
    { $project: { first: { $toLower: '$s.firstName' }, last: { $toLower: { $ifNull: ['$s.lastName', ''] } }, adm: '$s.admissionNoKey' } },
  ]);
  const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
  rows.sort((a, b) => (data.orderBy === 'NAME' ? collator.compare(`${a.first} ${a.last}`, `${b.first} ${b.last}`) : collator.compare(a.adm, b.adm)) || collator.compare(String(a._id), String(b._id)));

  // Closed enrollments (left / promoted / passed out) keep their roll number as history; new numbers skip them.
  const kept = new Set(
    await StudentEnrollment.distinct('rollNo', { academicYearId: year._id, sectionId: section._id, status: { $ne: 'ENROLLED' }, rollNo: { $type: 'number' } })
  );
  const numbers = [];
  for (let n = 1; numbers.length < rows.length; n += 1) if (!kept.has(n)) numbers.push(n);

  await withTransaction(ctx, async (session) => {
    await StudentEnrollment.updateMany({ academicYearId: year._id, sectionId: section._id, status: 'ENROLLED' }, { $set: { rollNo: null } }, { session });
    if (rows.length) {
      await StudentEnrollment.bulkWrite(rows.map((r, i) => ({ updateOne: { filter: { _id: r._id }, update: { $set: { rollNo: numbers[i] } } } })), { session });
    }
  });
  await audit(tenant, actor, meta, 'ROLL_NUMBERS_ASSIGNED', undefined, { academicYear: year.name, sectionId: String(section._id), orderBy: data.orderBy, count: rows.length });
  return { assigned: rows.length };
}

// ---------- admission application → student ----------

const convertSchema = createStudentSchema.partial({ firstName: true, gender: true, guardian: true }).extend({ guardian: identityFields.guardian.partial().optional() });

export async function convertApplication(ctx, tenant, actor, applicationId, input, meta) {
  if (!OBJECT_ID_PATTERN.test(String(applicationId))) throw Errors.notFound('Application not found');
  const { AdmissionApplication } = tenant.models;
  const app = await AdmissionApplication.findById(applicationId).lean();
  if (!app) throw Errors.notFound('Application not found');
  if (app.status !== 'APPROVED') throw Errors.conflict('Only approved applications can be converted to a student');
  if (app.studentId) throw Errors.conflict('This application was already converted');

  const overrides = parseWith(convertSchema, input);
  const [first, ...rest] = app.studentName.trim().split(/\s+/);
  const merged = parseWith(createStudentSchema, {
    firstName: overrides.firstName ?? first,
    lastName: overrides.lastName ?? (rest.join(' ') || undefined),
    gender: overrides.gender ?? app.gender,
    dob: overrides.dob ?? app.dateOfBirth,
    category: overrides.category,
    subCategory: overrides.subCategory,
    address: overrides.address ?? app.address,
    guardian: {
      name: overrides.guardian?.name ?? app.parentName,
      fatherName: overrides.guardian?.fatherName,
      motherName: overrides.guardian?.motherName,
      phone: overrides.guardian?.phone ?? app.phone,
      email: overrides.guardian?.email ?? app.email,
    },
    admissionDate: overrides.admissionDate,
    transport: overrides.transport,
    previousDuesPaise: overrides.previousDuesPaise,
    admissionNo: overrides.admissionNo,
    academicYearId: overrides.academicYearId,
    classId: overrides.classId,
    sectionId: overrides.sectionId,
    rollNo: overrides.rollNo,
  });
  const year = await resolveYear(tenant, merged.academicYearId);
  const classSection = await resolveClassSection(tenant, merged.classId, merged.sectionId);
  merged.transport = await normaliseTransport(tenant, merged.transport);
  if (merged.admissionNo) await assertAdmissionNoFree(tenant, merged.admissionNo);

  const { student, enrollment } = await withTransaction(ctx, async (session) => {
    const created = await createStudentRecord(ctx, tenant, actor, merged, { session, year, classSection, applicationId: app._id });
    const marked = await AdmissionApplication.updateOne(
      { _id: app._id, studentId: null },
      { $set: { studentId: created.student._id, convertedAt: new Date() } },
      { session }
    );
    if (marked.modifiedCount !== 1) throw Errors.conflict('This application was already converted');
    return created;
  }).catch((err) => {
    throw duplicateToConflict(err);
  });

  await audit(tenant, actor, meta, 'ADMISSION_CONVERTED', student._id, { applicationNo: app.applicationNo, admissionNo: student.admissionNo });
  return studentView(student, enrollment, { className: classSection.cls.name, sectionName: classSection.section.name });
}
