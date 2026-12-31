import { Router } from 'express';
import { requestMeta } from '../../lib/audit.js';
import { csrfProtection } from '../../auth/csrf.js';
import { authenticate, requireRole } from '../../middleware/authenticate.js';
import { getBrandingSettings, updateBrandingSettings } from './settings.service.js';

/** School settings. Branding: SCHOOL_SUPER_ADMIN edits, SCHOOL_ADMIN reads (roles matrix). */
export function settingsRoutes(ctx) {
  const router = Router();
  router.use(csrfProtection(), authenticate(ctx));

  router.get('/branding', requireRole('SCHOOL_SUPER_ADMIN', 'SCHOOL_ADMIN'), async (req, res) => {
    res.json({ success: true, data: await getBrandingSettings(req.tenant) });
  });

  router.put('/branding', requireRole('SCHOOL_SUPER_ADMIN'), async (req, res) => {
    res.json({ success: true, data: await updateBrandingSettings(req.tenant, req.auth, req.body, requestMeta(req)) });
  });

  return router;
}
