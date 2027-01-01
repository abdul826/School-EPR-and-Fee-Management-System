import mongoose from 'mongoose';
import { z } from 'zod';
import { AppError, Errors } from '../../lib/errors.js';
import { auditTenant } from '../../lib/audit.js';
import { objectId } from '../../lib/fields.js';
import { sum } from '../../lib/money.js';
import { parseWith } from '../../lib/validate.js';
import { withTransaction } from '../../lib/transaction.js';
import { getFeePolicies } from './feePolicies.service.js';
import { compensate, isDuplicate, loadEnrolledStudents, planInvoice, resolveYear, totalsFor, validatePeriods, writePlans } from './generation.service.js';
import { isLocked } from './billLock.js';

const schema = z.object({
  studentId: objectId,
  academicYearId: objectId.optional(),
  periodFrom: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Choose a month (YYYY-MM)'),
  periodTo: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Choose a month (YYYY-MM)'),
  excludedFeeHeadIds: z.array(objectId).max(30).default([]),
  dueDay: z.number().int().min(1).max(28).default(10),
  dryRun: z.boolean().default(true),
});

/**
 * Single-student regeneration (FR-019): re-bills the unpaid months of one student, leaving out some heads
 * (for example Transport after the bus is dropped). Bills with a payment or a hand-made write-off are never
 * touched; replaced bills are cancelled and kept for the record.
 */
export async function regenerateStudent(ctx, tenant, actor, input, meta) {
  const data = parseWith(schema, input);
  const year = await resolveYear(tenant, data.academicYearId);
  const { start, periods } = validatePeriods(year, data.periodFrom, data.periodTo);
  const policies = await getFeePolicies(tenant);
  const { FeeInvoice, Concession, FeeStructure, FeeGenerationBatch } = tenant.models;

  const [row] = await loadEnrolledStudents(tenant, year, { studentId: data.studentId });
  if (!row) throw Errors.conflict('This student is not an active, enrolled student of the session');
  const structure = await FeeStructure.findOne({ academicYearId: year._id, classId: row.enrollment.classId }).lean();
  if (!structure) throw new AppError(409, 'NO_STRUCTURE', 'There is no fee structure for this student\u2019s class');
  const known = new Set(structure.items.map((i) => String(i.feeHeadId)));
  const unknown = data.excludedFeeHeadIds.find((id) => !known.has(id));
  if (unknown) throw Errors.validation([{ path: 'excludedFeeHeadIds', message: 'Choose fee heads of the class structure' }]);
  const excludedHeadIds = new Set(data.excludedFeeHeadIds);

  const student = row.student;
  const existing = await FeeInvoice.find({ studentId: student._id, billingPeriod: { $in: periods }, kind: 'MONTHLY', isLive: true }).lean();
  const byPeriod = new Map(existing.map((i) => [i.billingPeriod, i]));
  // A payment or a hand-made write-off / concession (counted on the bill) keeps the month as it is.
  const lockedPeriods = periods.filter((p) => byPeriod.has(p) && (isLocked(byPeriod.get(p)) || byPeriod.get(p).manualConcessionCount > 0));
  const replaceable = existing.filter((i) => !lockedPeriods.includes(i.billingPeriod));

  const prevDueElsewhere = await FeeInvoice.exists({ studentId: student._id, isLive: true, 'lines.type': 'PREV_DUE', _id: { $nin: replaceable.map((i) => i._id) } });
  let prevDuePending = student.previousDuesPaise > 0 && !prevDueElsewhere;
  const newAdmission = String(student.admissionAcademicYearId) === String(year._id);

  const plans = [];
  const emptyPeriods = [];
  for (const period of periods.filter((p) => !lockedPeriods.includes(p))) {
    const plan = planInvoice({ structure, student, period, sessionStartPeriod: start, policies, newAdmission, excludedHeadIds });
    if (!plan) {
      emptyPeriods.push(period);
      continue;
    }
    const lines = [...plan.lines];
    if (prevDuePending) {
      lines.push({ headName: 'Previous dues', type: 'PREV_DUE', amountPaise: student.previousDuesPaise });
      prevDuePending = false;
    }
    plans.push({ studentId: student._id, enrollmentId: row.enrollment._id, classId: row.enrollment.classId, sectionId: row.enrollment.sectionId, period, lines, concessions: plan.concessions, totals: totalsFor(lines, plan.concessions) });
  }

  // Previous dues that sat on a bill about to be cancelled must land on a new bill, or they would vanish.
  if (prevDuePending && replaceable.some((i) => i.lines.some((l) => l.type === 'PREV_DUE'))) {
    throw new AppError(409, 'PREVIOUS_DUES_WOULD_BE_LOST', 'The previous dues of this student are on a bill that would be cancelled without a replacement. Choose a range that still has something to bill.');
  }
  const replacedPeriods = plans.filter((p) => byPeriod.has(p.period)).map((p) => p.period);
  // Unpaid bills in months where nothing is left to charge are cancelled too; say so in the preview.
  const cancelledPeriods = replaceable.filter((i) => !plans.some((p) => p.period === i.billingPeriod)).map((i) => i.billingPeriod);
  const summary = {
    academicYear: year.name,
    studentId: String(student._id),
    created: plans.length - replacedPeriods.length,
    replaced: replacedPeriods.length,
    createdPeriods: plans.filter((p) => !byPeriod.has(p.period)).map((p) => p.period),
    replacedPeriods,
    lockedPeriods,
    emptyPeriods,
    cancelledPeriods,
    // What the replaced and cancelled bills said before, so the change is visible before it is confirmed.
    beforePaise: sum(replaceable.map((i) => i.netPaise)),
    afterPaise: sum(plans.map((p) => p.totals.netPaise)),
  };
  if (data.dryRun) return { dryRun: true, ...summary };
  if (!plans.length && !replaceable.length) throw new AppError(409, 'NOTHING_TO_GENERATE', lockedPeriods.length ? 'All these months are locked by payments or write-offs' : 'Nothing to bill for these months');

  const batch = await FeeGenerationBatch.create({
    kind: 'STUDENT',
    academicYearId: year._id,
    periods,
    studentId: student._id,
    excludedHeadIds: [...excludedHeadIds].map((id) => new mongoose.Types.ObjectId(id)),
    dueDay: data.dueDay,
    createdBy: actor.userId,
  });
  const now = new Date();
  try {
    await withTransaction(ctx, async (session) => {
      const ids = replaceable.map((i) => i._id);
      if (ids.length) {
        // Each bill is cancelled only if it is exactly as it was when planned (no payment or write-off slipped in meanwhile).
        const cancelled = await FeeInvoice.bulkWrite(
          replaceable.map((i) => ({
            updateOne: {
              filter: { _id: i._id, version: i.version ?? 0, paidPaise: 0, isLive: true },
              update: { $set: { isLive: false, status: 'CANCELLED', cancelledAt: now, cancelledBy: actor.userId, cancelReason: 'Regenerated' }, $inc: { version: 1 } },
            },
          })),
          { session, ordered: true }
        );
        if (cancelled.modifiedCount !== ids.length) throw Errors.conflict('A bill of this student was changed at the same moment. Nothing was kept; please try again.');
        await Concession.updateMany({ invoiceId: { $in: ids }, revokedAt: null }, { $set: { revokedAt: now, revokedBy: actor.userId, revokeReason: 'Bill regenerated' } }, { session });
      }
      if (plans.length) await writePlans(tenant, session, { year, batchId: batch._id, actor, plans, dueDay: data.dueDay, policies });
    });
  } catch (err) {
    await compensate(tenant, batch._id, 'Regeneration failed');
    await FeeGenerationBatch.updateOne({ _id: batch._id }, { $set: { status: 'FAILED', failureReason: String(err.message).slice(0, 300) } });
    if (isDuplicate(err)) throw Errors.conflict('Fees for this student were changed at the same moment. Nothing was kept; please try again.');
    throw err;
  }
  await FeeGenerationBatch.updateOne(
    { _id: batch._id },
    {
      $set: {
        status: 'COMPLETED',
        counts: { students: 1, invoices: plans.length, replaced: summary.replaced, locked: lockedPeriods.length, concessions: sum(plans.map((p) => p.concessions.length)) },
        grossPaise: sum(plans.map((p) => p.totals.grossPaise)),
        concessionPaise: sum(plans.map((p) => p.totals.concessionPaise)),
      },
    }
  );
  await auditTenant(tenant, meta, {
    action: 'FEES_REGENERATED',
    actorId: actor.userId,
    actorRole: actor.role,
    entityType: 'Student',
    entityId: student._id,
    metadata: { academicYear: year.name, periods: [periods[0], periods.at(-1)], excludedHeads: data.excludedFeeHeadIds, created: summary.created, replaced: summary.replaced, locked: lockedPeriods, beforePaise: summary.beforePaise, afterPaise: summary.afterPaise },
  });
  return { dryRun: false, batchId: String(batch._id), ...summary };
}
