export const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])$/;

export const RESERVED_SLUGS = Object.freeze(
  new Set(['www', 'api', 'app', 'admin', 'platform', 'static', 'assets', 'mail', 'localhost'])
);

export function isValidSlug(slug) {
  return typeof slug === 'string' && SLUG_PATTERN.test(slug) && !RESERVED_SLUGS.has(slug);
}

export function normalizeSlug(input) {
  return String(input ?? '')
    .trim()
    .toLowerCase();
}

/** Database names are derived server-side only; request input never reaches this function. */
export function tenantDbNameFor(slug, prefix) {
  if (!isValidSlug(slug)) throw new Error(`Invalid school slug: ${slug}`);
  return `${prefix}${slug.replace(/-/g, '_')}`;
}

export function isValidTenantDbName(dbName, prefix) {
  if (typeof dbName !== 'string' || !dbName.startsWith(prefix)) return false;
  return /^[a-z0-9_]{3,30}$/.test(dbName.slice(prefix.length));
}

/**
 * Extracts the school slug from a Host header value.
 * `school-a.localhost:5173` with base `localhost` → `school-a`.
 * Returns null for the bare base domain, nested subdomains, reserved names or IPs.
 */
export function slugFromHostname(hostname, baseDomain) {
  if (!hostname || !baseDomain) return null;
  const host = String(hostname).toLowerCase().replace(/:\d+$/, '');
  const suffix = `.${baseDomain.toLowerCase()}`;
  if (!host.endsWith(suffix)) return null;
  const sub = host.slice(0, -suffix.length);
  if (!sub || sub.includes('.')) return null;
  return isValidSlug(sub) ? sub : null;
}
