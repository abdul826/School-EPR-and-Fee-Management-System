import { Errors } from '../lib/errors.js';
import { randomToken, safeEqual } from '../lib/tokens.js';
import { CSRF_COOKIE } from './realms.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{32,64}$/;

/**
 * Double-submit CSRF token: a readable cookie that the SPA echoes in `X-CSRF-Token`.
 * Another site cannot read our cookie, so it cannot forge the header.
 */
export function issueCsrfToken(req, res, config, { rotate = false } = {}) {
  const existing = req.cookies?.[CSRF_COOKIE];
  const token = !rotate && TOKEN_PATTERN.test(existing ?? '') ? existing : randomToken(32);
  res.cookie(CSRF_COOKIE, token, {
    httpOnly: false,
    secure: config.auth.cookieSecure,
    sameSite: 'lax',
    path: '/',
  });
  return token;
}

/** Rejects state-changing requests whose `X-CSRF-Token` header does not match the CSRF cookie. */
export function csrfProtection() {
  return (req, _res, next) => {
    if (SAFE_METHODS.has(req.method)) return next();
    const cookie = req.cookies?.[CSRF_COOKIE];
    const header = req.get('x-csrf-token');
    if (!TOKEN_PATTERN.test(cookie ?? '') || !safeEqual(cookie, header)) return next(Errors.csrf());
    next();
  };
}
