import { Router } from 'express';
import { requestMeta } from '../../lib/audit.js';
import { csrfProtection } from '../../auth/csrf.js';
import { authenticate, requireRole } from '../../middleware/authenticate.js';
import * as staff from './staff.service.js';

/** Teachers & staff directory (FR-028) + teacher Give Access. School admins only. */
export function staffRoutes(ctx) {
  const router = Router();
  router.use(csrfProtection(), authenticate(ctx), requireRole('SCHOOL_SUPER_ADMIN', 'SCHOOL_ADMIN'));

  router.get('/', async (req, res) => res.json({ success: true, data: await staff.listStaff(req.tenant, req.query) }));
  router.post('/', async (req, res) =>
    res.status(201).json({ success: true, data: await staff.createStaff(ctx, req.tenant, req.auth, req.body, requestMeta(req)) })
  );
  router.get('/:id', async (req, res) => res.json({ success: true, data: await staff.getStaff(req.tenant, req.params.id) }));
  router.patch('/:id', async (req, res) =>
    res.json({ success: true, data: await staff.updateStaff(ctx, req.tenant, req.auth, req.params.id, req.body, requestMeta(req)) })
  );
  router.post('/:id/access', async (req, res) =>
    res.json({ success: true, data: await staff.grantTeacherAccess(ctx, req.tenant, req.auth, req.params.id, req.body, requestMeta(req)) })
  );
  router.delete('/:id/access', async (req, res) =>
    res.json({ success: true, data: await staff.revokeTeacherAccess(ctx, req.tenant, req.auth, req.params.id, requestMeta(req)) })
  );
  return router;
}
