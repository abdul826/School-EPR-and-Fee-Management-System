import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { todayIST } from '../src/lib/fields.js';
import { createTestContext } from './helpers/testContext.js';
import { setupSchool, studentInput } from './helpers/school.js';

let ctx;
let app;
let A;
let B;
let student;
let sibling;

beforeAll(async () => {
  ctx = await createTestContext();
  app = createApp(ctx);
  A = await setupSchool(ctx, app, 'school-a');
  B = await setupSchool(ctx, app, 'school-b', { teacherPhone: '9800000998' });
  student = (await A.admin.post('/api/v1/students', studentInput(A.classes, { firstName: 'Ravi', guardian: { name: 'Mohan Lal', fatherName: 'Mohan Lal', phone: '9812300001' }, admissionDate: '2025-04-01', dob: '2018-07-01' }))).body.data;
  sibling = (await A.admin.post('/api/v1/students', studentInput(A.classes, { firstName: 'Sita', gender: 'FEMALE', admissionDate: '2025-04-01' }))).body.data;
});

afterAll(async () => {
  await ctx?.cleanup();
});

describe('mark left & TC', () => {
  let tc;

  it('validates the leaving date and reason', async () => {
    expect((await A.admin.post(`/api/v1/students/${student.id}/leave`, { reason: '' })).status).toBe(400);
    expect((await A.admin.post(`/api/v1/students/${student.id}/leave`, { reason: 'Moved', leftDate: '2099-01-01' })).status).toBe(400);
    expect((await A.admin.post(`/api/v1/students/${student.id}/leave`, { reason: 'Moved', leftDate: '2024-01-01' })).status).toBe(400);
  });

  it('marks a student as left and issues a numbered TC with a frozen snapshot', async () => {
    const res = await A.admin.post(`/api/v1/students/${student.id}/leave`, { reason: 'Family moved to Pune', issueTc: true, conduct: 'Good', remarks: 'All dues cleared' });
    expect(res.status).toBe(200);
    tc = res.body.data.certificate;
    expect(res.body.data).toMatchObject({ status: 'LEFT', leftDate: todayIST() });
    expect(tc).toMatchObject({ type: 'TC', certNo: 'TC/2026-27/0001', status: 'VALID' });
    expect(tc.snapshot).toMatchObject({ className: 'Class 1', sectionName: 'A', academicYear: '2026-27', conduct: 'Good', leavingReason: 'Family moved to Pune', student: { name: 'Ravi Kumar', fatherName: 'Mohan Lal', dob: '2018-07-01' } });

    const detail = (await A.admin.get(`/api/v1/students/${student.id}`)).body.data;
    expect(detail).toMatchObject({ status: 'LEFT', leftInfo: { leftDate: todayIST(), reason: 'Family moved to Pune', tcCertificateId: tc.id } });
    expect(detail.history[0].status).toBe('LEFT');
    expect((await A.admin.get('/api/v1/students?status=LEFT')).body.data.map((s) => s.firstName)).toEqual(['Ravi']);
    expect((await A.admin.get('/api/v1/students')).body.data.map((s) => s.firstName)).toEqual(['Sita']);
  });

  it('refuses a second leave, a second TC and edits to the issued certificate', async () => {
    expect((await A.admin.post(`/api/v1/students/${student.id}/leave`, { reason: 'Again' })).status).toBe(409);
    expect((await A.admin.post(`/api/v1/students/${student.id}/tc`, {})).status).toBe(409);
    await expect(A.tenant.models.Certificate.updateOne({ _id: tc.id }, { $set: { 'snapshot.student.name': 'Forged' } })).rejects.toThrow(/cannot be edited/);
    await expect(A.tenant.models.Certificate.deleteOne({ _id: tc.id })).rejects.toThrow(/cannot be deleted/);
  });

  it('undo left re-activates the student and cancels the TC (kept for the record)', async () => {
    expect((await A.admin.post(`/api/v1/students/${student.id}/undo-leave`, {})).status).toBe(400);
    const res = await A.admin.post(`/api/v1/students/${student.id}/undo-leave`, { reason: 'Family stayed' });
    expect(res.body.data.status).toBe('ACTIVE');
    const detail = (await A.admin.get(`/api/v1/students/${student.id}`)).body.data;
    expect(detail).toMatchObject({ status: 'ACTIVE', leftInfo: null, enrollment: { status: 'ENROLLED' } });
    const certs = (await A.admin.get(`/api/v1/students/${student.id}/certificates`)).body.data;
    expect(certs).toEqual([expect.objectContaining({ certNo: 'TC/2026-27/0001', status: 'CANCELLED', cancelReason: 'Leaving undone: Family stayed' })]);
    expect((await A.admin.post(`/api/v1/students/${student.id}/undo-leave`, { reason: 'x again' })).status).toBe(409);
  });

  it('issues a TC later for a student who left without one; numbers keep increasing', async () => {
    await A.admin.post(`/api/v1/students/${student.id}/leave`, { reason: 'Transferred' });
    expect((await A.admin.post(`/api/v1/students/${sibling.id}/tc`, {})).status).toBe(409);
    const res = await A.admin.post(`/api/v1/students/${student.id}/tc`, { conduct: 'Very good' });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ certNo: 'TC/2026-27/0002', snapshot: { leavingReason: 'Transferred', conduct: 'Very good' } });
  });

  it('allows a corrected TC after cancelling, and never two valid TCs at once', async () => {
    const [first] = (await A.admin.get(`/api/v1/students/${student.id}/certificates`)).body.data;
    expect((await A.admin.post(`/api/v1/certificates/${first.id}/cancel`, { reason: 'Typo in conduct' })).status).toBe(200);
    expect((await A.admin.get(`/api/v1/students/${student.id}`)).body.data.leftInfo.tcCertificateId).toBeNull();
    const results = await Promise.all([A.admin.post(`/api/v1/students/${student.id}/tc`, {}), A.admin.post(`/api/v1/students/${student.id}/tc`, {})]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await A.tenant.models.Certificate.countDocuments({ studentId: student.id, type: 'TC', status: 'VALID' })).toBe(1);
  });
});

describe('bonafide certificates', () => {
  it('issues bonafide certificates only for current students, and can cancel them', async () => {
    expect((await A.admin.post(`/api/v1/students/${student.id}/bonafide`, { purpose: 'Bank account' })).status).toBe(409);
    expect((await A.admin.post(`/api/v1/students/${sibling.id}/bonafide`, { purpose: '' })).status).toBe(400);
    const res = await A.admin.post(`/api/v1/students/${sibling.id}/bonafide`, { purpose: 'Opening a bank account' });
    expect(res.body.data).toMatchObject({ type: 'BONAFIDE', certNo: 'BC/2026-27/0001', snapshot: { purpose: 'Opening a bank account', issueDate: todayIST(), student: { gender: 'FEMALE' } } });
    const fetched = await A.admin.get(`/api/v1/certificates/${res.body.data.id}`);
    expect(fetched.body.data.certNo).toBe('BC/2026-27/0001');
    const cancelled = await A.admin.post(`/api/v1/certificates/${res.body.data.id}/cancel`, { reason: 'Wrong purpose' });
    expect(cancelled.body.data.status).toBe('CANCELLED');
    expect((await A.admin.post(`/api/v1/certificates/${res.body.data.id}/cancel`, { reason: 'twice' })).status).toBe(409);
  });
});

describe('permissions & isolation', () => {
  it('is admin-only and per school; everything is audited', async () => {
    expect((await A.teacher.post(`/api/v1/students/${sibling.id}/bonafide`, { purpose: 'Bank' })).status).toBe(403);
    const certs = (await A.admin.get(`/api/v1/students/${student.id}/certificates`)).body.data;
    expect((await B.admin.get(`/api/v1/certificates/${certs[0].id}`)).status).toBe(404);
    expect((await B.admin.post(`/api/v1/students/${sibling.id}/leave`, { reason: 'Cross school' })).status).toBe(404);
    const actions = await A.tenant.models.AuditLog.distinct('action');
    expect(actions).toEqual(expect.arrayContaining(['STUDENT_MARKED_LEFT', 'STUDENT_LEFT_UNDONE', 'CERTIFICATE_ISSUED', 'CERTIFICATE_CANCELLED']));
  });
});
