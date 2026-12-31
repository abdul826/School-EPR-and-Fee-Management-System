import { z } from 'zod';
import { Errors } from '../../lib/errors.js';
import { generateTemporaryPassword, hashPassword, strongPasswordSchema } from '../../lib/password.js';
import { normalizePhone } from '../../lib/phone.js';
import { auditTenant } from '../../lib/audit.js';
import { OBJECT_ID_PATTERN, parseWith } from '../../lib/validate.js';
import { revokeAllUserSessions } from '../auth/auth.service.js';

export const OFFICE_ROLES = Object.freeze(['SCHOOL_SUPER_ADMIN', 'SCHOOL_ADMIN']);

const optionalPhone = z
  .string()
  .trim()
  .max(20)
  .optional()
  .transform((value, ctx) => {
    if (!value) return undefined;
    const phone = normalizePhone(value);
    if (!phone) ctx.addIssue({ code: 'custom', message: 'Enter a valid 10-digit Indian mobile number' });
    return phone ?? undefined;
  });

const createSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.email().transform((e) => e.toLowerCase()),
  phone: optionalPhone,
  // Omitted → a temporary password is generated and returned once.
  password: strongPasswordSchema.optional(),
});

const statusSchema = z.object({ isActive: z.boolean() });
const resetSchema = z.object({ password: strongPasswordSchema.optional() });

export function officeLoginView(user) {
  return {
    id: String(user._id),
    fullName: user.fullName,
    email: user.email ?? null,
    phone: user.phone ?? null,
    role: user.role,
    isActive: Boolean(user.isActive),
    mustChangePassword: Boolean(user.mustChangePassword),
    locked: Boolean(user.lockedUntil && user.lockedUntil > new Date()),
    lastLoginAt: user.lastLoginAt ?? null,
    createdAt: user.createdAt,
  };
}

function isDuplicateKey(err) {
  return err?.code === 11000;
}

export async function listOfficeLogins(tenant) {
  const users = await tenant.models.User.find({ role: { $in: OFFICE_ROLES }, deletedAt: null }).sort({ role: -1, createdAt: 1 }).lean();
  return users.map(officeLoginView);
}

/** Creates a SCHOOL_ADMIN (Principal / Director) login. FR-004 + Q-03 (must change password). */
export async function createOfficeLogin(ctx, tenant, actor, input, meta) {
  const data = parseWith(createSchema, input);
  const temporaryPassword = data.password ? undefined : generateTemporaryPassword();
  const { User } = tenant.models;

  const clash = await User.exists({
    deletedAt: null,
    $or: [{ email: data.email }, ...(data.phone ? [{ phone: data.phone }] : [])],
  });
  if (clash) throw Errors.conflict('Another login already uses this email or phone number');

  let user;
  try {
    user = await User.create({
      fullName: data.fullName,
      email: data.email,
      phone: data.phone,
      role: 'SCHOOL_ADMIN',
      passwordHash: await hashPassword(data.password ?? temporaryPassword, ctx.config.auth.bcryptCost),
      mustChangePassword: true,
      createdBy: actor.userId,
    });
  } catch (err) {
    if (isDuplicateKey(err)) throw Errors.conflict('Another login already uses this email or phone number');
    throw err;
  }

  await auditTenant(tenant, meta, {
    action: 'OFFICE_LOGIN_CREATED',
    actorId: actor.userId,
    actorRole: actor.role,
    entityType: 'User',
    entityId: user._id,
    metadata: { email: user.email, role: user.role },
  });
  return { login: officeLoginView(user.toObject()), temporaryPassword: temporaryPassword ?? null };
}

async function loadManagedAdmin(tenant, actor, id) {
  if (!OBJECT_ID_PATTERN.test(String(id))) throw Errors.notFound('Login not found');
  const user = await tenant.models.User.findOne({ _id: id, deletedAt: null, role: { $in: OFFICE_ROLES } }).lean();
  if (!user) throw Errors.notFound('Login not found');
  if (String(user._id) === actor.userId) throw Errors.forbidden('You cannot change your own login here');
  if (user.role !== 'SCHOOL_ADMIN') throw Errors.forbidden('School Super Admin logins cannot be changed from Office Logins');
  return user;
}

export async function setOfficeLoginActive(ctx, tenant, actor, id, input, meta) {
  const { isActive } = parseWith(statusSchema, input);
  const user = await loadManagedAdmin(tenant, actor, id);
  const update = isActive ? { $set: { isActive: true } } : { $set: { isActive: false }, $inc: { sessionVersion: 1 } };
  const updated = await tenant.models.User.findOneAndUpdate({ _id: user._id }, update, { returnDocument: 'after' }).lean();
  if (!isActive) await revokeAllUserSessions(ctx, tenant, user._id, 'DEACTIVATED');

  await auditTenant(tenant, meta, {
    action: isActive ? 'OFFICE_LOGIN_REACTIVATED' : 'OFFICE_LOGIN_DEACTIVATED',
    actorId: actor.userId,
    actorRole: actor.role,
    entityType: 'User',
    entityId: user._id,
  });
  return officeLoginView(updated);
}

/** Sets a new temporary password, unlocks the account and ends its sessions; the admin must change it at next login. */
export async function resetOfficeLoginPassword(ctx, tenant, actor, id, input, meta) {
  const data = parseWith(resetSchema, input);
  const user = await loadManagedAdmin(tenant, actor, id);
  const temporaryPassword = data.password ? undefined : generateTemporaryPassword();

  const updated = await tenant.models.User.findOneAndUpdate(
    { _id: user._id },
    {
      $set: {
        passwordHash: await hashPassword(data.password ?? temporaryPassword, ctx.config.auth.bcryptCost),
        mustChangePassword: true,
        failedLogins: 0,
        passwordChangedAt: new Date(),
      },
      $unset: { lockedUntil: 1 },
      $inc: { sessionVersion: 1 },
    },
    { returnDocument: 'after' }
  ).lean();
  await revokeAllUserSessions(ctx, tenant, user._id, 'PASSWORD_RESET');

  await auditTenant(tenant, meta, {
    action: 'OFFICE_LOGIN_PASSWORD_RESET',
    actorId: actor.userId,
    actorRole: actor.role,
    entityType: 'User',
    entityId: user._id,
  });
  return { login: officeLoginView(updated), temporaryPassword: temporaryPassword ?? null };
}
