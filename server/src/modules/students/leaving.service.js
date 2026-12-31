import { z } from 'zod';
import mongoose from 'mongoose';
import { Errors } from '../../lib/errors.js';
import { auditTenant } from '../../lib/audit.js';
import { OBJECT_ID_PATTERN, parseWith } from '../../lib/validate.js';
import { withTransaction } from '../../lib/transaction.js';
import { isoDate, optionalText, todayIST } from '../../lib/fields.js';
import { nextSequence } from '../../db/tenant/models/Counter.js';

const studentName = (s) => [s.firstName, s.lastName].filter(Boolean).join(' ');

const leaveSchema = z.object({
  leftDate: isoDate.optional(),
  reason: z.string().trim().min(3, 'Enter the reason for leaving').max(300),
  issueTc: z.boolean().default(false),
  conduct: optionalText(60),
  remarks: optionalText(300),
});
const undoSchema = z.object({ reason: z.string().trim().min(3, 'Enter a reason').max(300) });
const tcSchema = z.object({ conduct: optionalText(60), remarks: optionalText(300) });
const bonafideSchema = z.object({ purpose: z.string().trim().min(3, 'Enter the purpose').max(200) });
const cancelSchema = z.object({ reason: z.string().trim().min(3, 'Enter a reason').max(500) });

const PREFIX = { TC: 'TC', BONAFIDE: 'BC' };

function audit(tenant, actor, meta, action, entityType, entityId, metadata, reason) {
  return auditTenant(tenant, meta, { action, actorId: actor.userId, actorRole: actor.role, entityType, entityId, metadata, reason });
}

async function loadStudent(tenant, id) {
  if (!OBJECT_ID_PATTERN.test(String(id))) throw Errors.notFound('Student not found');
  const student = await tenant.models.Student.findOne({ _id: id, deletedAt: null }).lean();
  if (!student) throw Errors.notFound('Student not found');
  return student;
}

async function currentEnrollment(tenant, student) {
  const e = student.currentEnrollmentId ? await tenant.models.StudentEnrollment.findById(student.currentEnrollmentId).lean() : null;
  if (!e) throw Errors.conflict('The student has no current enrollment');
  return e;
}

/** Everything printed on the certificate, frozen at issue time. */
async function buildSnapshot(tenant, student, enrollment, extra) {
  const { SchoolSettings, SchoolClass, Section, AcademicYear } = tenant.models;
  const [settings, cls, section, year] = await Promise.all([
    SchoolSettings.findOne({ singletonKey: 'settings' }).lean(),
    SchoolClass.findById(enrollment.classId).lean(),
    Section.findById(enrollment.sectionId).lean(),
    AcademicYear.findById(enrollment.academicYearId).lean(),
  ]);
  const b = settings?.branding ?? {};
  return {
    school: { name: b.name ?? null, address: b.address ?? null, phone: b.phone ?? null, email: b.email ?? null, logoUrl: b.logoUrl ?? null },
    student: {
      name: studentName(student),
      admissionNo: student.admissionNo,
      gender: student.gender,
      dob: student.dob ?? null,
      category: student.category ?? null,
      fatherName: student.guardian?.fatherName ?? null,
      motherName: student.guardian?.motherName ?? null,
      guardianName: student.guardian?.name ?? null,
      admissionDate: student.admissionDate,
      address: student.address ?? null,
    },
    className: cls?.name ?? null,
    sectionName: section?.name ?? null,
    academicYear: year?.name ?? null,
    ...extra,
  };
}

async function issue(tenant, actor, type, student, enrollment, extra, session) {
  const year = await tenant.models.AcademicYear.findById(enrollment.academicYearId).lean();
  const seq = await nextSequence(tenant, `cert:${type}:${year.startYear}`);
  const certNo = `${PREFIX[type]}/${year.name}/${String(seq).padStart(4, '0')}`;
  const snapshot = await buildSnapshot(tenant, student, enrollment, extra);
  const [cert] = await tenant.models.Certificate.create(
    [{ type, certNo, studentId: student._id, academicYearId: enrollment.academicYearId, snapshot, issuedBy: actor.userId }],
    { session }
  );
  return cert.toObject();
}

export function certificateView(c) {
  return {
    id: String(c._id),
    type: c.type,
    certNo: c.certNo,
    studentId: String(c.studentId),
    snapshot: c.snapshot,
    issuedAt: c.issuedAt,
    status: c.status,
    cancelReason: c.cancelReason ?? null,
    cancelledAt: c.cancelledAt ?? null,
  };
}

/** Mark Left (FR-011): closes the current enrollment; optionally issues the TC in the same transaction. */
export async function markLeft(ctx, tenant, actor, id, input, meta) {
  const data = parseWith(leaveSchema, input);
  const student = await loadStudent(tenant, id);
  if (student.status !== 'ACTIVE') throw Errors.conflict('Only active students can be marked as left');
  const enrollment = await currentEnrollment(tenant, student);
  if (enrollment.status !== 'ENROLLED') throw Errors.conflict('The current enrollment is already closed');
  const leftDate = data.leftDate ?? todayIST();
  if (leftDate > todayIST()) throw Errors.validation([{ path: 'leftDate', message: 'The leaving date cannot be in the future' }]);
  if (leftDate < student.admissionDate) throw Errors.validation([{ path: 'leftDate', message: 'The leaving date is before the admission date' }]);

  const { Student, StudentEnrollment } = tenant.models;
  const cert = await withTransaction(ctx, async (session) => {
    const claimed = await Student.updateOne(
      { _id: student._id, status: 'ACTIVE' },
      { $set: { status: 'LEFT', leftInfo: { leftDate, reason: data.reason, previousStatus: 'ACTIVE' } } },
      { session }
    );
    if (claimed.modifiedCount !== 1) throw Errors.conflict('The student was changed at the same time. Reload and try again.');
    await StudentEnrollment.updateOne({ _id: enrollment._id }, { $set: { status: 'LEFT', closedAt: new Date() } }, { session });
    if (!data.issueTc) return null;
    const tc = await issue(tenant, actor, 'TC', student, enrollment, { leftDate, leavingReason: data.reason, conduct: data.conduct ?? null, remarks: data.remarks ?? null }, session);
    await Student.updateOne({ _id: student._id }, { $set: { 'leftInfo.tcCertificateId': tc._id } }, { session });
    return tc;
  });

  await audit(tenant, actor, meta, 'STUDENT_MARKED_LEFT', 'Student', student._id, { leftDate, tcNo: cert?.certNo ?? null }, data.reason);
  return { status: 'LEFT', leftDate, certificate: cert ? certificateView(cert) : null };
}

/** Undo Left: back to active in the same enrollment; an issued TC is cancelled (never deleted). */
export async function undoLeft(ctx, tenant, actor, id, input, meta) {
  const { reason } = parseWith(undoSchema, input);
  const student = await loadStudent(tenant, id);
  if (student.status !== 'LEFT') throw Errors.conflict('This student is not marked as left');
  const enrollment = await currentEnrollment(tenant, student);
  if (enrollment.status !== 'LEFT') throw Errors.conflict('The enrollment has changed since the student left');

  const { Student, StudentEnrollment, Certificate } = tenant.models;
  await withTransaction(ctx, async (session) => {
    await Student.updateOne({ _id: student._id, status: 'LEFT' }, { $set: { status: 'ACTIVE' }, $unset: { leftInfo: 1 } }, { session });
    await StudentEnrollment.updateOne({ _id: enrollment._id }, { $set: { status: 'ENROLLED', closedAt: null } }, { session });
    await Certificate.updateMany(
      { studentId: student._id, type: 'TC', status: 'VALID' },
      { $set: { status: 'CANCELLED', cancelledAt: new Date(), cancelledBy: actor.userId, cancelReason: `Leaving undone: ${reason}` } },
      { session }
    );
  });
  await audit(tenant, actor, meta, 'STUDENT_LEFT_UNDONE', 'Student', student._id, { previousLeftDate: student.leftInfo?.leftDate ?? null }, reason);
  return { status: 'ACTIVE' };
}

/** TC for a student who already left without one (or whose earlier TC was cancelled). */
export async function issueTc(ctx, tenant, actor, id, input, meta) {
  const data = parseWith(tcSchema, input);
  const student = await loadStudent(tenant, id);
  if (student.status !== 'LEFT') throw Errors.conflict('A transfer certificate is issued only after the student is marked as left');
  if (await tenant.models.Certificate.exists({ studentId: student._id, type: 'TC', status: 'VALID' })) {
    throw Errors.conflict('A valid TC already exists. Cancel it first to issue a new one.');
  }
  const enrollment = await currentEnrollment(tenant, student);
  const cert = await withTransaction(ctx, async (session) => {
    // Claim the TC slot first so two concurrent requests cannot both issue a valid TC.
    const claimed = await tenant.models.Student.updateOne(
      { _id: student._id, status: 'LEFT', 'leftInfo.tcCertificateId': student.leftInfo?.tcCertificateId ?? null },
      { $set: { 'leftInfo.tcCertificateId': new mongoose.Types.ObjectId() } },
      { session }
    );
    if (claimed.modifiedCount !== 1) throw Errors.conflict('A valid TC already exists. Cancel it first to issue a new one.');
    const tc = await issue(tenant, actor, 'TC', student, enrollment, { leftDate: student.leftInfo.leftDate, leavingReason: student.leftInfo.reason, conduct: data.conduct ?? null, remarks: data.remarks ?? null }, session);
    await tenant.models.Student.updateOne({ _id: student._id }, { $set: { 'leftInfo.tcCertificateId': tc._id } }, { session });
    return tc;
  });
  await audit(tenant, actor, meta, 'CERTIFICATE_ISSUED', 'Certificate', cert._id, { type: 'TC', certNo: cert.certNo, studentId: String(student._id) });
  return certificateView(cert);
}

export async function issueBonafide(ctx, tenant, actor, id, input, meta) {
  const { purpose } = parseWith(bonafideSchema, input);
  const student = await loadStudent(tenant, id);
  if (student.status !== 'ACTIVE') throw Errors.conflict('Bonafide certificates are issued only for current students');
  const enrollment = await currentEnrollment(tenant, student);
  const cert = await withTransaction(ctx, (session) => issue(tenant, actor, 'BONAFIDE', student, enrollment, { purpose, issueDate: todayIST() }, session));
  await audit(tenant, actor, meta, 'CERTIFICATE_ISSUED', 'Certificate', cert._id, { type: 'BONAFIDE', certNo: cert.certNo, studentId: String(student._id) });
  return certificateView(cert);
}

export async function listCertificates(tenant, studentId) {
  if (!OBJECT_ID_PATTERN.test(String(studentId))) throw Errors.notFound('Student not found');
  const certs = await tenant.models.Certificate.find({ studentId }).sort({ issuedAt: -1 }).lean();
  return certs.map(certificateView);
}

export async function getCertificate(tenant, id) {
  if (!OBJECT_ID_PATTERN.test(String(id))) throw Errors.notFound('Certificate not found');
  const cert = await tenant.models.Certificate.findById(id).lean();
  if (!cert) throw Errors.notFound('Certificate not found');
  return certificateView(cert);
}

export async function cancelCertificate(ctx, tenant, actor, id, input, meta) {
  const { reason } = parseWith(cancelSchema, input);
  const cert = await getCertificate(tenant, id);
  if (cert.status !== 'VALID') throw Errors.conflict('This certificate is already cancelled');
  await withTransaction(ctx, async (session) => {
    const done = await tenant.models.Certificate.updateOne(
      { _id: cert.id, status: 'VALID' },
      { $set: { status: 'CANCELLED', cancelledAt: new Date(), cancelledBy: actor.userId, cancelReason: reason } },
      { session }
    );
    if (done.modifiedCount !== 1) throw Errors.conflict('This certificate is already cancelled');
    // Free the TC slot so a corrected TC can be issued.
    if (cert.type === 'TC') {
      await tenant.models.Student.updateOne({ _id: cert.studentId, 'leftInfo.tcCertificateId': new mongoose.Types.ObjectId(cert.id) }, { $set: { 'leftInfo.tcCertificateId': null } }, { session });
    }
  });
  await audit(tenant, actor, meta, 'CERTIFICATE_CANCELLED', 'Certificate', cert.id, { certNo: cert.certNo }, reason);
  return { ...cert, status: 'CANCELLED', cancelReason: reason };
}
