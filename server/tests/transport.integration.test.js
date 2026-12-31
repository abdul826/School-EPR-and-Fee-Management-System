import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { onboardSchool } from '../src/services/onboarding.service.js';
import { createTestContext, schoolInput } from './helpers/testContext.js';
import { BrowserClient, createSchoolUser } from './helpers/http.js';

const PASSWORD = 'TransportPass123';
let ctx;
let app;
let adminA;
let superB;
let teacherA;

beforeAll(async () => {
  ctx = await createTestContext();
  app = createApp(ctx);
  const tenantA = ctx.connections.getContext((await onboardSchool(ctx, schoolInput('school-a', 'Alpha'))).school);
  const tenantB = ctx.connections.getContext((await onboardSchool(ctx, schoolInput('school-b', 'Beta'))).school);
  await createSchoolUser(ctx, tenantA, { fullName: 'Admin', email: 'admin@a.test', role: 'SCHOOL_ADMIN', password: PASSWORD });
  await createSchoolUser(ctx, tenantA, { fullName: 'Teacher', phone: '+919800000301', role: 'TEACHER', password: PASSWORD });
  await createSchoolUser(ctx, tenantB, { fullName: 'Super', email: 'super@b.test', role: 'SCHOOL_SUPER_ADMIN', password: PASSWORD });
  adminA = new BrowserClient(app, 'school-a.localhost');
  await adminA.login('admin@a.test', PASSWORD);
  teacherA = new BrowserClient(app, 'school-a.localhost');
  await teacherA.login('9800000301', PASSWORD);
  superB = new BrowserClient(app, 'school-b.localhost');
  await superB.login('super@b.test', PASSWORD);
});

afterAll(async () => {
  await ctx?.cleanup();
});

describe('transport masters', () => {
  let bus;

  it('manages buses with validated driver details', async () => {
    const res = await adminA.post('/api/v1/transport/buses', { busNumber: 'Bus 1', registrationNo: 'rj14 ab 1234', driverName: 'Mohan', driverPhone: '98100 33333', capacity: 40 });
    expect(res.status).toBe(201);
    bus = res.body.data;
    expect(bus).toMatchObject({ busNumber: 'Bus 1', registrationNo: 'RJ14 AB 1234', driverPhone: '+919810033333', capacity: 40 });
    expect((await adminA.post('/api/v1/transport/buses', { busNumber: 'bus  1' })).status).toBe(409);
    const bad = await adminA.post('/api/v1/transport/buses', { busNumber: '', driverPhone: '1', capacity: 0 });
    expect(bad.body.error.details.map((d) => d.path)).toEqual(expect.arrayContaining(['busNumber', 'driverPhone', 'capacity']));
    const edited = await adminA.patch(`/api/v1/transport/buses/${bus.id}`, { driverName: '', capacity: 45 });
    expect(edited.body.data).toMatchObject({ driverName: null, capacity: 45 });
  });

  it('links stoppages to an active bus with a default monthly fee in paise', async () => {
    const stop = await adminA.post('/api/v1/transport/stoppages', { name: 'Ashok Vihar', busId: bus.id, defaultMonthlyFeePaise: 80000 });
    expect(stop.body.data).toMatchObject({ name: 'Ashok Vihar', busId: bus.id, defaultMonthlyFeePaise: 80000 });
    expect((await adminA.post('/api/v1/transport/stoppages', { name: 'X', busId: '65f0c0ffee0000000000000a' })).status).toBe(400);
    expect((await adminA.post('/api/v1/transport/stoppages', { name: 'Y', defaultMonthlyFeePaise: -5 })).status).toBe(400);
    await adminA.patch(`/api/v1/transport/buses/${bus.id}`, { isActive: false });
    expect((await adminA.patch(`/api/v1/transport/stoppages/${stop.body.data.id}`, { busId: bus.id })).status).toBe(400);
    expect((await adminA.patch(`/api/v1/transport/stoppages/${stop.body.data.id}`, { busId: null })).body.data.busId).toBeNull();
    expect((await adminA.get('/api/v1/transport/buses')).body.data).toHaveLength(0);
    expect((await adminA.get('/api/v1/transport/buses?includeInactive=true')).body.data).toHaveLength(1);
  });

  it('manages modes of transport', async () => {
    for (const name of ['Bus', 'Van', 'Walk', 'Self']) expect((await adminA.post('/api/v1/transport/modes', { name })).status).toBe(201);
    expect((await adminA.post('/api/v1/transport/modes', { name: 'WALK' })).status).toBe(409);
    expect((await adminA.get('/api/v1/transport/modes')).body.data.map((m) => m.name)).toEqual(['Bus', 'Self', 'Van', 'Walk']);
  });

  it('is admin-only and isolated per school', async () => {
    expect((await teacherA.get('/api/v1/transport/buses')).status).toBe(403);
    expect((await superB.get('/api/v1/transport/modes')).body.data).toEqual([]);
    expect((await superB.patch(`/api/v1/transport/buses/${bus.id}`, { isActive: true })).status).toBe(404);
  });
});
