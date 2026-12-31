import { z } from 'zod';
import { auditTenant } from '../../lib/audit.js';
import { Errors } from '../../lib/errors.js';
import { normalizePhone } from '../../lib/phone.js';
import { parseWith } from '../../lib/validate.js';

/** '', whitespace-only and null become undefined, so optional fields can be cleared and GET output can be sent back as-is. */
const optionalText = (max) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : undefined));

const httpsUrl = z
  .string()
  .trim()
  .max(500)
  .nullish()
  .transform((v) => (v ? v : undefined))
  .refine((v) => v === undefined || /^https:\/\/[^\s]+$/i.test(v), 'Logo URL must start with https://');

export const brandingUpdateSchema = z.object({
  branding: z.object({
    name: z.string().trim().min(2).max(150),
    shortCode: z
      .string()
      .trim()
      .max(4)
      .nullish()
      .transform((v) => (v ? v.toUpperCase() : undefined))
      .refine((v) => v === undefined || /^[A-Z0-9]{1,4}$/.test(v), 'Short code: up to 4 letters/digits'),
    tagline: optionalText(200),
    logoUrl: httpsUrl,
    primaryColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Colour must look like #2563EB').default('#2563EB'),
    address: optionalText(300),
    phone: z
      .string()
      .trim()
      .max(20)
      .nullish()
      .transform((value, ctx) => {
        if (!value) return undefined;
        const phone = normalizePhone(value);
        if (!phone) ctx.addIssue({ code: 'custom', message: 'Enter a valid 10-digit Indian mobile number' });
        return phone ?? undefined;
      }),
    email: z
      .union([z.literal(''), z.email()])
      .nullish()
      .transform((v) => (v ? v.toLowerCase() : undefined)),
    admissionsOpen: z.boolean().default(false),
    highlights: z.array(z.string().trim().min(1).max(40)).max(8).default([]),
    leadership: z
      .array(
        z.object({
          role: z.string().trim().min(1).max(60),
          name: z.string().trim().min(1).max(120),
          bio: optionalText(300),
        })
      )
      .max(4)
      .default([]),
  }),
  publicSite: z
    .object({
      aboutTitle: optionalText(120),
      aboutText: optionalText(2000),
      whyUsTitle: optionalText(120),
      whyUs: z
        .array(z.object({ title: z.string().trim().min(1).max(80), text: optionalText(300) }))
        .max(8)
        .default([]),
      feesNote: optionalText(1000),
    })
    .default({ whyUs: [] }),
});

export function brandingView(branding = {}) {
  return {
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
    leadership: (branding.leadership ?? []).map((l) => ({ role: l.role, name: l.name, bio: l.bio ?? null })),
  };
}

export function publicSiteView(publicSite = {}) {
  return {
    aboutTitle: publicSite.aboutTitle ?? null,
    aboutText: publicSite.aboutText ?? null,
    whyUsTitle: publicSite.whyUsTitle ?? null,
    whyUs: (publicSite.whyUs ?? []).map((w) => ({ title: w.title, text: w.text ?? null })),
    feesNote: publicSite.feesNote ?? null,
  };
}

export async function loadSettings(tenant) {
  const settings = await tenant.models.SchoolSettings.findOne({ singletonKey: 'settings' }).lean();
  if (!settings) throw Errors.notFound('School settings are missing');
  return settings;
}

export async function getBrandingSettings(tenant) {
  const settings = await loadSettings(tenant);
  return { branding: brandingView(settings.branding), publicSite: publicSiteView(settings.publicSite) };
}

/** Replaces branding + public-site content (SCHOOL_SUPER_ADMIN). Audited with the list of changed fields. */
export async function updateBrandingSettings(tenant, actor, input, meta) {
  const data = parseWith(brandingUpdateSchema, input);
  const before = await getBrandingSettings(tenant);

  const updated = await tenant.models.SchoolSettings.findOneAndUpdate(
    { singletonKey: 'settings' },
    { $set: { branding: data.branding, publicSite: data.publicSite } },
    { returnDocument: 'after', runValidators: true }
  ).lean();
  const after = { branding: brandingView(updated.branding), publicSite: publicSiteView(updated.publicSite) };

  const changed = [];
  for (const section of ['branding', 'publicSite']) {
    for (const key of Object.keys(after[section])) {
      if (JSON.stringify(before[section][key]) !== JSON.stringify(after[section][key])) changed.push(`${section}.${key}`);
    }
  }
  await auditTenant(tenant, meta, {
    action: 'SETTINGS_BRANDING_UPDATED',
    actorId: actor.userId,
    actorRole: actor.role,
    entityType: 'SchoolSettings',
    metadata: { changed },
  });
  return after;
}
