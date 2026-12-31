import { Router } from 'express';
import { requestMeta } from '../../lib/audit.js';
import { csrfProtection, issueCsrfToken } from '../../auth/csrf.js';
import { clearSessionCookies, setSessionCookies } from '../../auth/realms.js';
import { authenticate } from '../../middleware/authenticate.js';
import { changePassword, login, logout, publicUser, refresh, schoolRealm as realm } from './auth.service.js';

/** School-user authentication. Mounted under the tenant-scoped router (`/api/v1/auth`). */
export function authRoutes(ctx) {
  const { config } = ctx;
  const router = Router();

  router.get('/csrf', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ success: true, data: { csrfToken: issueCsrfToken(req, res, config) } });
  });

  router.use(csrfProtection());

  router.post('/login', async (req, res) => {
    const result = await login(ctx, req.tenant, req.body, requestMeta(req));
    setSessionCookies(res, realm, config, result);
    issueCsrfToken(req, res, config, { rotate: true });
    res.json({ success: true, data: { user: publicUser(result.user) } });
  });

  router.post('/refresh', async (req, res) => {
    try {
      const result = await refresh(ctx, req.tenant, req.cookies?.[realm.refreshCookie], requestMeta(req));
      if (result.status === 'ROTATED') setSessionCookies(res, realm, config, result);
      res.json({ success: true, data: { rotated: result.status === 'ROTATED' } });
    } catch (err) {
      clearSessionCookies(res, realm, config);
      throw err;
    }
  });

  router.post('/logout', async (req, res) => {
    await logout(ctx, req.tenant, req.cookies?.[realm.refreshCookie], requestMeta(req));
    clearSessionCookies(res, realm, config);
    res.json({ success: true, data: null });
  });

  router.get('/me', authenticate(ctx, { allowPendingPasswordChange: true }), (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ success: true, data: { user: publicUser(req.auth.user), tenant: { slug: req.tenant.slug } } });
  });

  router.post('/change-password', authenticate(ctx, { allowPendingPasswordChange: true }), async (req, res) => {
    const result = await changePassword(ctx, req.tenant, req.auth.user, req.body, requestMeta(req));
    setSessionCookies(res, realm, config, result);
    res.json({ success: true, data: { user: publicUser(result.user) } });
  });

  return router;
}
