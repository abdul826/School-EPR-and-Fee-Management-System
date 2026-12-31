import { Router } from 'express';

/** Public, non-sensitive branding of the resolved school (used by the SPA shell & public site). */
export function tenantRoutes() {
  const router = Router();

  router.get('/context', async (req, res) => {
    const { SchoolSettings } = req.tenant.models;
    const settings = await SchoolSettings.findOne({ singletonKey: 'settings' }).lean();
    const branding = settings?.branding ?? {};
    res.json({
      success: true,
      data: {
        slug: req.tenant.slug,
        branding: {
          name: branding.name ?? null,
          shortCode: branding.shortCode ?? null,
          tagline: branding.tagline ?? null,
          logoUrl: branding.logoUrl ?? null,
          primaryColor: branding.primaryColor ?? '#2563EB',
          address: branding.address ?? null,
          phone: branding.phone ?? null,
          email: branding.email ?? null,
          admissionsOpen: Boolean(branding.admissionsOpen),
          highlights: branding.highlights ?? [],
          leadership: branding.leadership ?? [],
        },
      },
    });
  });

  return router;
}
