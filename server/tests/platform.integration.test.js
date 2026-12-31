import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { onboardSchool } from '../src/services/onboarding.service.js';
import { createPlatformAdmin } from '../src/modules/platform/platformAuth.service.js';
import { ADMIN_PASSWORD, createTestContext, schoolInput } from './helpers/testContext.js';
import { BrowserClient } from './helpers/http.js';

const PLATFORM_HOST = 'platform.localhost';
const OPERATOR = { fullName: 'Platform Operator', email: 'ops@platform.test', password: 'Operat0rPass!' };

let ctx;
let app;
let schoolA;

async function platformLogin(email = OPERATOR.email, password = OPERATOR.password) {
  const client = new BrowserClient(app, PLATFORM_HOST);
  await client.get('/api/v1/platform/auth/csrf');
  const res = await client.post('/api/v1/platform/auth/login', { email, password });
  return { client, res };
}

beforeAll(async () => {
  ctx = await createTestContext();
  app = createApp(ctx);
  schoolA = (await onboardSchool(ctx, schoolInput('school-a', 'Alpha Public School'))).school;
  await createPlatformAdmin(ctx, OPERATOR, 'test-suite');
});

afterAll(async () => {
  await ctx?.cleanup();
});

describe('platform host & authentication', () => {
  it('serves the platform API only on platform.<base>', async () => {
    for (const host of ['school-a.localhost', 'localhost']) {
      const res = await new BrowserClient(app, host).get('/api/v1/platform/auth/csrf');
      expect(res.status).toBe(404);
    }
    expect((await new BrowserClient(app, PLATFORM_HOST).get('/api/v1/platform/auth/csrf')).status).toBe(200);
  });

  it('does not expose school APIs on the platform host', async () => {
    const res = await new BrowserClient(app, PLATFORM_HOST).get('/api/v1/tenant/context');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('TENANT_REQUIRED');
  });

  it('requires CSRF on login and rejects bad credentials uniformly', async () => {
    const noCsrf = await new BrowserClient(app, PLATFORM_HOST).post('/api/v1/platform/auth/login', OPERATOR);
    expect(noCsrf.body.error.code).toBe('CSRF_INVALID');
    expect((await platformLogin(OPERATOR.email, 'Wrong-pass-1')).res.body.error.code).toBe('INVALID_CREDENTIALS');
    expect((await platformLogin('nobody@platform.test', 'Wrong-pass-1')).res.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('logs in with platform-realm cookies scoped to /api/v1/platform', async () => {
    const { client, res } = await platformLogin();
    expect(res.status).toBe(200);
    expect(res.body.data.admin).toMatchObject({ email: OPERATOR.email, role: 'PLATFORM_SUPER_ADMIN' });
    expect(client.cookieAttributes('erp_pat')).toMatch(/Path=\/api\/v1\/platform;.*HttpOnly/);
    expect(client.cookieAttributes('erp_prt')).toMatch(/Path=\/api\/v1\/platform\/auth;/);
    expect((await client.get('/api/v1/platform/auth/me')).body.data.admin.email).toBe(OPERATOR.email);
  });

  it('rotates and revokes platform sessions', async () => {
    const { client } = await platformLogin();
    const first = client.jar.get('erp_prt');
    expect((await client.post('/api/v1/platform/auth/refresh')).body.data.rotated).toBe(true);
    expect(client.jar.get('erp_prt')).not.toBe(first);
    expect((await client.post('/api/v1/platform/auth/logout')).status).toBe(200);
    expect((await client.get('/api/v1/platform/schools')).status).toBe(401);
  });

  it('never accepts school tokens on platform routes, or platform tokens on school routes', async () => {
    const owner = new BrowserClient(app, 'school-a.localhost');
    await owner.login('owner@school-a.test', ADMIN_PASSWORD);
    const { client: operator } = await platformLogin();

    const schoolTokenOnPlatform = new BrowserClient(app, PLATFORM_HOST);
    schoolTokenOnPlatform.setCookie('erp_pat', owner.jar.get('erp_at'));
    expect((await schoolTokenOnPlatform.get('/api/v1/platform/schools')).status).toBe(401);

    const platformTokenOnSchool = new BrowserClient(app, 'school-a.localhost');
    platformTokenOnSchool.setCookie('erp_at', operator.jar.get('erp_pat'));
    expect((await platformTokenOnSchool.get('/api/v1/auth/me')).status).toBe(401);
  });

  it('forces a password change when the admin was provisioned with one', async () => {
    await createPlatformAdmin(ctx, { fullName: 'New Operator', email: 'new@platform.test', password: 'Temp0raryPass', mustChangePassword: true });
    const { client } = await platformLogin('new@platform.test', 'Temp0raryPass');
    expect((await client.get('/api/v1/platform/schools')).body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');
    const changed = await client.post('/api/v1/platform/auth/change-password', { currentPassword: 'Temp0raryPass', newPassword: 'Br4ndNewPass!' });
    expect(changed.status).toBe(200);
    expect((await client.get('/api/v1/platform/schools')).status).toBe(200);
  });

  it('refuses duplicate platform admins', async () => {
    await expect(createPlatformAdmin(ctx, OPERATOR)).rejects.toMatchObject({ status: 409 });
  });
});

describe('school management API', () => {
  let operator;

  beforeAll(async () => {
    ({ client: operator } = await platformLogin());
  });

  it('requires a platform session', async () => {
    const res = await new BrowserClient(app, PLATFORM_HOST).get('/api/v1/platform/schools');
    expect(res.status).toBe(401);
  });

  it('onboards a school with a one-time temporary password that must be changed', async () => {
    const res = await operator.post('/api/v1/platform/schools', {
      slug: 'green-valley',
      name: 'Green Valley School',
      contact: { email: 'office@greenvalley.test' },
      admin: { fullName: 'GV Owner', email: 'owner@greenvalley.test' },
    });
    expect(res.status).toBe(201);
    const { school, temporaryPassword } = res.body.data;
    expect(school).toMatchObject({ slug: 'green-valley', status: 'ACTIVE' });
    expect(temporaryPassword).toMatch(/^[A-Za-z0-9]{14}$/);

    const owner = new BrowserClient(app, 'green-valley.localhost');
    const login = await owner.login('owner@greenvalley.test', temporaryPassword);
    expect(login.status).toBe(200);
    expect(login.body.data.user.mustChangePassword).toBe(true);

    const audit = await ctx.platformModels.PlatformAuditLog.findOne({ action: 'SCHOOL_ONBOARDED', tenantId: school.id }).lean();
    expect(audit.actor).toBe(OPERATOR.email);
    expect(audit.actorId).toBeDefined();
    expect(audit.requestId).toBeDefined();
  });

  it('validates onboarding input and refuses duplicates', async () => {
    const bad = await operator.post('/api/v1/platform/schools', { slug: '../x', name: 'X', admin: { fullName: 'A B', email: 'a@b.test' } });
    expect(bad.status).toBe(400);
    const dup = await operator.post('/api/v1/platform/schools', { slug: 'school-a', name: 'Dup', admin: { fullName: 'A B', email: 'a@b.test' } });
    expect(dup.status).toBe(409);
  });

  it('lists schools with status filter, search and pagination', async () => {
    const all = await operator.get('/api/v1/platform/schools?limit=1');
    expect(all.body.meta.total).toBe(2);
    expect(all.body.data).toHaveLength(1);
    const search = await operator.get('/api/v1/platform/schools?q=green');
    expect(search.body.data.map((s) => s.slug)).toEqual(['green-valley']);
    const regexAttack = await operator.get(`/api/v1/platform/schools?q=${encodeURIComponent('.*')}`);
    expect(regexAttack.body.meta.total).toBe(0);
    expect((await operator.get('/api/v1/platform/schools?status=BOGUS')).status).toBe(400);
  });

  it('suspends and reactivates a school, blocking its users meanwhile', async () => {
    const suspend = await operator.patch(`/api/v1/platform/schools/${schoolA._id}/status`, { status: 'SUSPENDED', reason: 'Payment overdue' });
    expect(suspend.status).toBe(200);
    expect(suspend.body.data).toMatchObject({ status: 'SUSPENDED', suspendedReason: 'Payment overdue' });

    const blocked = await new BrowserClient(app, 'school-a.localhost').get('/api/v1/auth/csrf');
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('TENANT_SUSPENDED');

    expect((await operator.patch(`/api/v1/platform/schools/${schoolA._id}/status`, { status: 'ACTIVE' })).status).toBe(200);
    expect((await new BrowserClient(app, 'school-a.localhost').get('/api/v1/auth/csrf')).status).toBe(200);
    expect(await ctx.platformModels.PlatformAuditLog.countDocuments({ action: 'SCHOOL_STATUS_CHANGED', tenantId: schoolA._id })).toBe(2);
  });

  it('rejects invalid status changes and unknown schools', async () => {
    expect((await operator.patch(`/api/v1/platform/schools/${schoolA._id}/status`, { status: 'DELETED' })).status).toBe(400);
    expect((await operator.patch('/api/v1/platform/schools/not-an-id/status', { status: 'ACTIVE' })).status).toBe(404);
    expect((await operator.patch('/api/v1/platform/schools/65f0c0ffee0000000000000a/status', { status: 'ACTIVE' })).status).toBe(404);
  });

  it('lists platform audit logs, filterable by school, and keeps them immutable', async () => {
    const logs = await operator.get('/api/v1/platform/audit-logs');
    const actions = logs.body.data.map((l) => l.action);
    expect(actions).toEqual(expect.arrayContaining(['PLATFORM_LOGIN', 'SCHOOL_ONBOARDED', 'SCHOOL_STATUS_CHANGED']));
    const forA = await operator.get(`/api/v1/platform/audit-logs?tenantId=${schoolA._id}`);
    expect(forA.body.data.every((l) => l.tenantId === String(schoolA._id))).toBe(true);
    await expect(ctx.platformModels.PlatformAuditLog.deleteMany({})).rejects.toThrow(/immutable/);
  });
});
