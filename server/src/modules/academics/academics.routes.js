import { Router } from 'express';
import { requestMeta } from '../../lib/audit.js';
import { csrfProtection } from '../../auth/csrf.js';
import { authenticate, requireRole } from '../../middleware/authenticate.js';
import * as academics from './academics.service.js';

const STAFF = ['SCHOOL_SUPER_ADMIN', 'SCHOOL_ADMIN'];

/**
 * Academic masters: sessions, classes, sections, subjects (FR-006/009 prerequisites).
 * Both school admin roles manage them; the final class / session start month are
 * school settings and therefore School Super Admin only (roles matrix).
 */
export function academicRoutes(ctx) {
  const router = Router();
  // Guards are attached per route (not router.use) because this router is mounted at the
  // tenant root; unrelated unknown paths must still fall through to 404.
  const staff = [csrfProtection(), authenticate(ctx), requireRole(...STAFF)];
  const includeInactive = (req) => req.query.includeInactive === 'true';

  router.get('/academic-years', staff, async (req, res) => {
    res.json({ success: true, data: await academics.listAcademicYears(req.tenant) });
  });
  router.post('/academic-years', staff, async (req, res) => {
    res.status(201).json({ success: true, data: await academics.createAcademicYear(ctx, req.tenant, req.auth, req.body, requestMeta(req)) });
  });
  router.post('/academic-years/:id/make-current', staff, async (req, res) => {
    res.json({ success: true, data: await academics.setCurrentAcademicYear(ctx, req.tenant, req.auth, req.params.id, requestMeta(req)) });
  });

  router.get('/classes', staff, async (req, res) => {
    res.json({ success: true, data: await academics.listClasses(req.tenant, { includeInactive: includeInactive(req) }) });
  });
  router.post('/classes', staff, async (req, res) => {
    res.status(201).json({ success: true, data: await academics.createClasses(ctx, req.tenant, req.auth, req.body, requestMeta(req)) });
  });
  router.put('/classes/order', staff, async (req, res) => {
    res.json({ success: true, data: await academics.reorderClasses(ctx, req.tenant, req.auth, req.body, requestMeta(req)) });
  });
  router.patch('/classes/:id', staff, async (req, res) => {
    res.json({ success: true, data: await academics.updateClass(req.tenant, req.auth, req.params.id, req.body, requestMeta(req)) });
  });
  router.post('/classes/:id/sections', staff, async (req, res) => {
    res.status(201).json({ success: true, data: await academics.createSection(req.tenant, req.auth, req.params.id, req.body, requestMeta(req)) });
  });
  router.patch('/sections/:id', staff, async (req, res) => {
    res.json({ success: true, data: await academics.updateSection(req.tenant, req.auth, req.params.id, req.body, requestMeta(req)) });
  });

  router.get('/subjects', staff, async (req, res) => {
    res.json({ success: true, data: await academics.listSubjects(req.tenant, { includeInactive: includeInactive(req) }) });
  });
  router.post('/subjects', staff, async (req, res) => {
    res.status(201).json({ success: true, data: await academics.createSubject(req.tenant, req.auth, req.body, requestMeta(req)) });
  });
  router.patch('/subjects/:id', staff, async (req, res) => {
    res.json({ success: true, data: await academics.updateSubject(req.tenant, req.auth, req.params.id, req.body, requestMeta(req)) });
  });

  router.get('/settings/academic', staff, async (req, res) => {
    res.json({ success: true, data: await academics.getAcademicSettings(req.tenant) });
  });
  router.put('/settings/academic', staff, requireRole('SCHOOL_SUPER_ADMIN'), async (req, res) => {
    res.json({ success: true, data: await academics.updateAcademicSettings(req.tenant, req.auth, req.body, requestMeta(req)) });
  });

  return router;
}
