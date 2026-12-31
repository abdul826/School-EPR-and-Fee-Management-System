import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createTestContext } from './helpers/testContext.js';
import { setupSchool } from './helpers/school.js';

let ctx;
let app;
let A;
let B;

beforeAll(async () => {
  ctx = await createTestContext();
  app = createApp(ctx);
  A = await setupSchool(ctx, app, 'school-a');
  B = await setupSchool(ctx, app, 'school-b', { teacherPhone: '9800000998' });
});

afterAll(async () => {
  await ctx?.cleanup();
});

describe('fee heads', () => {
  it('creates heads, rejects duplicates in any case and lists them by name', async () => {
    const tuition = await A.admin.post('/api/v1/fees/heads', { name: '  Tuition  Fee ' });
    expect(tuition.status).toBe(201);
    expect(tuition.body.data).toMatchObject({ name: 'Tuition Fee', isTransport: false, isOptional: false, spreadAnnually: false, newAdmissionConcessionOnly: false, isActive: true });
    expect((await A.superAdmin.post('/api/v1/fees/heads', { name: 'tuition fee' })).status).toBe(409);
    expect((await A.admin.post('/api/v1/fees/heads', { name: '' })).status).toBe(400);
    await A.admin.post('/api/v1/fees/heads', { name: 'Exam Fee', spreadAnnually: true });
    await A.admin.post('/api/v1/fees/heads', { name: 'New Admission Discount', newAdmissionConcessionOnly: true });
    const list = await A.admin.get('/api/v1/fees/heads');
    expect(list.body.data.map((h) => h.name)).toEqual(['Exam Fee', 'New Admission Discount', 'Tuition Fee']);
  });

  it('allows one optional transport head that cannot be spread or a concession', async () => {
    expect((await A.admin.post('/api/v1/fees/heads', { name: 'Bus', isTransport: true, spreadAnnually: true })).status).toBe(400);
    const bus = await A.admin.post('/api/v1/fees/heads', { name: 'Transport', isTransport: true });
    expect(bus.body.data).toMatchObject({ isTransport: true, isOptional: true });
    expect((await A.admin.post('/api/v1/fees/heads', { name: 'Second Transport', isTransport: true })).status).toBe(409);
    expect((await A.admin.patch(`/api/v1/fees/heads/${bus.body.data.id}`, { spreadAnnually: true })).status).toBe(400);
  });

  it('edits and deactivates heads, audited; inactive heads leave the default list', async () => {
    const head = (await A.admin.get('/api/v1/fees/heads')).body.data.find((h) => h.name === 'Exam Fee');
    const edited = await A.admin.patch(`/api/v1/fees/heads/${head.id}`, { name: 'Examination Fee', spreadAnnually: false });
    expect(edited.body.data).toMatchObject({ name: 'Examination Fee', spreadAnnually: false });
    expect((await A.admin.patch(`/api/v1/fees/heads/${head.id}`, {})).status).toBe(400);
    expect((await A.admin.patch(`/api/v1/fees/heads/${head.id}`, { name: 'Tuition Fee' })).status).toBe(409);
    expect((await A.admin.patch(`/api/v1/fees/heads/${head.id}`, { isActive: false })).status).toBe(200);
    expect((await A.admin.get('/api/v1/fees/heads')).body.data.map((h) => h.name)).not.toContain('Examination Fee');
    expect((await A.admin.get('/api/v1/fees/heads?includeInactive=true')).body.data.map((h) => h.name)).toContain('Examination Fee');
    expect((await A.admin.patch('/api/v1/fees/heads/000000000000000000000000', { name: 'X' })).status).toBe(404);
    expect(await A.tenant.models.AuditLog.countDocuments({ action: { $in: ['FEE_HEAD_CREATED', 'FEE_HEAD_UPDATED'] } })).toBeGreaterThanOrEqual(6);
  });
});

describe('fee policies (Q-07/Q-08/Q-09)', () => {
  it('starts with late fee disabled and a full-annual mid-session default', async () => {
    const res = await A.admin.get('/api/v1/fees/policies');
    expect(res.body.data).toEqual({
      lateFee: { enabled: false, perDayPaise: 0, graceDays: 0, maxCapPaise: 0 },
      midSessionAdmission: { defaultPolicy: 'FULL_ANNUAL', headOverrides: [] },
    });
  });

  it('requires a per-day amount and a cap when the late fee is enabled', async () => {
    const base = { midSessionAdmission: { defaultPolicy: 'REMAINING_MONTHS', headOverrides: [] } };
    const put = (lateFee) => A.admin.put('/api/v1/fees/policies', { ...base, lateFee });
    expect((await put({ enabled: true, perDayPaise: 0, graceDays: 0, maxCapPaise: 0 })).status).toBe(400);
    expect((await put({ enabled: true, perDayPaise: 1000, graceDays: 0, maxCapPaise: 0 })).status).toBe(400);
    expect((await put({ enabled: true, perDayPaise: 1000, graceDays: 0, maxCapPaise: 500 })).status).toBe(400);
    expect((await put({ enabled: true, perDayPaise: 10.5, graceDays: 0, maxCapPaise: 5000 })).status).toBe(400);
    expect((await put({ enabled: true, perDayPaise: 1000, graceDays: 400, maxCapPaise: 50000 })).status).toBe(400);
    const ok = await put({ enabled: true, perDayPaise: 1000, graceDays: 3, maxCapPaise: 50000 });
    expect(ok.status).toBe(200);
    expect(ok.body.data.lateFee).toEqual({ enabled: true, perDayPaise: 1000, graceDays: 3, maxCapPaise: 50000 });
    expect((await put({ enabled: false, perDayPaise: 0, graceDays: 0, maxCapPaise: 0 })).body.data.lateFee.enabled).toBe(false);
  });

  it('validates per-head mid-session overrides and audits every change with before/after', async () => {
    const head = (await A.admin.get('/api/v1/fees/heads')).body.data.find((h) => h.name === 'Tuition Fee');
    const lateFee = { enabled: false, perDayPaise: 0, graceDays: 0, maxCapPaise: 0 };
    const put = (headOverrides) => A.superAdmin.put('/api/v1/fees/policies', { lateFee, midSessionAdmission: { defaultPolicy: 'PRORATED', headOverrides } });
    expect((await put([{ feeHeadId: head.id, policy: 'NOPE' }])).status).toBe(400);
    expect((await put([{ feeHeadId: '000000000000000000000000', policy: 'FULL_ANNUAL' }])).status).toBe(400);
    expect((await put([{ feeHeadId: head.id, policy: 'FULL_ANNUAL' }, { feeHeadId: head.id, policy: 'REMAINING_MONTHS' }])).status).toBe(400);
    const ok = await put([{ feeHeadId: head.id, policy: 'REMAINING_MONTHS' }]);
    expect(ok.body.data.midSessionAdmission).toEqual({ defaultPolicy: 'PRORATED', headOverrides: [{ feeHeadId: head.id, policy: 'REMAINING_MONTHS' }] });
    const log = await A.tenant.models.AuditLog.findOne({ action: 'SETTINGS_FEE_POLICIES_UPDATED' }).sort({ createdAt: -1 }).lean();
    expect(log.metadata.before.midSessionAdmission.defaultPolicy).toBe('REMAINING_MONTHS');
    expect(log.metadata.after.midSessionAdmission.defaultPolicy).toBe('PRORATED');
  });
});

describe('permissions & isolation', () => {
  it('is for school admins only, and every school has its own heads and policies', async () => {
    for (const call of [(c) => c.get('/api/v1/fees/heads'), (c) => c.get('/api/v1/fees/policies'), (c) => c.post('/api/v1/fees/heads', { name: 'X' })]) {
      expect((await call(A.teacher)).status).toBe(403);
    }
    expect((await B.admin.get('/api/v1/fees/heads')).body.data).toEqual([]);
    expect((await B.admin.get('/api/v1/fees/policies')).body.data.midSessionAdmission.defaultPolicy).toBe('FULL_ANNUAL');
    expect((await B.admin.post('/api/v1/fees/heads', { name: 'Tuition Fee' })).status).toBe(201);
  });
});
