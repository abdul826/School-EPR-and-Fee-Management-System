import { Errors } from '../lib/errors.js';
import { normalizeSlug, slugFromHostname, isValidSlug } from '../tenancy/slug.js';

/**
 * Resolves the school for this request from a trusted source (Host header),
 * loads its platform record and attaches `req.tenant` (DB handle + models).
 * Database names are only ever read from the platform record.
 */
export function resolveTenant({ directory, connections, baseDomain, allowTenantHeader }) {
  return async (req, _res, next) => {
    const hostSlug = slugFromHostname(req.hostname, baseDomain);
    const headerValue = req.get('x-tenant-slug');
    let slug = hostSlug;

    if (allowTenantHeader && headerValue !== undefined) {
      const headerSlug = normalizeSlug(headerValue);
      if (hostSlug && headerSlug !== hostSlug) return next(Errors.tenantAmbiguous());
      slug = headerSlug;
    }

    if (!slug) return next(Errors.tenantRequired());
    if (!isValidSlug(slug)) return next(Errors.tenantNotFound());

    const school = await directory.findBySlug(slug);
    if (!school) return next(Errors.tenantNotFound());
    if (school.status === 'SUSPENDED') return next(Errors.tenantSuspended());
    if (school.status !== 'ACTIVE') return next(Errors.tenantNotFound());

    req.tenant = connections.getContext(school);
    next();
  };
}
