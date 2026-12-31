import { Errors } from '../lib/errors.js';
import { OBJECT_ID_PATTERN } from '../lib/validate.js';
import { REALMS, verifyAccessToken } from '../auth/realms.js';

/**
 * Authenticates a school user from the `erp_at` cookie. Must run after `resolveTenant`.
 * The token's school (`tid`) must equal the host's school, and the user is re-loaded
 * on every request so deactivation / password resets take effect immediately.
 */
export function authenticate(ctx, { allowPendingPasswordChange = false } = {}) {
  const realm = REALMS.school;
  return async (req, _res, next) => {
    const payload = verifyAccessToken(realm, ctx.config, req.cookies?.[realm.accessCookie]);
    if (!payload || !OBJECT_ID_PATTERN.test(payload.sub ?? '')) return next(Errors.unauthenticated());
    if (payload.tid !== req.tenant.id) return next(Errors.tenantMismatch());

    const user = await req.tenant.models.User.findOne({ _id: payload.sub, deletedAt: null }).lean();
    const valid =
      user && user.isActive && (user.sessionVersion ?? 0) === payload.sv && user.role === payload.role;
    if (!valid) return next(Errors.unauthenticated('Your session is no longer valid. Please log in again.'));

    req.auth = { userId: String(user._id), role: user.role, user };
    if (user.mustChangePassword && !allowPendingPasswordChange) return next(Errors.passwordChangeRequired());
    next();
  };
}

export function requireRole(...roles) {
  const allowed = new Set(roles);
  return (req, _res, next) => (allowed.has(req.auth?.role) ? next() : next(Errors.forbidden()));
}

/** Authenticates a platform admin from the `erp_pat` cookie (platform realm only). */
export function authenticatePlatform(ctx, { allowPendingPasswordChange = false } = {}) {
  const realm = REALMS.platform;
  return async (req, _res, next) => {
    const payload = verifyAccessToken(realm, ctx.config, req.cookies?.[realm.accessCookie]);
    if (!payload || !OBJECT_ID_PATTERN.test(payload.sub ?? '')) return next(Errors.unauthenticated());

    const admin = await ctx.platformModels.PlatformAdmin.findById(payload.sub).lean();
    if (!admin || !admin.isActive || (admin.sessionVersion ?? 0) !== payload.sv) {
      return next(Errors.unauthenticated('Your session is no longer valid. Please log in again.'));
    }
    req.auth = { adminId: String(admin._id), role: 'PLATFORM_SUPER_ADMIN', admin };
    if (admin.mustChangePassword && !allowPendingPasswordChange) return next(Errors.passwordChangeRequired());
    next();
  };
}

/** Platform APIs are only served on `platform.<APP_BASE_DOMAIN>`; elsewhere they do not exist. */
export function requirePlatformHost(baseDomain) {
  const platformHost = `platform.${baseDomain}`.toLowerCase();
  return (req, _res, next) =>
    req.hostname?.toLowerCase() === platformHost ? next() : next(Errors.notFound(`Route not found: ${req.method} ${req.originalUrl.split('?')[0]}`));
}
