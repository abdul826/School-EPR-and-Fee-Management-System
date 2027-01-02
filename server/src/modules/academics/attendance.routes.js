import { Router } from 'express';
import { requestMeta } from '../../lib/audit.js';
import { csrfProtection } from '../../auth/csrf.js';
import { authenticate, requireRole } from '../../middleware/authenticate.js';
import * as attendance from './attendance.service.js';
import { STAFF_ROLES } from './scope.js';

const TEACHING = [...STAFF_ROLES, 'TEACHER'];

/** Holidays (FR-030): the office sets them; teachers can see them. */
export function holidayRoutes(ctx) {
  const router = Router();
  router.use(csrfProtection(), authenticate(ctx));
  router.get('/', requireRole(...TEACHING), async (req, res) => {
    res.json({ success: true, data: await attendance.listHolidays(req.tenant, req.query) });
  });
  router.post('/', requireRole(...STAFF_ROLES), async (req, res) => {
    res.status(201).json({ success: true, data: await attendance.createHoliday(req.tenant, req.auth, req.body, requestMeta(req)) });
  });
  router.delete('/:id', requireRole(...STAFF_ROLES), async (req, res) => {
    res.json({ success: true, data: await attendance.deleteHoliday(req.tenant, req.auth, req.params.id, requestMeta(req)) });
  });
  return router;
}

/** Attendance (FR-029): class teachers for their own section, school admins for all; staff attendance by the office. */
export function attendanceRoutes(ctx) {
  const router = Router();
  router.use(csrfProtection(), authenticate(ctx));
  router.get('/students', requireRole(...TEACHING), async (req, res) => {
    res.json({ success: true, data: await attendance.getRoster(req.tenant, req.auth, req.query) });
  });
  router.put('/students', requireRole(...TEACHING), async (req, res) => {
    res.json({ success: true, data: await attendance.markAttendance(req.tenant, req.auth, req.body, requestMeta(req)) });
  });
  router.get('/register', requireRole(...TEACHING), async (req, res) => {
    res.json({ success: true, data: await attendance.monthlyRegister(req.tenant, req.auth, req.query) });
  });
  router.get('/register/pdf', requireRole(...TEACHING), async (req, res) => {
    const pdf = await attendance.registerPdf(req.tenant, req.auth, req.query);
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': 'inline; filename="attendance-register.pdf"', 'Cache-Control': 'private, no-store' }).send(pdf);
  });
  router.get('/staff', requireRole(...STAFF_ROLES), async (req, res) => {
    res.json({ success: true, data: await attendance.getStaffAttendance(req.tenant, req.query) });
  });
  router.put('/staff', requireRole(...STAFF_ROLES), async (req, res) => {
    res.json({ success: true, data: await attendance.markStaffAttendance(req.tenant, req.auth, req.body, requestMeta(req)) });
  });
  return router;
}
