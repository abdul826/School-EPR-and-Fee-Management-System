import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { RefreshSessionStore } from '../src/auth/refreshSessions.js';
import { createApp } from '../src/app.js';
import { onboardSchool } from '../src/services/onboarding.service.js';
import { resolveTenant } from '../src/middleware/tenantResolver.js';
import { authenticate, requireRole } from '../src/middleware/authenticate.js';
import { errorHandler } from '../src/middleware/errorHandler.js';
import { ADMIN_PASSWORD, createTestContext, schoolInput } from './helpers/testContext.js';
import { BrowserClient, createSchoolUser } from './helpers/http.js';

const NEW_PASSWORD = 'N3wSecurePass!';
const HOST_A = 'school-a.localhost';
const HOST_B = 'school-b.localhost';

let ctx;
let app;
let schoolA;
let schoolB;
let tenantA;
let tenantB;

/** Small app exposing an authenticated, role-guarded probe route behind the real middleware. */
function probeApp(context) {
  const probe = express();
  probe.use(cookieParser());
  probe.use(
    resolveTenant({
      directory: context.directory,
      connections: context.connections,
      baseDomain: context.config.tenancy.baseDomain,
      allowTenantHeader: false,
    })
  );
  probe.get('/any', authenticate(context), (req, res) => res.json({ role: req.auth.role }));
  probe.get('/super-only', authenticate(context), requireRole('SCHOOL_SUPER_ADMIN'), (_req, res) => res.json({ ok: true }));
  probe.use(errorHandler({ logger: context.logger, isProduction: false }));
  return probe;
}

beforeAll(async () => {
  ctx = await createTestContext();
  app = createApp(ctx);
  schoolA = (await onboardSchool(ctx, schoolInput('school-a', 'Alpha Public School'))).school;
  schoolB = (await onboardSchool(ctx, schoolInput('school-b', 'Beta Convent School'))).school;
  tenantA = ctx.connections.getContext(schoolA);
  tenantB = ctx.connections.getContext(schoolB);
});

afterAll(async () => {
  await ctx?.cleanup();
});

function probe(client, path) {
  const probeClient = new BrowserClient(probeApp(ctx), client.host);
  probeClient.jar = client.jar;
  return probeClient.get(path);
}

describe('login', () => {
  it('requires a CSRF token', async () => {
    const res = await new BrowserClient(app, HOST_A).post('/api/v1/auth/login', {
      identifier: 'owner@school-a.test',
      password: ADMIN_PASSWORD,
    });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CSRF_INVALID');
  });

  it('logs in by email and sets HttpOnly, SameSite=Lax session cookies on scoped paths', async () => {
    const client = new BrowserClient(app, HOST_A);
    const res = await client.login('Owner@School-A.test', ADMIN_PASSWORD);
    expect(res.status).toBe(200);
    expect(res.body.data.user).toMatchObject({ role: 'SCHOOL_SUPER_ADMIN', mustChangePassword: true });
    expect(res.body.data.user.passwordHash).toBeUndefined();

    const access = client.cookieAttributes('erp_at');
    const refreshCookie = client.cookieAttributes('erp_rt');
    expect(access).toMatch(/HttpOnly/);
    expect(access).toMatch(/SameSite=Lax/);
    expect(access).toMatch(/Path=\/api\/v1;/);
    expect(refreshCookie).toMatch(/HttpOnly/);
    expect(refreshCookie).toMatch(/Path=\/api\/v1\/auth;/);
    expect(client.cookieAttributes('erp_csrf')).not.toMatch(/HttpOnly/);

    const me = await client.get('/api/v1/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.data.user.email).toBe('owner@school-a.test');
    expect(me.body.data.tenant.slug).toBe('school-a');
  });

  it('returns the same error for a wrong password and an unknown account, and audits the failure', async () => {
    const client = new BrowserClient(app, HOST_A);
    const wrong = await client.login('owner@school-a.test', 'not-the-password1');
    const unknown = await client.login('nobody@school-a.test', 'whatever123');
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(unknown.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(await tenantA.models.AuditLog.countDocuments({ action: 'AUTH_LOGIN_FAILED' })).toBeGreaterThanOrEqual(1);
  });

  it('logs in teachers/parents by Indian mobile number in any common format', async () => {
    await createSchoolUser(ctx, tenantA, { fullName: 'Teacher One', phone: '+919812345678', role: 'TEACHER' });
    const res = await new BrowserClient(app, HOST_A).login('98123 45678', 'Teacher12345');
    expect(res.status).toBe(200);
    expect(res.body.data.user.role).toBe('TEACHER');
  });

  it('keeps accounts of different schools separate even with the same email', async () => {
    await createSchoolUser(ctx, tenantB, { fullName: 'Same Email', email: 'shared@example.test', role: 'SCHOOL_ADMIN', password: 'SchoolBPass123' });
    await createSchoolUser(ctx, tenantA, { fullName: 'Same Email', email: 'shared@example.test', role: 'SCHOOL_ADMIN', password: 'SchoolAPass123' });
    expect((await new BrowserClient(app, HOST_A).login('shared@example.test', 'SchoolBPass123')).status).toBe(401);
    expect((await new BrowserClient(app, HOST_A).login('shared@example.test', 'SchoolAPass123')).status).toBe(200);
    expect((await new BrowserClient(app, HOST_B).login('shared@example.test', 'SchoolBPass123')).status).toBe(200);
  });

  it('locks the account after repeated failures, even for the correct password', async () => {
    await createSchoolUser(ctx, tenantA, { fullName: 'Lock Me', email: 'lock@school-a.test', role: 'SCHOOL_ADMIN', password: 'LockMePass123' });
    const client = new BrowserClient(app, HOST_A);
    for (let i = 0; i < ctx.config.auth.maxFailedLogins; i += 1) {
      expect((await client.login('lock@school-a.test', 'wrong-password1')).status).toBe(401);
    }
    const locked = await client.login('lock@school-a.test', 'LockMePass123');
    // Locked accounts answer exactly like a wrong password (no account enumeration).
    expect(locked.status).toBe(401);
    expect(locked.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(locked.headers['retry-after']).toBeUndefined();
    expect(await tenantA.models.AuditLog.countDocuments({ action: 'AUTH_ACCOUNT_LOCKED' })).toBe(1);

    await tenantA.models.User.updateOne({ email: 'lock@school-a.test' }, { $set: { lockedUntil: new Date(Date.now() - 1000) } });
    expect((await client.login('lock@school-a.test', 'LockMePass123')).status).toBe(200);
  });

  it('rate-limits login attempts per identifier with a tenant-namespaced Redis key', async () => {
    const limited = createApp(ctx.withConfig({ LOGIN_RATE_LIMIT_PER_IDENTIFIER: '3' }));
    const client = new BrowserClient(limited, HOST_B);
    for (let i = 0; i < 3; i += 1) await client.login('ghost@school-b.test', 'whatever123');
    const res = await client.login('ghost@school-b.test', 'whatever123');
    expect(res.status).toBe(429);
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);

    const keys = await ctx.redis.keys(`${ctx.config.redis.keyPrefix}:t:${tenantB.id}:rl:login:id:*`);
    expect(keys.length).toBeGreaterThan(0);
    const leaked = await ctx.redis.keys(`${ctx.config.redis.keyPrefix}:t:${tenantA.id}:rl:login:id:*`);
    expect(leaked.every((k) => !keys.includes(k))).toBe(true);
  });

  it('rate-limits login attempts per client IP', async () => {
    const limited = createApp(ctx.withConfig({ LOGIN_RATE_LIMIT_PER_IP: '2' }));
    const client = new BrowserClient(limited, HOST_B);
    await ctx.redis.del(...(await ctx.redis.keys(`${ctx.config.redis.keyPrefix}:t:${tenantB.id}:rl:login:ip:*`)), 'noop');
    expect((await client.login('a1@school-b.test', 'whatever123')).status).toBe(401);
    expect((await client.login('a2@school-b.test', 'whatever123')).status).toBe(401);
    expect((await client.login('a3@school-b.test', 'whatever123')).status).toBe(429);
    await ctx.redis.del(...(await ctx.redis.keys(`${ctx.config.redis.keyPrefix}:t:${tenantB.id}:rl:login:ip:*`)), 'noop');
  });
});

describe('forced password change and authorization', () => {
  let owner;

  beforeAll(async () => {
    owner = new BrowserClient(app, HOST_B);
    expect((await owner.login('owner@school-b.test', ADMIN_PASSWORD)).status).toBe(200);
  });

  it('blocks other APIs until the provisioned password is changed', async () => {
    const res = await probe(owner, '/any');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');
  });

  it('validates the current and the new password', async () => {
    const wrong = await owner.post('/api/v1/auth/change-password', { currentPassword: 'nope-nope-1', newPassword: NEW_PASSWORD });
    expect(wrong.body.error.code).toBe('INVALID_CURRENT_PASSWORD');
    const weak = await owner.post('/api/v1/auth/change-password', { currentPassword: ADMIN_PASSWORD, newPassword: 'short' });
    expect(weak.body.error.code).toBe('VALIDATION_ERROR');
    const same = await owner.post('/api/v1/auth/change-password', { currentPassword: ADMIN_PASSWORD, newPassword: ADMIN_PASSWORD });
    expect(same.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('changes the password, ends old sessions and unlocks the APIs', async () => {
    const other = new BrowserClient(app, HOST_B);
    await other.login('owner@school-b.test', ADMIN_PASSWORD);
    const oldAccess = owner.jar.get('erp_at');

    const res = await owner.post('/api/v1/auth/change-password', { currentPassword: ADMIN_PASSWORD, newPassword: NEW_PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.data.user.mustChangePassword).toBe(false);
    expect((await probe(owner, '/super-only')).status).toBe(200);

    // The second browser's refresh token was revoked and its access token carries a stale session version.
    expect((await other.post('/api/v1/auth/refresh')).status).toBe(401);
    const stale = new BrowserClient(app, HOST_B);
    stale.setCookie('erp_at', oldAccess);
    expect((await probe(stale, '/any')).status).toBe(401);
    expect(await tenantB.models.AuditLog.countDocuments({ action: 'AUTH_PASSWORD_CHANGED' })).toBe(1);
  });

  it('enforces roles', async () => {
    await createSchoolUser(ctx, tenantB, { fullName: 'Teacher B', phone: '+919811111111', role: 'TEACHER' });
    const teacher = new BrowserClient(app, HOST_B);
    await teacher.login('9811111111', 'Teacher12345');
    expect((await probe(teacher, '/any')).body.role).toBe('TEACHER');
    const denied = await probe(teacher, '/super-only');
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe('FORBIDDEN');
  });

  it('rejects a deactivated user immediately', async () => {
    const user = await createSchoolUser(ctx, tenantB, { fullName: 'Leaver', email: 'leaver@school-b.test', role: 'SCHOOL_ADMIN', password: 'LeaverPass123' });
    const client = new BrowserClient(app, HOST_B);
    await client.login('leaver@school-b.test', 'LeaverPass123');
    expect((await probe(client, '/any')).status).toBe(200);
    await tenantB.models.User.updateOne({ _id: user._id }, { $set: { isActive: false } });
    expect((await probe(client, '/any')).status).toBe(401);
    expect((await client.post('/api/v1/auth/refresh')).status).toBe(401);
  });
});

describe('refresh token rotation', () => {
  async function loggedIn(context = app) {
    const email = `rot-${Math.random().toString(36).slice(2, 10)}@school-a.test`;
    await createSchoolUser(ctx, tenantA, { fullName: 'Rotator', email, role: 'SCHOOL_ADMIN', password: 'RotatePass123' });
    const client = new BrowserClient(context, HOST_A);
    expect((await client.login(email, 'RotatePass123')).status).toBe(200);
    return client;
  }

  it('rotates the refresh token and issues a new access token', async () => {
    const client = await loggedIn();
    const before = { at: client.jar.get('erp_at'), rt: client.jar.get('erp_rt') };
    await new Promise((r) => setTimeout(r, 1100));
    const res = await client.post('/api/v1/auth/refresh');
    expect(res.status).toBe(200);
    expect(res.body.data.rotated).toBe(true);
    expect(client.jar.get('erp_rt')).not.toBe(before.rt);
    expect(client.jar.get('erp_at')).not.toBe(before.at);
    expect((await client.get('/api/v1/auth/me')).status).toBe(200);
  });

  it('tolerates a parallel refresh from another tab within the grace window', async () => {
    const client = await loggedIn();
    const oldRefresh = client.jar.get('erp_rt');
    await client.post('/api/v1/auth/refresh');
    const tab = new BrowserClient(app, HOST_A);
    tab.setCookie('erp_rt', oldRefresh);
    tab.setCookie('erp_csrf', client.jar.get('erp_csrf'));
    const res = await tab.post('/api/v1/auth/refresh');
    expect(res.status).toBe(200);
    expect(res.body.data.rotated).toBe(false);
    expect((await client.post('/api/v1/auth/refresh')).status).toBe(200);
  });

  it('keeps the family active while a rotation is half-way (deterministic interleaving)', async () => {
    const { RefreshSession } = tenantA.models;
    let release;
    const gate = new Promise((r) => {
      release = r;
    });
    let paused = false;
    // Pause the first successor insert so a second refresh runs in the middle of the first one.
    const model = new Proxy(RefreshSession, {
      get(target, prop) {
        if (prop !== 'create') return Reflect.get(target, prop);
        return async (...args) => {
          if (!paused) {
            paused = true;
            await gate;
          }
          return target.create(...args);
        };
      },
    });
    const store = new RefreshSessionStore({ model, subjectField: 'userId', ttlMs: 60_000, graceMs: 10_000 });
    const userId = (await tenantA.models.User.findOne({ email: 'admin@school-a.test' }).lean())?._id ?? new mongoose.Types.ObjectId();
    const { token } = await new RefreshSessionStore({ model: RefreshSession, subjectField: 'userId', ttlMs: 60_000, graceMs: 10_000 }).create(userId);
    paused = false;

    const first = store.rotate(token);
    await new Promise((r) => setTimeout(r, 50));
    const second = await store.rotate(token);
    release();
    const firstResult = await first;

    expect([firstResult.status, second.status].sort()).toEqual(['RACE', 'ROTATED']);
    const familyId = (await RefreshSession.findOne({ userId }).sort({ createdAt: -1 }).lean()).familyId;
    expect(await RefreshSession.countDocuments({ familyId, revokedAt: null })).toBe(1);
  });

  it('treats simultaneous refreshes from two tabs as a race, never as theft', async () => {
    for (let round = 0; round < 5; round += 1) {
      const client = await loggedIn();
      const tab = new BrowserClient(app, HOST_A);
      tab.jar = new Map(client.jar);
      const [a, b] = await Promise.all([client.post('/api/v1/auth/refresh'), tab.post('/api/v1/auth/refresh')]);
      expect([a.status, b.status]).toEqual([200, 200]);
      expect([a.body.data.rotated, b.body.data.rotated].filter(Boolean)).toHaveLength(1);
      const winner = a.body.data.rotated ? client : tab;
      // The surviving token still works: the family was not revoked.
      expect((await winner.post('/api/v1/auth/refresh')).status).toBe(200);
    }
    expect(await tenantA.models.AuditLog.countDocuments({ action: 'AUTH_REFRESH_REUSE_DETECTED' })).toBe(0);
  });

  it('detects reuse of a rotated refresh token and revokes the whole session family', async () => {
    const strict = createApp(ctx.withConfig({ REFRESH_REUSE_GRACE_MS: '0' }));
    const client = await loggedIn(strict);
    const stolen = client.jar.get('erp_rt');
    await client.post('/api/v1/auth/refresh');

    const attacker = new BrowserClient(strict, HOST_A);
    attacker.setCookie('erp_rt', stolen);
    attacker.setCookie('erp_csrf', client.jar.get('erp_csrf'));
    await new Promise((r) => setTimeout(r, 5));
    expect((await attacker.post('/api/v1/auth/refresh')).status).toBe(401);
    // The legitimate user's newer token is revoked too.
    expect((await client.post('/api/v1/auth/refresh')).status).toBe(401);
    expect(await tenantA.models.AuditLog.countDocuments({ action: 'AUTH_REFRESH_REUSE_DETECTED' })).toBe(1);
  });

  it('logout revokes the session and clears cookies', async () => {
    const client = await loggedIn();
    const refreshToken = client.jar.get('erp_rt');
    const res = await client.post('/api/v1/auth/logout');
    expect(res.status).toBe(200);
    expect(client.jar.has('erp_at')).toBe(false);
    expect(client.jar.has('erp_rt')).toBe(false);
    expect(client.jar.has('erp_csrf')).toBe(false);
    client.setCookie('erp_rt', refreshToken);
    client.setCookie('erp_csrf', 'x'.repeat(43));
    expect((await client.post('/api/v1/auth/refresh')).status).toBe(401);
  });

  it('stores only hashes of refresh tokens', async () => {
    const client = await loggedIn();
    const token = client.jar.get('erp_rt');
    const raw = await tenantA.models.RefreshSession.findOne({ tokenHash: token }).lean();
    expect(raw).toBeNull();
    expect(await tenantA.models.RefreshSession.countDocuments()).toBeGreaterThan(0);
  });
});

describe('cross-school and cross-realm token isolation', () => {
  let alphaAdmin;

  beforeAll(async () => {
    await createSchoolUser(ctx, tenantA, { fullName: 'Alpha Admin', email: 'admin@school-a.test', role: 'SCHOOL_ADMIN', password: 'AlphaAdmin123' });
    alphaAdmin = new BrowserClient(app, HOST_A);
    await alphaAdmin.login('admin@school-a.test', 'AlphaAdmin123');
  });

  it("rejects School A's access token on School B's host (403 TENANT_MISMATCH)", async () => {
    const intruder = new BrowserClient(app, HOST_B);
    intruder.jar = new Map(alphaAdmin.jar);
    const me = await intruder.get('/api/v1/auth/me');
    expect(me.status).toBe(403);
    expect(me.body.error.code).toBe('TENANT_MISMATCH');
  });

  it("rejects School A's refresh token on School B's host", async () => {
    const intruder = new BrowserClient(app, HOST_B);
    intruder.jar = new Map(alphaAdmin.jar);
    expect((await intruder.post('/api/v1/auth/refresh')).status).toBe(401);
    // School A's session is unaffected.
    expect((await alphaAdmin.get('/api/v1/auth/me')).status).toBe(200);
  });

  it('rejects platform-realm, tampered and foreign-tenant tokens', async () => {
    const { sub, tid, role, sv } = jwt.decode(alphaAdmin.jar.get('erp_at'));
    const opts = { subject: sub, issuer: 'school-erp', expiresIn: 300 };
    const platformToken = jwt.sign({ tid, role, sv }, ctx.config.auth.platformSecret, { ...opts, audience: 'platform' });
    const wrongAudience = jwt.sign({ tid, role, sv }, ctx.config.auth.schoolSecret, { ...opts, audience: 'platform' });
    const foreignTenant = jwt.sign({ tid: tenantB.id, role, sv }, ctx.config.auth.schoolSecret, { ...opts, audience: 'school' });
    const tampered = `${alphaAdmin.jar.get('erp_at').slice(0, -2)}xx`;
    const none = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${Buffer.from(JSON.stringify({ sub, tid, role, sv, aud: 'school', iss: 'school-erp' })).toString('base64url')}.`;

    for (const [token, status] of [[platformToken, 401], [wrongAudience, 401], [tampered, 401], [none, 401], [foreignTenant, 403]]) {
      const client = new BrowserClient(app, HOST_A);
      client.setCookie('erp_at', token);
      expect((await client.get('/api/v1/auth/me')).status).toBe(status);
    }
  });

  it('requires authentication for /auth/me', async () => {
    const res = await new BrowserClient(app, HOST_A).get('/api/v1/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });
});
