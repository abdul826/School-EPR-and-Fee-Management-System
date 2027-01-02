import { Router } from 'express';
import { requestMeta } from '../../lib/audit.js';
import { csrfProtection } from '../../auth/csrf.js';
import { authenticate, requireRole } from '../../middleware/authenticate.js';
import * as exams from './exams.service.js';
import { STAFF_ROLES } from './scope.js';

const TEACHING = [...STAFF_ROLES, 'TEACHER'];

/** Grading policy (Q-06): a school setting, so the School Super Admin changes it; both admins read it. */
export function gradingRoutes(ctx) {
  const router = Router();
  router.use(csrfProtection(), authenticate(ctx));
  router.get('/', requireRole(...STAFF_ROLES), async (req, res) => {
    res.json({ success: true, data: await exams.getGrading(req.tenant) });
  });
  router.put('/', requireRole('SCHOOL_SUPER_ADMIN'), async (req, res) => {
    res.json({ success: true, data: await exams.updateGrading(req.tenant, req.auth, req.body, requestMeta(req)) });
  });
  return router;
}

/** Exams & results (FR-032…034): the office sets exams and publishes; teachers enter marks for what they teach. */
export function examRoutes(ctx) {
  const router = Router();
  router.use(csrfProtection(), authenticate(ctx));
  router.get('/', requireRole(...TEACHING), async (req, res) => {
    res.json({ success: true, data: await exams.listExams(req.tenant, req.auth, req.query) });
  });
  router.post('/', requireRole(...STAFF_ROLES), async (req, res) => {
    res.status(201).json({ success: true, data: await exams.createExam(req.tenant, req.auth, req.body, requestMeta(req)) });
  });
  router.get('/:id', requireRole(...TEACHING), async (req, res) => {
    res.json({ success: true, data: await exams.getExam(req.tenant, req.auth, req.params.id) });
  });
  router.patch('/:id', requireRole(...STAFF_ROLES), async (req, res) => {
    res.json({ success: true, data: await exams.updateExam(req.tenant, req.auth, req.params.id, req.body, requestMeta(req)) });
  });
  router.delete('/:id', requireRole(...STAFF_ROLES), async (req, res) => {
    res.json({ success: true, data: await exams.deleteExam(req.tenant, req.auth, req.params.id, requestMeta(req)) });
  });
  router.get('/:id/marks', requireRole(...TEACHING), async (req, res) => {
    res.json({ success: true, data: await exams.getMarksGrid(req.tenant, req.auth, req.params.id, req.query) });
  });
  router.put('/:id/marks', requireRole(...TEACHING), async (req, res) => {
    res.json({ success: true, data: await exams.saveMarks(ctx, req.tenant, req.auth, req.params.id, req.body, requestMeta(req)) });
  });
  router.get('/:id/results', requireRole(...TEACHING), async (req, res) => {
    res.json({ success: true, data: await exams.getResults(req.tenant, req.auth, req.params.id, req.query) });
  });
  const sendPdf = (res, name, pdf) => res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${name}"`, 'Cache-Control': 'private, no-store' }).send(pdf);
  router.get('/:id/print-list', requireRole(...STAFF_ROLES), async (req, res) => {
    res.json({ success: true, data: await exams.printList(req.tenant, req.params.id, req.query) });
  });
  router.get('/:id/report-cards/pdf', requireRole(...STAFF_ROLES), async (req, res) => {
    sendPdf(res, 'report-cards.pdf', await exams.reportCards(req.tenant, req.params.id, req.query));
  });
  router.get('/:id/admit-cards/pdf', requireRole(...STAFF_ROLES), async (req, res) => {
    sendPdf(res, 'admit-cards.pdf', await exams.admitCards(req.tenant, req.params.id, req.query));
  });
  router.post('/:id/publish', requireRole(...STAFF_ROLES), async (req, res) => {
    res.json({ success: true, data: await exams.publishExam(req.tenant, req.auth, req.params.id, requestMeta(req)) });
  });
  router.post('/:id/unpublish', requireRole(...STAFF_ROLES), async (req, res) => {
    res.json({ success: true, data: await exams.unpublishExam(req.tenant, req.auth, req.params.id, req.body, requestMeta(req)) });
  });
  return router;
}
