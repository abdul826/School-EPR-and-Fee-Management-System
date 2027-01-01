import { z } from 'zod';
import { Errors } from '../../lib/errors.js';
import { auditTenant } from '../../lib/audit.js';
import { keyOf, requiredText } from '../../lib/fields.js';
import { OBJECT_ID_PATTERN, parseWith } from '../../lib/validate.js';

const isDuplicate = (err) => err?.code === 11000;

export const feeHeadView = (h) => ({
  id: String(h._id),
  name: h.name,
  isTransport: Boolean(h.isTransport),
  isOptional: Boolean(h.isOptional),
  spreadAnnually: Boolean(h.spreadAnnually),
  newAdmissionConcessionOnly: Boolean(h.newAdmissionConcessionOnly),
  isActive: Boolean(h.isActive),
});

const headName = requiredText(60, 'Enter the fee head name').transform((v) => v.replace(/\s+/g, ' '));

const createSchema = z.object({
  name: headName,
  isTransport: z.boolean().default(false),
  spreadAnnually: z.boolean().default(false),
  newAdmissionConcessionOnly: z.boolean().default(false),
});
const updateSchema = z.object({
  name: headName.optional(),
  spreadAnnually: z.boolean().optional(),
  newAdmissionConcessionOnly: z.boolean().optional(),
  isActive: z.boolean().optional(),
});

/** A transport head is billed monthly from the student's own transport fee; it cannot be a spread or concession-only head. */
function checkCombination(flags) {
  if (flags.isTransport && (flags.spreadAnnually || flags.newAdmissionConcessionOnly)) {
    throw Errors.validation([{ path: 'isTransport', message: 'A transport head is charged monthly and cannot be spread over 12 months or be a concession' }]);
  }
}

const audit = (tenant, actor, meta, action, entityId, metadata) =>
  auditTenant(tenant, meta, { action, actorId: actor.userId, actorRole: actor.role, entityType: 'FeeHead', entityId, metadata });

export async function listFeeHeads(tenant, { includeInactive = false } = {}) {
  const heads = await tenant.models.FeeHead.find(includeInactive ? {} : { isActive: true }).sort({ nameKey: 1 }).lean();
  return heads.map(feeHeadView);
}

export async function createFeeHead(tenant, actor, input, meta) {
  const data = parseWith(createSchema, input);
  checkCombination(data);
  let head;
  try {
    head = await tenant.models.FeeHead.create({ ...data, nameKey: keyOf(data.name), isOptional: data.isTransport, createdBy: actor.userId });
  } catch (err) {
    if (!isDuplicate(err)) throw err;
    throw Errors.conflict(err.keyPattern?.isTransport ? 'A transport fee head already exists' : 'A fee head with this name already exists');
  }
  await audit(tenant, actor, meta, 'FEE_HEAD_CREATED', head._id, feeHeadView(head));
  return feeHeadView(head);
}

export async function updateFeeHead(tenant, actor, id, input, meta) {
  const data = parseWith(updateSchema, input);
  if (!OBJECT_ID_PATTERN.test(String(id))) throw Errors.notFound('Fee head not found');
  const before = await tenant.models.FeeHead.findById(id).lean();
  if (!before) throw Errors.notFound('Fee head not found');
  checkCombination({ isTransport: before.isTransport, ...before, ...data });

  const $set = { ...data };
  if (data.name) $set.nameKey = keyOf(data.name);
  if (!Object.keys($set).length) throw Errors.validation([{ path: '', message: 'Nothing to update' }]);
  let after;
  try {
    after = await tenant.models.FeeHead.findOneAndUpdate({ _id: before._id }, { $set }, { returnDocument: 'after' }).lean();
  } catch (err) {
    throw isDuplicate(err) ? Errors.conflict('A fee head with this name already exists') : err;
  }
  await audit(tenant, actor, meta, 'FEE_HEAD_UPDATED', before._id, { before: feeHeadView(before), after: feeHeadView(after) });
  return feeHeadView(after);
}
