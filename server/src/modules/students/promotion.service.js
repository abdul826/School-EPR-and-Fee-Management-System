import { z } from 'zod';
import { AppError, Errors } from '../../lib/errors.js';
import { auditTenant } from '../../lib/audit.js';
import { OBJECT_ID_PATTERN, parseWith } from '../../lib/validate.js';
import { withTransaction } from '../../lib/transaction.js';
import { objectId } from '../../lib/fields.js';
import { resolveYear } from './students.service.js';

const studentName = (s) => [s.firstName, s.lastName].filter(Boolean).join(' ');

const previewSchema = z.object({
  fromAcademicYearId: objectId.optional(),
  toAcademicYearId: objectId,
  classId: objectId,
  sectionId: objectId,
});
const runSchema = previewSchema.extend({
  retainedStudentIds: z.array(objectId).max(500).default([]),
  targetSectionId: objectId.optional(),
});
const undoSchema = z.object({ reason: z.string().trim().min(3, 'Enter a reason (at least 3 characters)').max(500) });

/**
 * Works out what a promotion would do: the students, the next class (or pass-out for the
 * final class) and the target section. Shared by the preview and the real run.
 */
async function plan(tenant, input) {
  const { AcademicYear, SchoolClass, Section, SchoolSettings, StudentEnrollment, Student } = tenant.models;
  const fromYear = await resolveYear(tenant, input.fromAcademicYearId);
  const toYear = await AcademicYear.findById(input.toAcademicYearId).lean();
  if (!toYear) throw Errors.validation([{ path: 'toAcademicYearId', message: 'Session not found' }]);
  if (toYear.startYear <= fromYear.startYear) throw Errors.validation([{ path: 'toAcademicYearId', message: 'Promote into a later session' }]);

  const cls = await SchoolClass.findById(input.classId).lean();
  const section = await Section.findOne({ _id: input.sectionId, classId: input.classId }).lean();
  if (!cls || !section) throw Errors.validation([{ path: 'sectionId', message: 'Choose a section of this class' }]);

  const settings = await SchoolSettings.findOne({ singletonKey: 'settings' }).lean();
  const passOut = Boolean(settings?.academic?.finalClassId) && String(settings.academic.finalClassId) === String(cls._id);
  let nextClass = null;
  let targetSections = [];
  if (!passOut) {
    nextClass = await SchoolClass.findOne({ isActive: true, order: { $gt: cls.order } }).sort({ order: 1 }).lean();
    if (!nextClass) {
      throw new AppError(409, 'NO_NEXT_CLASS', `There is no class after ${cls.name}. Add the next class, or set ${cls.name} as the final class in Settings → Academic setup.`);
    }
    targetSections = await Section.find({ classId: nextClass._id, isActive: true }).sort({ nameKey: 1 }).lean();
  }

  const enrollments = await StudentEnrollment.find({ academicYearId: fromYear._id, sectionId: section._id, status: 'ENROLLED' }).lean();
  const students = await Student.find({ _id: { $in: enrollments.map((e) => e.studentId) }, deletedAt: null, status: 'ACTIVE' }).lean();
  const byStudent = new Map(enrollments.map((e) => [String(e.studentId), e]));
  const rows = students
    .map((s) => ({ student: s, enrollment: byStudent.get(String(s._id)) }))
    .sort((a, b) => (a.enrollment.rollNo ?? 1e9) - (b.enrollment.rollNo ?? 1e9) || studentName(a.student).localeCompare(studentName(b.student)));

  const already = await StudentEnrollment.find({ academicYearId: toYear._id, studentId: { $in: students.map((s) => s._id) } }, { studentId: 1 }).lean();
  const alreadyIds = new Set(already.map((e) => String(e.studentId)));

  return { fromYear, toYear, cls, section, passOut, nextClass, targetSections, rows, alreadyIds };
}

function defaultTargetSection(p) {
  return p.targetSections.find((s) => s.nameKey === p.section.nameKey) ?? null;
}

export async function previewPromotion(tenant, query) {
  const p = await plan(tenant, parseWith(previewSchema, query));
  const target = defaultTargetSection(p);
  return {
    fromAcademicYear: p.fromYear.name,
    toAcademicYear: p.toYear.name,
    className: p.cls.name,
    sectionName: p.section.name,
    outcome: p.passOut ? 'PASS_OUT' : 'PROMOTE',
    nextClass: p.nextClass ? { id: String(p.nextClass._id), name: p.nextClass.name } : null,
    targetSections: p.targetSections.map((s) => ({ id: String(s._id), name: s.name })),
    defaultTargetSectionId: target ? String(target._id) : null,
    students: p.rows.map(({ student, enrollment }) => ({
      id: String(student._id),
      name: studentName(student),
      admissionNo: student.admissionNo,
      rollNo: enrollment.rollNo ?? null,
      alreadyInTargetSession: p.alreadyIds.has(String(student._id)),
    })),
  };
}

export async function runPromotion(ctx, tenant, actor, input, meta) {
  const data = parseWith(runSchema, input);
  const p = await plan(tenant, data);
  if (p.rows.length === 0) throw Errors.conflict('No active students in this section to promote');
  const clash = p.rows.filter((r) => p.alreadyIds.has(String(r.student._id)));
  if (clash.length) {
    throw Errors.conflict(`Already enrolled in ${p.toYear.name}: ${clash.map((r) => studentName(r.student)).join(', ')}`);
  }
  const ids = new Set(p.rows.map((r) => String(r.student._id)));
  const retained = new Set(data.retainedStudentIds);
  for (const rid of retained) if (!ids.has(rid)) throw Errors.validation([{ path: 'retainedStudentIds', message: 'A retained student is not in this section' }]);

  let targetSection = null;
  if (!p.passOut && retained.size < p.rows.length) {
    targetSection = data.targetSectionId ? p.targetSections.find((s) => String(s._id) === data.targetSectionId) : defaultTargetSection(p);
    if (!targetSection) {
      throw Errors.validation([{ path: 'targetSectionId', message: `Choose the section of ${p.nextClass.name} for promoted students` }]);
    }
  }

  const { PromotionBatch, StudentEnrollment, Student } = tenant.models;
  const batch = await withTransaction(ctx, async (session) => {
    const [doc] = await PromotionBatch.create(
      [
        {
          fromAcademicYearId: p.fromYear._id,
          toAcademicYearId: p.toYear._id,
          sourceClassId: p.cls._id,
          sourceSectionId: p.section._id,
          targetClassId: p.passOut ? null : p.nextClass._id,
          targetSectionId: targetSection?._id ?? null,
          passOut: p.passOut,
          createdBy: actor.userId,
        },
      ],
      { session }
    );
    const changes = [];
    const counts = { promoted: 0, retained: 0, passedOut: 0 };
    for (const { student, enrollment } of p.rows) {
      const outcome = retained.has(String(student._id)) ? 'RETAINED' : p.passOut ? 'PASSED_OUT' : 'PROMOTED';
      await StudentEnrollment.updateOne(
        { _id: enrollment._id, status: 'ENROLLED' },
        { $set: { status: outcome, closedAt: new Date(), promotionBatchId: doc._id } },
        { session }
      );
      let toEnrollmentId = null;
      if (outcome !== 'PASSED_OUT') {
        const [next] = await StudentEnrollment.create(
          [
            {
              studentId: student._id,
              academicYearId: p.toYear._id,
              classId: outcome === 'RETAINED' ? p.cls._id : p.nextClass._id,
              sectionId: outcome === 'RETAINED' ? p.section._id : targetSection._id,
              promotionBatchId: doc._id,
            },
          ],
          { session }
        );
        toEnrollmentId = next._id;
      }
      await Student.updateOne(
        { _id: student._id },
        { $set: { ...(toEnrollmentId ? { currentEnrollmentId: toEnrollmentId } : {}), ...(outcome === 'PASSED_OUT' ? { status: 'PASSED_OUT' } : {}) } },
        { session }
      );
      changes.push({ studentId: student._id, fromEnrollmentId: enrollment._id, toEnrollmentId, outcome, previousStudentStatus: student.status });
      counts[{ PROMOTED: 'promoted', RETAINED: 'retained', PASSED_OUT: 'passedOut' }[outcome]] += 1;
    }
    await PromotionBatch.updateOne({ _id: doc._id }, { $set: { changes, counts } }, { session });
    return { ...doc.toObject(), changes, counts };
  }).catch((err) => {
    if (err?.code === 11000) throw Errors.conflict('Some students were enrolled in the target session at the same time. Reload and try again.');
    throw err;
  });

  await auditTenant(tenant, meta, {
    action: 'PROMOTION_RUN',
    actorId: actor.userId,
    actorRole: actor.role,
    entityType: 'PromotionBatch',
    entityId: batch._id,
    metadata: { from: p.fromYear.name, to: p.toYear.name, class: p.cls.name, section: p.section.name, ...batch.counts },
  });
  return batchView(batch, await names(tenant));
}

async function names(tenant) {
  const [years, classes, sections] = await Promise.all([
    tenant.models.AcademicYear.find().lean(),
    tenant.models.SchoolClass.find().lean(),
    tenant.models.Section.find().lean(),
  ]);
  const map = (list) => new Map(list.map((x) => [String(x._id), x.name]));
  return { years: map(years), classes: map(classes), sections: map(sections) };
}

function batchView(b, n) {
  return {
    id: String(b._id),
    fromAcademicYear: n.years.get(String(b.fromAcademicYearId)) ?? null,
    toAcademicYear: n.years.get(String(b.toAcademicYearId)) ?? null,
    source: `${n.classes.get(String(b.sourceClassId)) ?? '?'} – ${n.sections.get(String(b.sourceSectionId)) ?? '?'}`,
    target: b.passOut ? 'Passed out' : b.targetClassId ? `${n.classes.get(String(b.targetClassId)) ?? '?'} – ${n.sections.get(String(b.targetSectionId)) ?? '?'}` : 'Retained only',
    counts: b.counts ?? { promoted: 0, retained: 0, passedOut: 0 },
    createdAt: b.createdAt,
    isUndone: Boolean(b.isUndone),
    undoneAt: b.undoneAt ?? null,
    undoReason: b.undoReason ?? null,
  };
}

export async function listPromotions(tenant, query) {
  const { limit } = parseWith(z.object({ limit: z.coerce.number().int().min(1).max(100).default(30) }), query);
  const batches = await tenant.models.PromotionBatch.find().sort({ createdAt: -1 }).limit(limit).lean();
  const n = await names(tenant);
  return batches.map((b) => batchView(b, n));
}

/**
 * Collections that hold per-enrollment records (attendance, marks, invoices…) declare an
 * `enrollmentId` path; any record there blocks the undo. Today none exist yet, but the
 * check covers them automatically as later phases add them.
 */
async function dependentRecordCounts(tenant, enrollmentIds) {
  const blocking = [];
  for (const [name, Model] of Object.entries(tenant.models)) {
    if (name === 'StudentEnrollment' || !Model.schema.path('enrollmentId')) continue;
    const count = await Model.countDocuments({ enrollmentId: { $in: enrollmentIds }, ...(Model.dependencyFilter?.() ?? {}) });
    if (count) blocking.push(`${count} ${Model.collection.name.replace(/_/g, ' ')}`);
  }
  return blocking;
}

/** Undo Services (Q-02 / ADR-027): reverts one promotion exactly, newest first, only while nothing depends on it. */
export async function undoPromotion(ctx, tenant, actor, id, input, meta) {
  const { reason } = parseWith(undoSchema, input);
  if (!OBJECT_ID_PATTERN.test(String(id))) throw Errors.notFound('Promotion not found');
  const { PromotionBatch, StudentEnrollment, Student } = tenant.models;
  const batch = await PromotionBatch.findById(id).lean();
  if (!batch) throw Errors.notFound('Promotion not found');
  if (batch.isUndone) throw Errors.conflict('This promotion was already undone');

  const newEnrollmentIds = batch.changes.map((c) => c.toEnrollmentId).filter(Boolean);
  const later = await PromotionBatch.exists({ isUndone: false, 'changes.fromEnrollmentId': { $in: newEnrollmentIds } });
  if (later) throw Errors.conflict('These students were promoted again later. Undo that newer promotion first.');

  const problems = [];
  const students = new Map((await Student.find({ _id: { $in: batch.changes.map((c) => c.studentId) } }).lean()).map((s) => [String(s._id), s]));
  const newEnrollments = new Map((await StudentEnrollment.find({ _id: { $in: newEnrollmentIds } }).lean()).map((e) => [String(e._id), e]));
  for (const c of batch.changes) {
    const s = students.get(String(c.studentId));
    if (!s || s.deletedAt) problems.push(`${s ? studentName(s) : 'A student'} is in the recycle bin`);
    else if (c.outcome === 'PASSED_OUT' && s.status !== 'PASSED_OUT') problems.push(`${studentName(s)} is no longer marked passed out`);
    else if (c.outcome !== 'PASSED_OUT') {
      const e = newEnrollments.get(String(c.toEnrollmentId));
      if (!e || e.status !== 'ENROLLED' || s.status !== 'ACTIVE') problems.push(`${studentName(s)} has changed in the new session (left, moved or promoted)`);
    }
  }
  const dependents = await dependentRecordCounts(tenant, newEnrollmentIds);
  if (dependents.length) problems.push(`New-session records exist: ${dependents.join(', ')}`);
  if (problems.length) throw new AppError(409, 'UNDO_BLOCKED', 'This promotion can no longer be undone safely', problems.slice(0, 20));

  await withTransaction(ctx, async (session) => {
    const claimed = await PromotionBatch.updateOne(
      { _id: batch._id, isUndone: false },
      { $set: { isUndone: true, undoneAt: new Date(), undoneBy: actor.userId, undoReason: reason } },
      { session }
    );
    if (claimed.modifiedCount !== 1) throw Errors.conflict('This promotion was already undone');
    if (newEnrollmentIds.length) await StudentEnrollment.deleteMany({ _id: { $in: newEnrollmentIds } }, { session });
    for (const c of batch.changes) {
      await StudentEnrollment.updateOne({ _id: c.fromEnrollmentId }, { $set: { status: 'ENROLLED', closedAt: null, promotionBatchId: null } }, { session });
      await Student.updateOne({ _id: c.studentId }, { $set: { currentEnrollmentId: c.fromEnrollmentId, status: c.previousStudentStatus } }, { session });
    }
  });

  await auditTenant(tenant, meta, {
    action: 'PROMOTION_UNDONE',
    actorId: actor.userId,
    actorRole: actor.role,
    entityType: 'PromotionBatch',
    entityId: batch._id,
    reason,
    metadata: batch.counts,
  });
  const n = await names(tenant);
  return batchView({ ...batch, isUndone: true, undoneAt: new Date(), undoReason: reason }, n);
}
