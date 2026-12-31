import { Router } from 'express';
import { requestMeta } from '../../lib/audit.js';
import { csrfProtection } from '../../auth/csrf.js';
import { authenticate, requireRole } from '../../middleware/authenticate.js';
import * as access from './access.service.js';

/** Give Access for students' parents (FR-005). School admins only. */
export function accessRoutes(ctx) {
  const router = Router();
  router.use(csrfProtection(), authenticate(ctx), requireRole('SCHOOL_SUPER_ADMIN', 'SCHOOL_ADMIN'));
  router.post('/students/bulk', async (req, res) =>
    res.json({ success: true, data: await access.grantClassAccess(ctx, req.tenant, req.auth, req.body, requestMeta(req)) })
  );
  router.post('/students/:id', async (req, res) =>
    res.json({ success: true, data: await access.grantStudentAccess(ctx, req.tenant, req.auth, req.params.id, req.body, requestMeta(req)) })
  );
  router.delete('/students/:id', async (req, res) =>
    res.json({ success: true, data: await access.revokeStudentAccess(ctx, req.tenant, req.auth, req.params.id, requestMeta(req)) })
  );
  router.post('/students/:id/reset-password', async (req, res) =>
    res.json({ success: true, data: await access.resetParentPassword(ctx, req.tenant, req.auth, req.params.id, requestMeta(req)) })
  );
  return router;
}
