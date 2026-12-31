import { Router } from 'express';
import { requestMeta } from '../../lib/audit.js';
import { csrfProtection } from '../../auth/csrf.js';
import { authenticate, requireRole } from '../../middleware/authenticate.js';
import * as heads from './feeHeads.service.js';
import * as policies from './feePolicies.service.js';

/** Fee setup, generation and adjustments: School Super Admin and School Admin (roles matrix). */
export function feeRoutes(ctx) {
  const router = Router();
  router.use(csrfProtection(), authenticate(ctx), requireRole('SCHOOL_SUPER_ADMIN', 'SCHOOL_ADMIN'));

  router.get('/heads', async (req, res) => {
    res.json({ success: true, data: await heads.listFeeHeads(req.tenant, { includeInactive: req.query.includeInactive === 'true' }) });
  });
  router.post('/heads', async (req, res) => {
    res.status(201).json({ success: true, data: await heads.createFeeHead(req.tenant, req.auth, req.body, requestMeta(req)) });
  });
  router.patch('/heads/:id', async (req, res) => {
    res.json({ success: true, data: await heads.updateFeeHead(req.tenant, req.auth, req.params.id, req.body, requestMeta(req)) });
  });

  router.get('/policies', async (req, res) => {
    res.json({ success: true, data: await policies.getFeePolicies(req.tenant) });
  });
  router.put('/policies', async (req, res) => {
    res.json({ success: true, data: await policies.updateFeePolicies(req.tenant, req.auth, req.body, requestMeta(req)) });
  });

  return router;
}
