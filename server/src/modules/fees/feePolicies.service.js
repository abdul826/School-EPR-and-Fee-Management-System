import { z } from 'zod';
import { Errors } from '../../lib/errors.js';
import { auditTenant } from '../../lib/audit.js';
import { objectId } from '../../lib/fields.js';
import { paise } from '../../lib/money.js';
import { parseWith } from '../../lib/validate.js';

export const MID_SESSION_POLICIES = Object.freeze(['FULL_ANNUAL', 'REMAINING_MONTHS', 'PRORATED']);

const policySchema = z.object({
  lateFee: z
    .object({
      enabled: z.boolean(),
      perDayPaise: paise,
      graceDays: z.number().int().min(0).max(365),
      maxCapPaise: paise,
    })
    .superRefine((v, ctx) => {
      if (!v.enabled) return;
      if (v.perDayPaise < 1) ctx.addIssue({ code: 'custom', path: ['perDayPaise'], message: 'Enter the late fee per day' });
      if (v.maxCapPaise < 1) ctx.addIssue({ code: 'custom', path: ['maxCapPaise'], message: 'A maximum late fee is required' });
      else if (v.maxCapPaise < v.perDayPaise) ctx.addIssue({ code: 'custom', path: ['maxCapPaise'], message: 'The maximum cannot be less than one day of late fee' });
    }),
  midSessionAdmission: z.object({
    defaultPolicy: z.enum(MID_SESSION_POLICIES),
    headOverrides: z
      .array(z.object({ feeHeadId: objectId, policy: z.enum(MID_SESSION_POLICIES) }))
      .max(50)
      .default([]),
  }),
});

/** Settings as stored, with defaults filled in (late fee off until the school configures it). */
export function policyView(stored = {}) {
  const late = stored.lateFee ?? {};
  const mid = stored.midSessionAdmission ?? {};
  return {
    lateFee: {
      enabled: Boolean(late.enabled),
      perDayPaise: late.perDayPaise ?? 0,
      graceDays: late.graceDays ?? 0,
      maxCapPaise: late.maxCapPaise ?? 0,
    },
    midSessionAdmission: {
      defaultPolicy: mid.defaultPolicy ?? 'FULL_ANNUAL',
      headOverrides: (mid.headOverrides ?? []).map((o) => ({ feeHeadId: String(o.feeHeadId), policy: o.policy })),
    },
  };
}

export async function getFeePolicies(tenant) {
  const settings = await tenant.models.SchoolSettings.findOne({ singletonKey: 'settings' }, { feePolicies: 1 }).lean();
  return policyView(settings?.feePolicies);
}

export async function updateFeePolicies(tenant, actor, input, meta) {
  const data = parseWith(policySchema, input);
  const ids = data.midSessionAdmission.headOverrides.map((o) => o.feeHeadId);
  if (new Set(ids).size !== ids.length) throw Errors.validation([{ path: 'midSessionAdmission.headOverrides', message: 'A fee head can have only one override' }]);
  if (ids.length && (await tenant.models.FeeHead.countDocuments({ _id: { $in: ids }, isActive: true })) !== ids.length) {
    throw Errors.validation([{ path: 'midSessionAdmission.headOverrides', message: 'Choose active fee heads' }]);
  }

  const before = await getFeePolicies(tenant);
  await tenant.models.SchoolSettings.updateOne({ singletonKey: 'settings' }, { $set: { feePolicies: data } });
  const after = await getFeePolicies(tenant);
  await auditTenant(tenant, meta, {
    action: 'SETTINGS_FEE_POLICIES_UPDATED',
    actorId: actor.userId,
    actorRole: actor.role,
    entityType: 'SchoolSettings',
    metadata: { before, after },
  });
  return after;
}
