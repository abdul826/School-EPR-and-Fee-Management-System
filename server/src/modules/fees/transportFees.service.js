import { z } from 'zod';
import { Errors } from '../../lib/errors.js';
import { auditTenant } from '../../lib/audit.js';
import { objectId } from '../../lib/fields.js';
import { paise } from '../../lib/money.js';
import { parseWith } from '../../lib/validate.js';
import { withTransaction } from '../../lib/transaction.js';

const schema = z.object({
  oldFeePaise: paise,
  newFeePaise: paise,
  stoppageIds: z.array(objectId).max(500).optional(),
  updateStoppageDefaults: z.boolean().default(true),
  dryRun: z.boolean().default(true),
});

/**
 * "Update Transport Fees": moves every active transport student paying `oldFeePaise` to `newFeePaise`
 * (optionally only on some stoppages) and the matching stoppage defaults. Bills that already exist
 * keep their amounts (bill lock); the new fee applies to bills generated afterwards.
 */
export async function bulkUpdateTransportFees(ctx, tenant, actor, input, meta) {
  const data = parseWith(schema, input);
  if (data.oldFeePaise === data.newFeePaise) throw Errors.validation([{ path: 'newFeePaise', message: 'The new fee is the same as the old fee' }]);
  const { Student, Stoppage } = tenant.models;

  const studentFilter = { deletedAt: null, status: 'ACTIVE', 'transport.uses': true, 'transport.monthlyFeePaise': data.oldFeePaise };
  const stoppageFilter = { defaultMonthlyFeePaise: data.oldFeePaise };
  if (data.stoppageIds) {
    studentFilter['transport.stoppageId'] = { $in: data.stoppageIds };
    stoppageFilter._id = { $in: data.stoppageIds };
  }
  const matchedStudents = await Student.countDocuments(studentFilter);
  const matchedStoppages = data.updateStoppageDefaults ? await Stoppage.countDocuments(stoppageFilter) : 0;
  if (data.dryRun) return { dryRun: true, matchedStudents, matchedStoppages, updatedStudents: 0, updatedStoppages: 0 };

  const done = await withTransaction(ctx, async (session) => {
    const students = await Student.updateMany(studentFilter, { $set: { 'transport.monthlyFeePaise': data.newFeePaise } }, { session });
    const stoppages = data.updateStoppageDefaults ? await Stoppage.updateMany(stoppageFilter, { $set: { defaultMonthlyFeePaise: data.newFeePaise } }, { session }) : { modifiedCount: 0 };
    return { updatedStudents: students.modifiedCount, updatedStoppages: stoppages.modifiedCount };
  });
  await auditTenant(tenant, meta, {
    action: 'TRANSPORT_FEES_BULK_UPDATED',
    actorId: actor.userId,
    actorRole: actor.role,
    entityType: 'Student',
    metadata: { oldFeePaise: data.oldFeePaise, newFeePaise: data.newFeePaise, stoppageIds: data.stoppageIds ?? null, ...done },
  });
  return { dryRun: false, matchedStudents, matchedStoppages, ...done };
}
