import { Router } from 'express';
import { z } from 'zod';
import { requestMeta } from '../../lib/audit.js';
import { Errors } from '../../lib/errors.js';
import { OBJECT_ID_PATTERN, parseWith } from '../../lib/validate.js';
import { csrfProtection, issueCsrfToken } from '../../auth/csrf.js';
import { clearSessionCookies, setSessionCookies } from '../../auth/realms.js';
import { authenticatePlatform, requirePlatformHost } from '../../middleware/authenticate.js';
import { onboardSchool, setSchoolStatus } from '../../services/onboarding.service.js';
import { SCHOOL_STATUSES } from '../../db/platform/models.js';
import { changePassword, login, logout, platformRealm as realm, publicAdmin, refresh } from './platformAuth.service.js';

const listSchoolsQuery = z.object({
  status: z.enum(SCHOOL_STATUSES).optional(),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const auditQuery = z.object({
  tenantId: z.string().regex(OBJECT_ID_PATTERN).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function publicSchool(school) {
  return {
    id: String(school._id),
    slug: school.slug,
    name: school.name,
    dbName: school.dbName,
    status: school.status,
    contact: school.contact ?? {},
    plan: school.plan,
    suspendedReason: school.suspendedReason ?? null,
    activatedAt: school.activatedAt ?? null,
    createdAt: school.createdAt,
  };
}

/** Platform console API, mounted at `/api/v1/platform` and served only on the platform host. */
export function platformRoutes(ctx) {
  const { config } = ctx;
  const router = Router();
  router.use(requirePlatformHost(config.tenancy.baseDomain));

  router.get('/auth/csrf', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ success: true, data: { csrfToken: issueCsrfToken(req, res, config) } });
  });
  router.use(csrfProtection());

  router.post('/auth/login', async (req, res) => {
    const result = await login(ctx, req.body, requestMeta(req));
    setSessionCookies(res, realm, config, result);
    issueCsrfToken(req, res, config, { rotate: true });
    res.json({ success: true, data: { admin: publicAdmin(result.admin) } });
  });

  router.post('/auth/refresh', async (req, res) => {
    try {
      const result = await refresh(ctx, req.cookies?.[realm.refreshCookie], requestMeta(req));
      if (result.status === 'ROTATED') setSessionCookies(res, realm, config, result);
      res.json({ success: true, data: { rotated: result.status === 'ROTATED' } });
    } catch (err) {
      clearSessionCookies(res, realm, config);
      throw err;
    }
  });

  router.post('/auth/logout', async (req, res) => {
    await logout(ctx, req.cookies?.[realm.refreshCookie], requestMeta(req));
    clearSessionCookies(res, realm, config);
    res.json({ success: true, data: null });
  });

  const pendingOk = authenticatePlatform(ctx, { allowPendingPasswordChange: true });
  router.get('/auth/me', pendingOk, (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ success: true, data: { admin: publicAdmin(req.auth.admin) } });
  });
  router.post('/auth/change-password', pendingOk, async (req, res) => {
    const result = await changePassword(ctx, req.auth.admin, req.body, requestMeta(req));
    setSessionCookies(res, realm, config, result);
    res.json({ success: true, data: { admin: publicAdmin(result.admin) } });
  });

  router.use(authenticatePlatform(ctx));
  const auditMeta = (req) => ({ ...requestMeta(req), actorId: req.auth.adminId });

  router.get('/schools', async (req, res) => {
    const { status, q, page, limit } = parseWith(listSchoolsQuery, req.query);
    const filter = {};
    if (status) filter.status = status;
    if (q) {
      const pattern = new RegExp(escapeRegex(q), 'i');
      filter.$or = [{ name: pattern }, { slug: pattern }];
    }
    const { School } = ctx.platformModels;
    const [items, total] = await Promise.all([
      School.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      School.countDocuments(filter),
    ]);
    res.json({ success: true, data: items.map(publicSchool), meta: { page, limit, total } });
  });

  router.post('/schools', async (req, res) => {
    const body = req.body ?? {};
    const result = await onboardSchool(ctx, { ...body, actor: req.auth.admin.email }, auditMeta(req));
    res.status(201).json({
      success: true,
      data: {
        school: publicSchool(result.school),
        adminUserId: result.adminUserId,
        // Shown once so the operator can hand it over; the school must change it at first login.
        temporaryPassword: result.temporaryPassword ?? null,
      },
    });
  });

  router.patch('/schools/:id/status', async (req, res) => {
    if (!OBJECT_ID_PATTERN.test(req.params.id)) throw Errors.tenantNotFound();
    const school = await setSchoolStatus(
      ctx,
      { schoolId: req.params.id, status: req.body?.status, reason: req.body?.reason, actor: req.auth.admin.email },
      auditMeta(req)
    );
    res.json({ success: true, data: publicSchool(school) });
  });

  router.get('/audit-logs', async (req, res) => {
    const { tenantId, page, limit } = parseWith(auditQuery, req.query);
    const filter = tenantId ? { tenantId } : {};
    const { PlatformAuditLog } = ctx.platformModels;
    const [items, total] = await Promise.all([
      PlatformAuditLog.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      PlatformAuditLog.countDocuments(filter),
    ]);
    res.json({
      success: true,
      data: items.map((i) => ({
        id: String(i._id),
        actor: i.actor,
        action: i.action,
        tenantId: i.tenantId ? String(i.tenantId) : null,
        metadata: i.metadata ?? null,
        ip: i.ip ?? null,
        createdAt: i.createdAt,
      })),
      meta: { page, limit, total },
    });
  });

  return router;
}
