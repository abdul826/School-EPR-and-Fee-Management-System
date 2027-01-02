import { Router } from 'express';
import { requestMeta } from '../../lib/audit.js';
import { csrfProtection } from '../../auth/csrf.js';
import { authenticate, requireRole } from '../../middleware/authenticate.js';
import { STAFF_ROLES } from './scope.js';
import * as work from './homework.service.js';
import * as portal from './portalAcademics.service.js';
import { teacherOverview } from './teacherPortal.service.js';

const TEACHING = [...STAFF_ROLES, 'TEACHER'];

/** Homework (FR-037): posted by teachers for what they teach (or the office); read by the class's teachers. */
export function homeworkRoutes(ctx) {
  const router = Router();
  router.use(csrfProtection(), authenticate(ctx), requireRole(...TEACHING));
  router.get('/', async (req, res) => {
    res.json({ success: true, data: await work.listHomework(req.tenant, req.auth, req.query) });
  });
  router.post('/', async (req, res) => {
    res.status(201).json({ success: true, data: await work.createHomework(req.tenant, req.auth, req.body, requestMeta(req)) });
  });
  router.delete('/:id', async (req, res) => {
    res.json({ success: true, data: await work.deleteHomework(req.tenant, req.auth, req.params.id, requestMeta(req)) });
  });
  return router;
}

/** Weekly conduct (FR-038): the class teacher rates their own section; the office can for any section. */
export function conductRoutes(ctx) {
  const router = Router();
  router.use(csrfProtection(), authenticate(ctx), requireRole(...TEACHING));
  router.get('/', async (req, res) => {
    res.json({ success: true, data: await work.getConduct(req.tenant, req.auth, req.query) });
  });
  router.put('/', async (req, res) => {
    res.json({ success: true, data: await work.saveConduct(req.tenant, req.auth, req.body, requestMeta(req)) });
  });
  return router;
}

/** What a parent (or a student, for themselves) sees about a child: read only, published data only. */
export function portalAcademicRoutes(ctx) {
  const router = Router();
  router.use(csrfProtection(), authenticate(ctx), requireRole('PARENT', 'STUDENT'));
  const send = (fn) => async (req, res) => res.json({ success: true, data: await fn(req) });
  router.get('/children', send((req) => portal.listChildren(req.tenant, req.auth)));
  router.get('/children/:id/attendance', send((req) => portal.attendance(req.tenant, req.auth, req.params.id, req.query.month)));
  router.get('/children/:id/homework', send((req) => portal.homework(req.tenant, req.auth, req.params.id)));
  router.get('/children/:id/conduct', send((req) => portal.conduct(req.tenant, req.auth, req.params.id)));
  router.get('/children/:id/results', send((req) => portal.results(req.tenant, req.auth, req.params.id)));
  router.get('/children/:id/exam-schedule', send((req) => portal.examSchedule(req.tenant, req.auth, req.params.id)));
  router.get('/children/:id/timetable', send((req) => portal.timetable(req.tenant, req.auth, req.params.id)));
  router.get('/children/:id/report-cards/pdf', async (req, res) => {
    const pdf = await portal.reportCardPdf(req.tenant, req.auth, req.params.id);
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': 'inline; filename="report-card.pdf"', 'Cache-Control': 'private, no-store' }).send(pdf);
  });
  return router;
}

/** The teacher's own sections and subjects (class teacher of, or teaching through the timetable). TEACHER only. */
export function teacherPortalRoutes(ctx) {
  const router = Router();
  router.use(csrfProtection(), authenticate(ctx), requireRole('TEACHER'));
  router.get('/overview', async (req, res) => {
    res.json({ success: true, data: await teacherOverview(req.tenant, req.auth) });
  });
  return router;
}
