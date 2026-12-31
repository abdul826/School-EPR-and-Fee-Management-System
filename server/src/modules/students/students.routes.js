import { Router } from 'express';
import { auditTenant, requestMeta } from '../../lib/audit.js';
import { csrfProtection } from '../../auth/csrf.js';
import { authenticate, requireRole } from '../../middleware/authenticate.js';
import * as students from './students.service.js';
import { bulkAddStudents, exportStudents, importStudents } from './studentTransfer.service.js';
import * as leaving from './leaving.service.js';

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
  router.get('/export', staff, async (req, res) => {
    const file = await exportStudents(req.tenant, req.auth, req.query);
    await auditTenant(req.tenant, meta(req), {
      action: 'STUDENTS_EXPORTED',
      actorId: req.auth.userId,
      actorRole: req.auth.role,
      entityType: 'Student',
      metadata: { format: req.query.format ?? 'csv', count: file.count },
    });
    res.set({ 'Content-Type': file.contentType, 'Content-Disposition': `attachment; filename="${file.filename}"`, 'Cache-Control': 'no-store' });
    res.send(file.body);
  });
  router.post('/import', staff, async (req, res) =>
    res.json({ success: true, data: await importStudents(ctx, req.tenant, req.auth, req.body, meta(req)) })
  );
  router.post('/bulk', staff, async (req, res) =>
    res.json({ success: true, data: await bulkAddStudents(ctx, req.tenant, req.auth, req.body, meta(req)) })
  );
  router.get('/:id', readers, async (req, res) => res.json({ success: true, data: await students.getStudent(req.tenant, req.auth, req.params.id) }));
  router.patch('/:id', staff, async (req, res) =>
    res.json({ success: true, data: await students.updateStudent(ctx, req.tenant, req.auth, req.params.id, req.body, meta(req)) })
  );
  router.patch('/:id/enrollment', staff, async (req, res) =>
    res.json({ success: true, data: await students.updateEnrollment(ctx, req.tenant, req.auth, req.params.id, req.body, meta(req)) })
  );
  router.post('/:id/leave', staff, async (req, res) => res.json({ success: true, data: await leaving.markLeft(ctx, req.tenant, req.auth, req.params.id, req.body, meta(req)) }));
  router.post('/:id/undo-leave', staff, async (req, res) => res.json({ success: true, data: await leaving.undoLeft(ctx, req.tenant, req.auth, req.params.id, req.body, meta(req)) }));
  router.post('/:id/tc', staff, async (req, res) => res.status(201).json({ success: true, data: await leaving.issueTc(ctx, req.tenant, req.auth, req.params.id, req.body, meta(req)) }));
  router.post('/:id/bonafide', staff, async (req, res) =>
    res.status(201).json({ success: true, data: await leaving.issueBonafide(ctx, req.tenant, req.auth, req.params.id, req.body, meta(req)) })
  );
  router.get('/:id/certificates', staff, async (req, res) => res.json({ success: true, data: await leaving.listCertificates(req.tenant, req.params.id) }));
  return router;
}

/** Issued certificates (print view data and cancellation). */
export function certificateRoutes(ctx) {
  const router = Router();
  router.use(csrfProtection(), authenticate(ctx), requireRole(...students.STAFF_ROLES));
  router.get('/:id', async (req, res) => res.json({ success: true, data: await leaving.getCertificate(req.tenant, req.params.id) }));
  router.post('/:id/cancel', async (req, res) =>
    res.json({ success: true, data: await leaving.cancelCertificate(req.tenant, req.auth, req.params.id, req.body, requestMeta(req)) })
  );
  return router;
}
