import { Router } from 'express';
import { requestMeta } from '../../lib/audit.js';
import { csrfProtection } from '../../auth/csrf.js';
import { authenticate, requireRole } from '../../middleware/authenticate.js';
import {
  createOfficeLogin,
  listOfficeLogins,
  resetOfficeLoginPassword,
  setOfficeLoginActive,
} from './officeLogins.service.js';

/** Office Logins (FR-004): School Super Admin manages Principal / Director logins. */
export function officeLoginRoutes(ctx) {
  const router = Router();
  router.use(csrfProtection(), authenticate(ctx), requireRole('SCHOOL_SUPER_ADMIN'));

  router.get('/', async (req, res) => {
    res.json({ success: true, data: await listOfficeLogins(req.tenant) });
  });

  router.post('/', async (req, res) => {
    const result = await createOfficeLogin(ctx, req.tenant, req.auth, req.body, requestMeta(req));
    res.status(201).json({ success: true, data: result });
  });

  router.patch('/:id', async (req, res) => {
    const login = await setOfficeLoginActive(ctx, req.tenant, req.auth, req.params.id, req.body, requestMeta(req));
    res.json({ success: true, data: login });
  });

  router.post('/:id/reset-password', async (req, res) => {
    const result = await resetOfficeLoginPassword(ctx, req.tenant, req.auth, req.params.id, req.body, requestMeta(req));
    res.json({ success: true, data: result });
  });

  return router;
}
