import { z } from 'zod';
import { AppError, Errors } from '../../lib/errors.js';
import { tenantKey } from '../../lib/redis.js';
import { sha256 } from '../../lib/tokens.js';
import { normalizePhone } from '../../lib/phone.js';
import { burnPasswordCheck, hashPassword, strongPasswordSchema, verifyPassword } from '../../lib/password.js';
import { auditTenant } from '../../lib/audit.js';
import { parseWith } from '../../lib/validate.js';
import { consumeRateLimit, resetRateLimit } from '../../auth/rateLimiter.js';
import { RefreshSessionStore } from '../../auth/refreshSessions.js';
import { REALMS, signAccessToken } from '../../auth/realms.js';

const realm = REALMS.school;

export const loginSchema = z.object({
  identifier: z.string().trim().min(3).max(200),
  password: z.string().min(1).max(128),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: strongPasswordSchema,
});

/** Email (staff/admins) or Indian mobile number (teachers/parents/students). */
export function parseIdentifier(raw) {
  const value = String(raw ?? '').trim();
  if (value.includes('@')) {
    const email = value.toLowerCase();
    return z.email().safeParse(email).success ? { field: 'email', value: email } : null;
  }
  const phone = normalizePhone(value);
  return phone ? { field: 'phone', value: phone } : null;
}

export function publicUser(user) {
  return {
    id: String(user._id),
    fullName: user.fullName,
    email: user.email ?? null,
    phone: user.phone ?? null,
    role: user.role,
    mustChangePassword: Boolean(user.mustChangePassword),
    lastLoginAt: user.lastLoginAt ?? null,
  };
}

function sessionStore(ctx, tenant) {
  return new RefreshSessionStore({
    model: tenant.models.RefreshSession,
    subjectField: 'userId',
    ttlMs: ctx.config.auth.refreshTtlMs,
    graceMs: ctx.config.auth.refreshReuseGraceMs,
  });
}

function rateKey(ctx, tenant, ...parts) {
  return tenantKey(ctx.config.redis.keyPrefix, tenant.id, 'rl', ...parts);
}

function accessTokenFor(ctx, tenant, user) {
  return signAccessToken(realm, ctx.config, user._id, {
    tid: tenant.id,
    role: user.role,
    sv: user.sessionVersion ?? 0,
  });
}

async function issueSession(ctx, tenant, user, meta) {
  const { token } = await sessionStore(ctx, tenant).create(user._id, {
    sessionVersion: user.sessionVersion ?? 0,
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
  return { accessToken: accessTokenFor(ctx, tenant, user), refreshToken: token };
}

export async function login(ctx, tenant, input, meta) {
  const { identifier, password } = parseWith(loginSchema, input);
  const { auth } = ctx.config;
  const { User } = tenant.models;
  const window = { windowSeconds: auth.rateLimit.windowSeconds };

  const identifierKey = rateKey(ctx, tenant, 'login', 'id', sha256(identifier.toLowerCase()).slice(0, 32));
  await consumeRateLimit(ctx.redis, rateKey(ctx, tenant, 'login', 'ip', sha256(meta.ip ?? '-').slice(0, 32)), {
    ...window,
    limit: auth.rateLimit.perIp,
  });
  await consumeRateLimit(ctx.redis, identifierKey, { ...window, limit: auth.rateLimit.perIdentifier });

  const parsed = parseIdentifier(identifier);
  const user = parsed
    ? await User.findOne({ [parsed.field]: parsed.value, deletedAt: null }).select('+passwordHash')
    : null;
  if (!user || !user.isActive) {
    await burnPasswordCheck(password);
    throw Errors.invalidCredentials();
  }

  const now = new Date();
  if (user.lockedUntil && user.lockedUntil > now) {
    throw Errors.rateLimited(Math.ceil((user.lockedUntil - now) / 1000));
  }

  if (!(await verifyPassword(password, user.passwordHash))) {
    const updated = await User.findOneAndUpdate({ _id: user._id }, { $inc: { failedLogins: 1 } }, { returnDocument: 'after' });
    const locked = updated.failedLogins >= auth.maxFailedLogins;
    if (locked) {
      await User.updateOne({ _id: user._id }, { $set: { lockedUntil: new Date(now.getTime() + auth.lockMs), failedLogins: 0 } });
    }
    await auditTenant(tenant, meta, {
      action: locked ? 'AUTH_ACCOUNT_LOCKED' : 'AUTH_LOGIN_FAILED',
      actorId: user._id,
      actorRole: user.role,
      entityType: 'User',
      entityId: user._id,
    });
    throw Errors.invalidCredentials();
  }

  await User.updateOne({ _id: user._id }, { $set: { failedLogins: 0, lastLoginAt: now }, $unset: { lockedUntil: 1 } });
  await resetRateLimit(ctx.redis, identifierKey);
  const tokens = await issueSession(ctx, tenant, user, meta);
  await auditTenant(tenant, meta, {
    action: 'AUTH_LOGIN',
    actorId: user._id,
    actorRole: user.role,
    entityType: 'User',
    entityId: user._id,
  });
  return { user: { ...user.toObject(), lastLoginAt: now }, ...tokens };
}

/**
 * Rotates the refresh token. `RACE` means the token was rotated a moment ago by a
 * parallel request (another tab); the browser already holds the new cookies.
 */
export async function refresh(ctx, tenant, token, meta) {
  const store = sessionStore(ctx, tenant);
  const result = await store.rotate(token, { ip: meta.ip, userAgent: meta.userAgent });

  if (result.status === 'RACE') return { status: 'RACE' };
  if (result.status === 'REUSED') {
    await auditTenant(tenant, meta, {
      action: 'AUTH_REFRESH_REUSE_DETECTED',
      actorId: result.subjectId,
      entityType: 'User',
      entityId: result.subjectId,
      metadata: { familyId: result.familyId },
    });
    throw Errors.unauthenticated('Your session has ended. Please log in again.');
  }
  if (result.status !== 'ROTATED') throw Errors.unauthenticated('Your session has ended. Please log in again.');

  const user = await tenant.models.User.findOne({ _id: result.subjectId, deletedAt: null }).lean();
  if (!user || !user.isActive || (user.sessionVersion ?? 0) !== result.session.sessionVersion) {
    await store.revokeFamily(result.session.familyId, 'USER_INVALID');
    throw Errors.unauthenticated('Your session has ended. Please log in again.');
  }
  return {
    status: 'ROTATED',
    user,
    accessToken: accessTokenFor(ctx, tenant, user),
    refreshToken: result.token,
  };
}

export async function logout(ctx, tenant, token, meta) {
  const userId = await sessionStore(ctx, tenant).revokeByToken(token, 'LOGOUT');
  if (userId) {
    await auditTenant(tenant, meta, { action: 'AUTH_LOGOUT', actorId: userId, entityType: 'User', entityId: userId });
  }
}

export async function changePassword(ctx, tenant, authUser, input, meta) {
  const { currentPassword, newPassword } = parseWith(changePasswordSchema, input);
  const { User } = tenant.models;
  await consumeRateLimit(ctx.redis, rateKey(ctx, tenant, 'pwchange', String(authUser._id)), {
    limit: 10,
    windowSeconds: ctx.config.auth.rateLimit.windowSeconds,
  });

  const user = await User.findById(authUser._id).select('+passwordHash');
  if (!(await verifyPassword(currentPassword, user.passwordHash))) {
    throw new AppError(400, 'INVALID_CURRENT_PASSWORD', 'Current password is incorrect');
  }
  if (currentPassword === newPassword) {
    throw Errors.validation([{ path: 'newPassword', message: 'New password must be different from the current password' }]);
  }

  const passwordHash = await hashPassword(newPassword, ctx.config.auth.bcryptCost);
  const updated = await User.findOneAndUpdate(
    { _id: user._id },
    { $set: { passwordHash, mustChangePassword: false, passwordChangedAt: new Date() }, $inc: { sessionVersion: 1 } },
    { returnDocument: 'after' }
  ).lean();

  await sessionStore(ctx, tenant).revokeAllForSubject(user._id, 'PASSWORD_CHANGED');
  const tokens = await issueSession(ctx, tenant, updated, meta);
  await auditTenant(tenant, meta, {
    action: 'AUTH_PASSWORD_CHANGED',
    actorId: user._id,
    actorRole: user.role,
    entityType: 'User',
    entityId: user._id,
  });
  return { user: updated, ...tokens };
}

/** Ends every session of a user (used by password resets and deactivation). */
export async function revokeAllUserSessions(ctx, tenant, userId, reason) {
  await sessionStore(ctx, tenant).revokeAllForSubject(userId, reason);
}

export { realm as schoolRealm };
