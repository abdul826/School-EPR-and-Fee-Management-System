import { describe, expect, it } from 'vitest';
import {
  isValidSlug,
  isValidTenantDbName,
  slugFromHostname,
  tenantDbNameFor,
} from '../src/tenancy/slug.js';
import { platformKey, tenantKey } from '../src/lib/redis.js';
import { loadConfig } from '../src/config/env.js';
import { buildOriginChecker } from '../src/app.js';
import { TEST_SECRETS } from './helpers/secrets.js';

describe('slug & host parsing', () => {
  it('extracts a single-level subdomain of the base domain', () => {
    expect(slugFromHostname('school-a.localhost', 'localhost')).toBe('school-a');
    expect(slugFromHostname('School-A.LOCALHOST:5173', 'localhost')).toBe('school-a');
    expect(slugFromHostname('greenfield.erp.example.com', 'erp.example.com')).toBe('greenfield');
  });

  it('rejects bare domain, nested subdomains, reserved names, foreign domains and IPs', () => {
    expect(slugFromHostname('localhost', 'localhost')).toBeNull();
    expect(slugFromHostname('a.b.localhost', 'localhost')).toBeNull();
    expect(slugFromHostname('admin.localhost', 'localhost')).toBeNull();
    expect(slugFromHostname('platform.localhost', 'localhost')).toBeNull();
    expect(slugFromHostname('school-a.evil.com', 'localhost')).toBeNull();
    expect(slugFromHostname('127.0.0.1', 'localhost')).toBeNull();
    expect(slugFromHostname('', 'localhost')).toBeNull();
  });

  it('validates slugs strictly', () => {
    expect(isValidSlug('school-a')).toBe(true);
    for (const bad of ['a', '-abc', 'abc-', 'ab_c', 'ABC', '../etc', 'erp_platform', 'x'.repeat(31), 'admin']) {
      expect(isValidSlug(bad)).toBe(false);
    }
  });

  it('derives DB names server-side and validates them against the prefix', () => {
    expect(tenantDbNameFor('school-a', 'erp_t_')).toBe('erp_t_school_a');
    expect(() => tenantDbNameFor('../admin', 'erp_t_')).toThrow();
    expect(isValidTenantDbName('erp_t_school_a', 'erp_t_')).toBe(true);
    expect(isValidTenantDbName('erp_platform', 'erp_t_')).toBe(false);
    expect(isValidTenantDbName('admin', 'erp_t_')).toBe(false);
    expect(isValidTenantDbName('erp_t_a.b', 'erp_t_')).toBe(false);
  });
});

describe('redis key namespacing', () => {
  const tid = '65f0c0ffee0000000000000a';

  it('prefixes tenant keys with the tenant id', () => {
    expect(tenantKey('erp', tid, 'login', '9800000000')).toBe(`erp:t:${tid}:login:9800000000`);
    expect(platformKey('erp', 'schools', 'school-a')).toBe('erp:p:schools:school-a');
  });

  it('rejects invalid tenant ids and key segments (no wildcards / separators)', () => {
    expect(() => tenantKey('erp', 'school-a', 'x')).toThrow();
    expect(() => tenantKey('erp', tid, '*')).toThrow();
    expect(() => tenantKey('erp', tid, 'a:b')).toThrow();
    expect(() => tenantKey('erp', tid)).toThrow();
  });
});

describe('config', () => {
  it('refuses the tenant header override in production', () => {
    expect(() => loadConfig({ ...TEST_SECRETS, NODE_ENV: 'production', ALLOW_TENANT_HEADER: 'true' })).toThrow(/ALLOW_TENANT_HEADER/);
  });

  it('rejects unsafe DB name settings', () => {
    expect(() => loadConfig({ ...TEST_SECRETS, PLATFORM_DB_NAME: 'bad name' })).toThrow();
    expect(() => loadConfig({ ...TEST_SECRETS, TENANT_DB_PREFIX: 'no_trailing' })).toThrow();
  });

  it('rejects a platform DB name that falls inside the tenant DB prefix', () => {
    expect(() => loadConfig({ ...TEST_SECRETS, PLATFORM_DB_NAME: 'erp_t_platform', TENANT_DB_PREFIX: 'erp_t_' })).toThrow(/PLATFORM_DB_NAME/);
  });
});

describe('CORS origin checker', () => {
  const dev = buildOriginChecker({ origins: [], baseDomain: 'localhost', isProduction: false });
  const prod = buildOriginChecker({ origins: [], baseDomain: 'erp.example.com', isProduction: true });

  it('allows the base domain and single-level school subdomains', () => {
    expect(dev('http://localhost:5173')).toBe(true);
    expect(dev('http://school-a.localhost:5173')).toBe(true);
    expect(prod('https://school-a.erp.example.com')).toBe(true);
  });

  it('rejects foreign, nested and insecure production origins', () => {
    expect(dev('http://evil.com')).toBe(false);
    expect(dev('http://a.b.localhost')).toBe(false);
    expect(prod('http://school-a.erp.example.com')).toBe(false);
    expect(prod('https://erp.example.com.evil.com')).toBe(false);
  });
});
