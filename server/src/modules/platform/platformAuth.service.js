import { z } from 'zod';
import { AppError, Errors } from '../../lib/errors.js';
import { platformKey } from '../../lib/redis.js';
import { sha256 } from '../../lib/tokens.js';
import { hashPassword, strongPasswordSchema, verifyPassword } from '../../lib/password.js';
import { parseWith } from '../../lib/validate.js';
import { consumeRateLimit, resetRateLimit } from '../../auth/rateLimiter.js';
import { verifyLoginAttempt } from '../../auth/passwordLogin.js';
import { RefreshSessionStore } from '../../auth/refreshSessions.js';
import { REALMS, signAccessToken } from '../../auth/realms.js';

const realm = REALMS.platform;

const loginSchema = z.object({
  email: z.string().trim().max(200),
  password: z.string().min(1).max(128),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: strongPasswordSchema,
});

const createAdminSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.email().transform((e) => e.toLowerCase()),
  password: strongPasswordSchema,
  mustChangePassword: z.boolean().default(false),
});

export function publicAdmin(admin) {
  return {
    id: String(admin._id),
    fullName: admin.fullName,
    email: admin.email,
    role: 'PLATFORM_SUPER_ADMIN',
    mustChangePassword: Boolean(admin.mustChangePassword),
    lastLoginAt: admin.lastLoginAt ?? null,
  };
}

function sessionStore(ctx) {
  return new RefreshSessionStore({
    model: ctx.platformModels.PlatformSession,
    subjectField: 'adminId',
    ttlMs: ctx.config.auth.refreshTtlMs,
    graceMs: ctx.config.auth.refreshReuseGraceMs,
  });
}

export function platformAudit(ctx, meta, entry) {
  return ctx.platformModels.PlatformAuditLog.create({ ...entry, ip: meta?.ip, requestId: meta?.requestId });
}

async function issueSession(ctx, admin, meta) {
  const { token } = await sessionStore(ctx).create(admin._id, {
    sessionVersion: admin.sessionVersion ?? 0,
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
  const accessToken = signAccessToken(realm, ctx.config, admin._id, { role: 'PLATFORM_SUPER_ADMIN', sv: admin.sessionVersion ?? 0 });
  return { accessToken, refreshToken: token };
}

/** Used by the CLI bootstrap; the operator chooses their own password, so no forced change by default. */
export async function createPlatformAdmin(ctx, input, actor = 'cli') {
  const data = parseWith(createAdminSchema, input);
  const { PlatformAdmin } = ctx.platformModels;
  if (await PlatformAdmin.exists({ email: data.email })) throw Errors.conflict('A platform admin with this email already exists');
  const admin = await PlatformAdmin.create({
    fullName: data.fullName,
    email: data.email,
    passwordHash: await hashPassword(data.password, ctx.config.auth.bcryptCost),
    mustChangePassword: data.mustChangePassword,
  });
  await platformAudit(ctx, {}, { actor, action: 'PLATFORM_ADMIN_CREATED', metadata: { email: data.email } });
  return publicAdmin(admin);
}

export async function login(ctx, input, meta) {
  const { email, password } = parseWith(loginSchema, input);
  const { auth, redis: redisConfig } = ctx.config;
  const window = { windowSeconds: auth.rateLimit.windowSeconds };
  const normalized = email.toLowerCase();

  const identifierKey = platformKey(redisConfig.keyPrefix, 'rl', 'login', 'id', sha256(normalized).slice(0, 32));
  await consumeRateLimit(ctx.redis, platformKey(redisConfig.keyPrefix, 'rl', 'login', 'ip', sha256(meta.ip ?? '-').slice(0, 32)), {
    ...window,
    limit: auth.rateLimit.perIp,
  });
  await consumeRateLimit(ctx.redis, identifierKey, { ...window, limit: auth.rateLimit.perIdentifier });

  const valid = z.email().safeParse(normalized).success;
  const admin = await verifyLoginAttempt({
    Model: ctx.platformModels.PlatformAdmin,
    filter: valid ? { email: normalized } : null,
    password,
    authConfig: auth,
    onFailure: (account, { locked }) =>
      platformAudit(ctx, meta, {
        actor: account.email,
        actorId: account._id,
        action: locked ? 'PLATFORM_ACCOUNT_LOCKED' : 'PLATFORM_LOGIN_FAILED',
      }),
  });

  await resetRateLimit(ctx.redis, identifierKey);
  const tokens = await issueSession(ctx, admin, meta);
  await platformAudit(ctx, meta, { actor: admin.email, actorId: admin._id, action: 'PLATFORM_LOGIN' });
  return { admin, ...tokens };
}

export async function refresh(ctx, token, meta) {
  const store = sessionStore(ctx);
  const result = await store.rotate(token, { ip: meta.ip, userAgent: meta.userAgent });
  if (result.status === 'RACE') return { status: 'RACE' };
  if (result.status === 'REUSED') {
    await platformAudit(ctx, meta, {
      actor: String(result.subjectId),
      actorId: result.subjectId,
      action: 'PLATFORM_REFRESH_REUSE_DETECTED',
      metadata: { familyId: result.familyId },
    });
  }
  if (result.status !== 'ROTATED') throw Errors.unauthenticated('Your session has ended. Please log in again.');

  const admin = await ctx.platformModels.PlatformAdmin.findById(result.subjectId).lean();
  if (!admin || !admin.isActive || (admin.sessionVersion ?? 0) !== result.session.sessionVersion) {
    await store.revokeFamily(result.session.familyId, 'ADMIN_INVALID');
    throw Errors.unauthenticated('Your session has ended. Please log in again.');
  }
  const accessToken = signAccessToken(realm, ctx.config, admin._id, { role: 'PLATFORM_SUPER_ADMIN', sv: admin.sessionVersion ?? 0 });
  return { status: 'ROTATED', admin, accessToken, refreshToken: result.token };
}

export async function logout(ctx, token, meta) {
  const adminId = await sessionStore(ctx).revokeByToken(token, 'LOGOUT');
  if (adminId) await platformAudit(ctx, meta, { actor: String(adminId), actorId: adminId, action: 'PLATFORM_LOGOUT' });
}

export async function changePassword(ctx, authAdmin, input, meta) {
  const { currentPassword, newPassword } = parseWith(changePasswordSchema, input);
  const { PlatformAdmin } = ctx.platformModels;
  await consumeRateLimit(ctx.redis, platformKey(ctx.config.redis.keyPrefix, 'rl', 'pwchange', String(authAdmin._id)), {
    limit: 10,
    windowSeconds: ctx.config.auth.rateLimit.windowSeconds,
  });

  const admin = await PlatformAdmin.findById(authAdmin._id).select('+passwordHash');
  if (!(await verifyPassword(currentPassword, admin.passwordHash))) {
    throw new AppError(400, 'INVALID_CURRENT_PASSWORD', 'Current password is incorrect');
  }
  if (currentPassword === newPassword) {
    throw Errors.validation([{ path: 'newPassword', message: 'New password must be different from the current password' }]);
  }
  const updated = await PlatformAdmin.findOneAndUpdate(
    { _id: admin._id },
    {
      $set: { passwordHash: await hashPassword(newPassword, ctx.config.auth.bcryptCost), mustChangePassword: false, passwordChangedAt: new Date() },
      $inc: { sessionVersion: 1 },
    },
    { returnDocument: 'after' }
  ).lean();
  await sessionStore(ctx).revokeAllForSubject(admin._id, 'PASSWORD_CHANGED');
  const tokens = await issueSession(ctx, updated, meta);
  await platformAudit(ctx, meta, { actor: updated.email, actorId: updated._id, action: 'PLATFORM_PASSWORD_CHANGED' });
  return { admin: updated, ...tokens };
}

export { realm as platformRealm };
