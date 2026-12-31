import jwt from 'jsonwebtoken';

const ISSUER = 'school-erp';
const CSRF_COOKIE = 'erp_csrf';

/**
 * School and platform sessions are separate "realms": different signing secrets,
 * audiences, cookie names and cookie paths, so a token from one realm is never
 * accepted by the other.
 */
export const REALMS = Object.freeze({
  school: Object.freeze({
    name: 'school',
    audience: 'school',
    accessCookie: 'erp_at',
    refreshCookie: 'erp_rt',
    accessPath: '/api/v1',
    refreshPath: '/api/v1/auth',
    secret: (config) => config.auth.schoolSecret,
  }),
  platform: Object.freeze({
    name: 'platform',
    audience: 'platform',
    accessCookie: 'erp_pat',
    refreshCookie: 'erp_prt',
    accessPath: '/api/v1/platform',
    refreshPath: '/api/v1/platform/auth',
    secret: (config) => config.auth.platformSecret,
  }),
});

export function signAccessToken(realm, config, subject, claims) {
  return jwt.sign(claims, realm.secret(config), {
    algorithm: 'HS256',
    subject: String(subject),
    audience: realm.audience,
    issuer: ISSUER,
    expiresIn: config.auth.accessTtlSeconds,
  });
}

/** Returns the verified payload or null (expired, tampered, wrong realm). */
export function verifyAccessToken(realm, config, token) {
  if (typeof token !== 'string' || token.length > 4096) return null;
  try {
    return jwt.verify(token, realm.secret(config), {
      algorithms: ['HS256'],
      audience: realm.audience,
      issuer: ISSUER,
    });
  } catch {
    return null;
  }
}

function baseCookieOptions(config) {
  return { httpOnly: true, secure: config.auth.cookieSecure, sameSite: 'lax' };
}

export function setSessionCookies(res, realm, config, { accessToken, refreshToken }) {
  res.cookie(realm.accessCookie, accessToken, {
    ...baseCookieOptions(config),
    path: realm.accessPath,
    maxAge: config.auth.accessTtlSeconds * 1000,
  });
  res.cookie(realm.refreshCookie, refreshToken, {
    ...baseCookieOptions(config),
    path: realm.refreshPath,
    maxAge: config.auth.refreshTtlMs,
  });
}

export function clearSessionCookies(res, realm, config) {
  res.clearCookie(realm.accessCookie, { ...baseCookieOptions(config), path: realm.accessPath });
  res.clearCookie(realm.refreshCookie, { ...baseCookieOptions(config), path: realm.refreshPath });
  // The SPA treats a missing CSRF cookie as "no session", so it skips pointless session checks.
  res.clearCookie(CSRF_COOKIE, { secure: config.auth.cookieSecure, sameSite: 'lax', path: '/' });
}

export { CSRF_COOKIE };
