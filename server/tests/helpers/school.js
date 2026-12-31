import { expect } from 'vitest';
import { onboardSchool } from '../../src/services/onboarding.service.js';
import { schoolInput } from './testContext.js';
import { BrowserClient, createSchoolUser } from './http.js';

export const PASSWORD = 'SchoolFixture123';

export async function signIn(app, host, identifier, password = PASSWORD) {
  const client = new BrowserClient(app, host);
  const res = await client.login(identifier, password);
  expect(res.status).toBe(200);
  return client;
}

/**
 * Onboards a school with: session 2026-27 (current), classes Class 1 / Class 2 / Class 3
 * with sections A, B, final class Class 3, a SCHOOL_SUPER_ADMIN, a SCHOOL_ADMIN and a
 * teacher (class teacher of Class 1-A). Returns signed-in clients and ids.
 */
export async function setupSchool(ctx, app, slug, { teacherPhone = '9800000999' } = {}) {
  const school = (await onboardSchool(ctx, schoolInput(slug, `${slug} School`))).school;
  const tenant = ctx.connections.getContext(school);
  const host = `${slug}.localhost`;
  await createSchoolUser(ctx, tenant, { fullName: 'Super', email: `super@${slug}.test`, role: 'SCHOOL_SUPER_ADMIN', password: PASSWORD });
  await createSchoolUser(ctx, tenant, { fullName: 'Admin', email: `admin@${slug}.test`, role: 'SCHOOL_ADMIN', password: PASSWORD });
  const superAdmin = await signIn(app, host, `super@${slug}.test`);
  const admin = await signIn(app, host, `admin@${slug}.test`);

  const year = (await admin.post('/api/v1/academic-years', { startYear: 2026 })).body.data;
  const classes = (await admin.post('/api/v1/classes', { classes: [{ name: 'Class 1' }, { name: 'Class 2' }, { name: 'Class 3' }], sectionNames: ['A', 'B'] })).body.data;
  const byName = Object.fromEntries(classes.map((c) => [c.name, { id: c.id, A: c.sections[0].id, B: c.sections[1].id }]));
  await superAdmin.put('/api/v1/settings/academic', { sessionStartMonth: 4, finalClassId: byName['Class 3'].id, admissionNoPrefix: null });

  const teacherStaff = (await admin.post('/api/v1/staff', { fullName: 'Class Teacher', staffType: 'TEACHING', phone: teacherPhone })).body.data;
  await admin.post(`/api/v1/staff/${teacherStaff.id}/access`, { password: PASSWORD });
  await admin.patch(`/api/v1/sections/${byName['Class 1'].A}`, { classTeacherId: teacherStaff.id });
  const teacher = await signIn(app, host, teacherPhone);
  await teacher.post('/api/v1/auth/change-password', { currentPassword: PASSWORD, newPassword: `${PASSWORD}x` });

  return { school, tenant, host, superAdmin, admin, teacher, year, classes: byName };
}

let phoneSeq = 0;
export function studentInput(classes, overrides = {}) {
  phoneSeq += 1;
  return {
    firstName: 'Aarav',
    lastName: 'Kumar',
    gender: 'MALE',
    guardian: { name: 'Rakesh Kumar', phone: `97${String(10_000_000 + phoneSeq).slice(-8)}` },
    classId: classes['Class 1'].id,
    sectionId: classes['Class 1'].A,
    ...overrides,
  };
}
