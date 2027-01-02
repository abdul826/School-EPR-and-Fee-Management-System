import { Router } from 'express';
import { requestMeta } from '../../lib/audit.js';
import { csrfProtection } from '../../auth/csrf.js';
import { authenticate, requireRole } from '../../middleware/authenticate.js';
import { STAFF_ROLES } from './scope.js';
import * as timetable from './timetable.service.js';

const TEACHING = [...STAFF_ROLES, 'TEACHER'];

/** Timetable (FR-036): the office edits; a teacher reads only their own sections and their own timetable. */
export function timetableRoutes(ctx) {
  const router = Router();
  router.use(csrfProtection(), authenticate(ctx));
  router.get('/section/:sectionId', requireRole(...TEACHING), async (req, res) => {
    res.json({ success: true, data: await timetable.sectionTimetable(req.tenant, req.auth, req.params.sectionId) });
  });
  router.get('/teacher/:staffId', requireRole(...TEACHING), async (req, res) => {
    res.json({ success: true, data: await timetable.teacherTimetable(req.tenant, req.auth, req.params.staffId) });
  });
  router.put('/slots', requireRole(...STAFF_ROLES), async (req, res) => {
    res.json({ success: true, data: await timetable.setSlot(req.tenant, req.auth, req.body, requestMeta(req)) });
  });
  router.delete('/slots', requireRole(...STAFF_ROLES), async (req, res) => {
    res.json({ success: true, data: await timetable.clearSlot(req.tenant, req.auth, req.query, requestMeta(req)) });
  });
  return router;
}

/** Substitution / cover (FR-036): office only. */
export function substitutionRoutes(ctx) {
  const router = Router();
  router.use(csrfProtection(), authenticate(ctx), requireRole(...STAFF_ROLES));
  router.get('/', async (req, res) => {
    res.json({ success: true, data: await timetable.coverPlan(req.tenant, req.query) });
  });
  router.post('/', async (req, res) => {
    res.status(201).json({ success: true, data: await timetable.assignCover(req.tenant, req.auth, req.body, requestMeta(req)) });
  });
  router.delete('/:id', async (req, res) => {
    res.json({ success: true, data: await timetable.removeCover(req.tenant, req.auth, req.params.id, requestMeta(req)) });
  });
  return router;
}
