import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { onboardSchool, setSchoolStatus } from '../src/services/onboarding.service.js';
import { TenantConnectionManager } from '../src/db/tenant/connectionManager.js';
import { TenantRedis } from '../src/lib/redis.js';
import { createTestContext, schoolInput } from './helpers/testContext.js';

let ctx;
let app;
let schoolA;
let schoolB;

beforeAll(async () => {
  ctx = await createTestContext();
  app = createApp(ctx);
  schoolA = (await onboardSchool(ctx, schoolInput('school-a', 'Alpha Public School'))).school;
  schoolB = (await onboardSchool(ctx, schoolInput('school-b', 'Beta Convent School'))).school;
});

afterAll(async () => {
  await ctx?.cleanup();
});

const tenantFor = (school) => ctx.connections.getContext(school);

describe('school onboarding', () => {
  it('provisions each school into its own active database', async () => {
    expect(schoolA.status).toBe('ACTIVE');
    expect(schoolB.status).toBe('ACTIVE');
    expect(schoolA.dbName).toBe(`${ctx.config.mongo.tenantDbPrefix}school_a`);
    expect(schoolA.dbName).not.toBe(schoolB.dbName);

    const { databases } = await ctx.platformConnection.getClient().db().admin().listDatabases({ nameOnly: true });
    const names = databases.map((d) => d.name);
    expect(names).toContain(schoolA.dbName);
    expect(names).toContain(schoolB.dbName);
  });

  it('seeds settings and a SCHOOL_SUPER_ADMIN that must change password', async () => {
    const { User, SchoolSettings } = tenantFor(schoolA).models;
    const admins = await User.find({ role: 'SCHOOL_SUPER_ADMIN' }).select('+passwordHash').lean();
    expect(admins).toHaveLength(1);
    expect(admins[0].email).toBe('owner@school-a.test');
    expect(admins[0].mustChangePassword).toBe(true);
    expect(admins[0].passwordHash).toMatch(new RegExp(`^\\$2[aby]\\$${ctx.config.auth.bcryptCost}\\$`));
    const settings = await SchoolSettings.findOne().lean();
    expect(settings.branding.name).toBe('Alpha Public School');
  });

  it('writes platform audit records', async () => {
    const count = await ctx.platformModels.PlatformAuditLog.countDocuments({ action: 'SCHOOL_ONBOARDED' });
    expect(count).toBe(2);
  });

  it('rejects duplicate and reserved slugs', async () => {
    await expect(onboardSchool(ctx, schoolInput('school-a', 'Dup'))).rejects.toMatchObject({ status: 409 });
    await expect(onboardSchool(ctx, schoolInput('admin', 'Reserved'))).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    await expect(onboardSchool(ctx, schoolInput('../evil', 'Traversal'))).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('refuses to adopt an existing database that already has data', async () => {
    const orphan = `${ctx.config.mongo.tenantDbPrefix}orphan_school`;
    await ctx.platformConnection.getClient().db(orphan).collection('students').insertOne({ name: 'x' });
    await expect(onboardSchool(ctx, schoolInput('orphan-school', 'Orphan'))).rejects.toMatchObject({ code: 'TENANT_DB_EXISTS' });
    expect(await ctx.platformModels.School.exists({ slug: 'orphan-school' })).toBeNull();
  });

  it('rolls back platform record and database when provisioning fails', async () => {
    const spy = vi.spyOn(ctx.connections, 'syncIndexes').mockRejectedValueOnce(new Error('boom'));
    await expect(onboardSchool(ctx, schoolInput('school-fail', 'Failing'))).rejects.toThrow('boom');
    spy.mockRestore();
    expect(await ctx.platformModels.School.exists({ slug: 'school-fail' })).toBeNull();
    const { databases } = await ctx.platformConnection.getClient().db().admin().listDatabases({ nameOnly: true });
    expect(databases.map((d) => d.name)).not.toContain(`${ctx.config.mongo.tenantDbPrefix}school_fail`);
  });
});

describe('tenant resolution (HTTP)', () => {
  it('resolves the school from the Host subdomain', async () => {
    const a = await request(app).get('/api/v1/tenant/context').set('Host', 'school-a.localhost:5173');
    const b = await request(app).get('/api/v1/tenant/context').set('Host', 'school-b.localhost');
    expect(a.status).toBe(200);
    expect(a.body.data).toMatchObject({ slug: 'school-a', branding: { name: 'Alpha Public School' } });
    expect(b.body.data).toMatchObject({ slug: 'school-b', branding: { name: 'Beta Convent School' } });
  });

  it('never exposes database names or internal ids', async () => {
    const res = await request(app).get('/api/v1/tenant/context').set('Host', 'school-a.localhost');
    const text = JSON.stringify(res.body);
    expect(text).not.toContain(schoolA.dbName);
    expect(text).not.toContain(String(schoolA._id));
  });

  it('returns 404 for unknown schools and 400 without a school context', async () => {
    const unknown = await request(app).get('/api/v1/tenant/context').set('Host', 'nope-school.localhost');
    expect(unknown.status).toBe(404);
    expect(unknown.body.error.code).toBe('TENANT_NOT_FOUND');

    const bare = await request(app).get('/api/v1/tenant/context').set('Host', 'localhost');
    expect(bare.status).toBe(400);
    expect(bare.body.error.code).toBe('TENANT_REQUIRED');
  });

  it('ignores the X-Tenant-Slug header unless explicitly enabled', async () => {
    const res = await request(app).get('/api/v1/tenant/context').set('Host', 'localhost').set('X-Tenant-Slug', 'school-a');
    expect(res.status).toBe(400);

    const hostWins = await request(app)
      .get('/api/v1/tenant/context')
      .set('Host', 'school-b.localhost')
      .set('X-Tenant-Slug', 'school-a');
    expect(hostWins.body.data.slug).toBe('school-b');
  });

  it('with the dev header enabled, accepts slugs but rejects conflicts and DB-name injection', async () => {
    const devApp = createApp(ctx.withConfig({ ALLOW_TENANT_HEADER: 'true' }));
    const ok = await request(devApp).get('/api/v1/tenant/context').set('Host', 'localhost').set('X-Tenant-Slug', 'school-a');
    expect(ok.body.data.slug).toBe('school-a');

    const conflict = await request(devApp)
      .get('/api/v1/tenant/context')
      .set('Host', 'school-b.localhost')
      .set('X-Tenant-Slug', 'school-a');
    expect(conflict.status).toBe(400);
    expect(conflict.body.error.code).toBe('TENANT_AMBIGUOUS');

    for (const attack of [schoolA.dbName, ctx.config.mongo.platformDbName, 'admin', '../school-a', 'school_a', '$where']) {
      const res = await request(devApp).get('/api/v1/tenant/context').set('Host', 'localhost').set('X-Tenant-Slug', attack);
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('TENANT_NOT_FOUND');
    }
  });

  it('blocks suspended schools immediately and restores access on reactivation', async () => {
    await setSchoolStatus(ctx, { schoolId: String(schoolB._id), status: 'SUSPENDED', reason: 'unpaid', actor: 'test' });
    const blocked = await request(app).get('/api/v1/tenant/context').set('Host', 'school-b.localhost');
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('TENANT_SUSPENDED');

    const other = await request(app).get('/api/v1/tenant/context').set('Host', 'school-a.localhost');
    expect(other.status).toBe(200);

    await setSchoolStatus(ctx, { schoolId: String(schoolB._id), status: 'ACTIVE', actor: 'test' });
    const restored = await request(app).get('/api/v1/tenant/context').set('Host', 'school-b.localhost');
    expect(restored.status).toBe(200);
  });
});

describe('cross-school data isolation', () => {
  it('data written to School A is invisible to School B, even by ObjectId', async () => {
    const a = tenantFor(schoolA).models;
    const b = tenantFor(schoolB).models;
    const teacher = await a.User.create({ fullName: 'Anil Verma', phone: '+919811000017', passwordHash: 'x', role: 'TEACHER' });

    expect(await b.User.findById(teacher._id)).toBeNull();
    expect(await b.User.findOne({ phone: '+919811000017' })).toBeNull();
    expect(await b.User.countDocuments({ role: 'TEACHER' })).toBe(0);
    expect(await a.User.countDocuments({ role: 'TEACHER' })).toBe(1);
  });

  it('allows the same phone number in two different schools', async () => {
    const b = tenantFor(schoolB).models;
    await expect(
      b.User.create({ fullName: 'Different Person', phone: '+919811000017', passwordHash: 'x', role: 'PARENT' })
    ).resolves.toBeTruthy();
  });

  it('keeps audit logs append-only', async () => {
    const { AuditLog } = tenantFor(schoolA).models;
    await expect(AuditLog.updateOne({}, { $set: { action: 'TAMPERED' } })).rejects.toThrow(/immutable/);
    await expect(AuditLog.deleteMany({})).rejects.toThrow(/immutable/);
  });
});

describe('tenant connection manager', () => {
  it('bounds cached handles and detaches evicted ones from the base connection', () => {
    const base = ctx.platformConnection;
    const before = base.otherDbs.length;
    const mgr = new TenantConnectionManager({ baseConnection: base, dbPrefix: ctx.config.mongo.tenantDbPrefix, max: 2 });
    const fake = (n) => ({ _id: `65f0c0ffee00000000000${String(n).padStart(3, '0')}`, slug: `s${n}x`, dbName: `${ctx.config.mongo.tenantDbPrefix}bound_${n}`, status: 'ACTIVE' });

    for (let i = 0; i < 10; i += 1) mgr.getContext(fake(i));
    expect(mgr.size).toBe(2);
    expect(base.otherDbs.length - before).toBe(2);
    mgr.clear();
    expect(base.otherDbs.length).toBe(before);
  });

  it('reuses the cached handle for the same school', () => {
    expect(tenantFor(schoolA).db).toBe(tenantFor(schoolA).db);
  });

  it('refuses DB names outside the tenant prefix', () => {
    const evil = { _id: '65f0c0ffee0000000000beef', slug: 'evil', dbName: ctx.config.mongo.platformDbName, status: 'ACTIVE' };
    expect(() => ctx.connections.getContext(evil)).toThrow(/prefix/);
    expect(() => ctx.connections.getContext({ ...evil, dbName: 'admin' })).toThrow(/prefix/);
  });
});

describe('redis tenant isolation', () => {
  it('keeps keys of different schools apart', async () => {
    const ra = new TenantRedis(ctx.redis, ctx.config.redis.keyPrefix, schoolA._id);
    const rb = new TenantRedis(ctx.redis, ctx.config.redis.keyPrefix, schoolB._id);
    await ra.set(['session', 'abc'], 'A-data', 60);
    expect(await rb.get('session', 'abc')).toBeNull();
    expect(await ra.get('session', 'abc')).toBe('A-data');

    await rb.set(['session', 'abc'], 'B-data', 60);
    expect(await ra.purge()).toBeGreaterThanOrEqual(1);
    expect(await ra.get('session', 'abc')).toBeNull();
    expect(await rb.get('session', 'abc')).toBe('B-data');
  });

  it('counts rate-limit hits per school', async () => {
    const ra = new TenantRedis(ctx.redis, ctx.config.redis.keyPrefix, schoolA._id);
    const rb = new TenantRedis(ctx.redis, ctx.config.redis.keyPrefix, schoolB._id);
    await ra.incrWithTtl(['login', '9800000000'], 60);
    await ra.incrWithTtl(['login', '9800000000'], 60);
    expect(await rb.incrWithTtl(['login', '9800000000'], 60)).toBe(1);
    expect(await ra.incrWithTtl(['login', '9800000000'], 60)).toBe(3);
  });
});

describe('health endpoints', () => {
  it('reports liveness and readiness of MongoDB and Redis', async () => {
    const live = await request(app).get('/api/v1/health');
    expect(live.status).toBe(200);
    const ready = await request(app).get('/api/v1/health/ready');
    expect(ready.status).toBe(200);
    expect(ready.body.data.checks).toEqual({ mongo: 'up', redis: 'up' });
  });

  it('returns a structured 404 for unknown routes', async () => {
    const res = await request(app).get('/api/v1/does-not-exist').set('Host', 'school-a.localhost');
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ success: false, error: { code: 'NOT_FOUND' } });
    expect(res.body.error.requestId).toBeTruthy();
  });
});
