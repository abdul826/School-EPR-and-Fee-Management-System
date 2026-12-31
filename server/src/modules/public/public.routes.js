import { Router } from 'express';
import { requestMeta } from '../../lib/audit.js';
import { brandingView, loadSettings, publicSiteView } from '../settings/settings.service.js';
import { submitPublicAdmission } from '../admissions/admissions.service.js';

/** Anonymous public-website endpoints (no cookies, no CSRF). Only non-sensitive data. */
export function publicRoutes(ctx) {
  const router = Router();

  router.get('/school-info', async (req, res) => {
    const settings = await loadSettings(req.tenant);
    res.set('Cache-Control', 'no-cache');
    res.json({
      success: true,
      data: { slug: req.tenant.slug, branding: brandingView(settings.branding), publicSite: publicSiteView(settings.publicSite) },
    });
  });

  router.post('/admissions', async (req, res) => {
    const result = await submitPublicAdmission(ctx, req.tenant, req.body, requestMeta(req));
    res.status(201).json({ success: true, data: result });
  });

  return router;
}
