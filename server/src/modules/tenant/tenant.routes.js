import { Router } from 'express';
import { brandingView } from '../settings/settings.service.js';

/** Public, non-sensitive branding of the resolved school (used by the SPA shell & public site). */
export function tenantRoutes() {
  const router = Router();

  router.get('/context', async (req, res) => {
    const { SchoolSettings } = req.tenant.models;
    const settings = await SchoolSettings.findOne({ singletonKey: 'settings' }).lean();
    res.json({ success: true, data: { slug: req.tenant.slug, branding: brandingView(settings?.branding ?? {}) } });
  });

  return router;
}