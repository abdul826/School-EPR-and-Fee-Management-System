import { Router } from 'express';
import { requestMeta } from '../../lib/audit.js';
import { csrfProtection } from '../../auth/csrf.js';
import { authenticate, requireRole } from '../../middleware/authenticate.js';
import { getAdmission, listAdmissions, updateAdmissionStatus } from './admissions.service.js';
import { convertApplication } from '../students/students.service.js';

/** Admissions queue for school staff (FR-002). */
export function admissionRoutes(ctx) {
  const router = Router();
  router.use(csrfProtection(), authenticate(ctx), requireRole('SCHOOL_SUPER_ADMIN', 'SCHOOL_ADMIN'));

  router.get('/', async (req, res) => {
    const { items, meta } = await listAdmissions(req.tenant, req.query);
    res.json({ success: true, data: items, meta });
  });

  router.get('/:id', async (req, res) => {
    res.json({ success: true, data: await getAdmission(req.tenant, req.params.id) });
  });

  router.patch('/:id', async (req, res) => {
    const data = await updateAdmissionStatus(req.tenant, req.auth, req.params.id, req.body, requestMeta(req));
    res.json({ success: true, data });
  });

  router.post('/:id/convert', async (req, res) => {
    const data = await convertApplication(ctx, req.tenant, req.auth, req.params.id, req.body, requestMeta(req));
    res.status(201).json({ success: true, data });
  });

  return router;
}
