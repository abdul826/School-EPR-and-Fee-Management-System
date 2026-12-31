import { Router } from 'express';
import { requestMeta } from '../../lib/audit.js';
import { csrfProtection } from '../../auth/csrf.js';
import { authenticate, requireRole } from '../../middleware/authenticate.js';
import * as students from './students.service.js';

/**
 * Students (FR-006…FR-010). Admins read and write; teachers read the students of
 * sections where they are class teacher (enforced in the service).
 */
export function studentRoutes(ctx) {
  const router = Router();
  router.use(csrfProtection(), authenticate(ctx));
  const staff = requireRole(...students.STAFF_ROLES);
  const readers = requireRole(...students.STAFF_ROLES, 'TEACHER');
  const meta = requestMeta;

  router.get('/', readers, async (req, res) => {
    const { items, meta: m } = await students.listStudents(req.tenant, req.auth, req.query);
    res.json({ success: true, data: items, meta: m });
  });
  router.post('/', staff, async (req, res) =>
    res.status(201).json({ success: true, data: await students.createStudent(ctx, req.tenant, req.auth, req.body, meta(req)) })
  );
  router.post('/roll-numbers', staff, async (req, res) =>
    res.json({ success: true, data: await students.assignRollNumbers(ctx, req.tenant, req.auth, req.body, meta(req)) })
  );
  router.get('/:id', readers, async (req, res) => res.json({ success: true, data: await students.getStudent(req.tenant, req.auth, req.params.id) }));
  router.patch('/:id', staff, async (req, res) =>
    res.json({ success: true, data: await students.updateStudent(ctx, req.tenant, req.auth, req.params.id, req.body, meta(req)) })
  );
  router.patch('/:id/enrollment', staff, async (req, res) =>
    res.json({ success: true, data: await students.updateEnrollment(ctx, req.tenant, req.auth, req.params.id, req.body, meta(req)) })
  );
  return router;
}
