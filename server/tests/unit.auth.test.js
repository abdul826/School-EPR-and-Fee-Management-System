import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config/env.js';
import { normalizePhone } from '../src/lib/phone.js';
import { parseIdentifier } from '../src/modules/auth/auth.service.js';
import { TEST_SECRETS } from './helpers/secrets.js';

describe('phone normalisation', () => {
  it('accepts common Indian mobile formats and returns E.164', () => {
    for (const input of ['9812345678', '98123 45678', '+91 98123-45678', '919812345678', '09812345678']) {
      expect(normalizePhone(input)).toBe('+919812345678');
    }
  });

  it('rejects landlines, short numbers and garbage', () => {
    for (const input of ['1234567890', '981234567', '98123456789', 'abc', '', null, '+1 415 555 0100', '{"$ne":1}']) {
      expect(normalizePhone(input)).toBeNull();
    }
  });
});

describe('login identifier parsing', () => {
  it('detects email vs phone', () => {
    expect(parseIdentifier(' Owner@School.TEST ')).toEqual({ field: 'email', value: 'owner@school.test' });
    expect(parseIdentifier('9812345678')).toEqual({ field: 'phone', value: '+919812345678' });
    expect(parseIdentifier('not-an-email@')).toBeNull();
    expect(parseIdentifier('hello')).toBeNull();
  });
});

describe('auth config guards', () => {
  it('requires both signing secrets with a minimum length', () => {
    expect(() => loadConfig({})).toThrow(/JWT_SCHOOL_SECRET/);
    expect(() => loadConfig({ JWT_SCHOOL_SECRET: 'short', JWT_PLATFORM_SECRET: TEST_SECRETS.JWT_PLATFORM_SECRET })).toThrow(/JWT_SCHOOL_SECRET/);
  });

  it('refuses identical school and platform secrets', () => {
    const same = TEST_SECRETS.JWT_SCHOOL_SECRET;
    expect(() => loadConfig({ JWT_SCHOOL_SECRET: same, JWT_PLATFORM_SECRET: same })).toThrow(/must be different/);
  });

  it('enforces production-only safety settings', () => {
    const KEY = 'production-integration-key-0123456789abcdef';
    expect(() => loadConfig({ ...TEST_SECRETS, NODE_ENV: 'production', INTEGRATION_ENCRYPTION_KEY: KEY, BCRYPT_COST: '10' })).toThrow(/BCRYPT_COST/);
    expect(() => loadConfig({ ...TEST_SECRETS, NODE_ENV: 'production', INTEGRATION_ENCRYPTION_KEY: KEY, COOKIE_SECURE: 'false' })).toThrow(/COOKIE_SECURE/);
    expect(() => loadConfig({ ...TEST_SECRETS, NODE_ENV: 'production' })).toThrow(/INTEGRATION_ENCRYPTION_KEY/);
    expect(loadConfig({ ...TEST_SECRETS, NODE_ENV: 'production', INTEGRATION_ENCRYPTION_KEY: KEY }).auth.cookieSecure).toBe(true);
    expect(loadConfig({ ...TEST_SECRETS, NODE_ENV: 'development' }).auth.cookieSecure).toBe(false);
  });

  it('keeps Razorpay in test mode unless the platform owner explicitly allows live', () => {
    expect(loadConfig({ ...TEST_SECRETS }).integrations.razorpay.allowLive).toBe(false);
    expect(loadConfig({ ...TEST_SECRETS, RAZORPAY_ALLOW_LIVE: 'true' }).integrations.razorpay.allowLive).toBe(true);
    expect(() => loadConfig({ ...TEST_SECRETS, INTEGRATION_ENCRYPTION_KEY: 'too-short' })).toThrow(/INTEGRATION_ENCRYPTION_KEY/);
  });
});
