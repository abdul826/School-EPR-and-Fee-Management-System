import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createTestContext } from './helpers/testContext.js';
import { BrowserClient } from './helpers/http.js';
import { setupSchool, studentInput } from './helpers/school.js';
import { readReceiptToken, receiptToken } from '../src/modules/payments/receiptToken.js';

let ctx;
let app;
let A;
let B;
let student;
let payment;
let receipt;

beforeAll(async () => {
  ctx = await createTestContext();
  app = createApp(ctx);
  A = await setupSchool(ctx, app, 'school-a');
  B = await setupSchool(ctx, app, 'school-b', { teacherPhone: '9800000998' });
  const tuition = (await A.admin.post('/api/v1/fees/heads', { name: 'Tuition' })).body.data;
  await A.admin.put('/api/v1/fees/structures', { academicYearId: A.year.id, classId: A.classes['Class 1'].id, items: [{ feeHeadId: tuition.id, amountPaise: 100000 }] });
  student = (await A.admin.post('/api/v1/students', studentInput(A.classes, { firstName: 'Receipt', lastName: 'Holder', admissionDate: '2026-04-05' }))).body.data;
  await A.admin.post('/api/v1/fees/generate', { periodFrom: '2026-04', periodTo: '2026-05', dryRun: false });
  const res = await A.admin.post('/api/v1/payments/collect', { studentId: student.id, method: 'UPI', utr: 'UTR998877', amountPaise: 150000, upTo: '2026-05' }, { 'Idempotency-Key': 'receipt-test-key-1' });
  payment = res.body.data.payment;
  receipt = (await A.admin.get(`/api/v1/receipts/${res.body.data.receiptId}`)).body.data;
});

afterAll(async () => {
  await ctx?.cleanup();
});

const anonymous = (host = A.host) => new BrowserClient(app, host);

describe('receipt token', () => {
  it('is signed: a changed id or signature is rejected', () => {
    const secret = 'a'.repeat(40);
    const token = receiptToken(secret, '0123456789abcdef01234567');
    expect(readReceiptToken(secret, token)).toBe('0123456789abcdef01234567');
    expect(readReceiptToken('b'.repeat(40), token)).toBeNull();
    expect(readReceiptToken(secret, token.replace('0123', '0124'))).toBeNull();
    expect(readReceiptToken(secret, `${token}x`)).toBeNull();
    expect(readReceiptToken(secret, 'nonsense')).toBeNull();
    expect(readReceiptToken(secret, undefined)).toBeNull();
  });
});

describe('receipt PDF', () => {
  it('is a Half-A4 (148 mm) PDF, also for a voided receipt', async () => {
    const res = await A.admin.get(`/api/v1/receipts/${receipt.id}/pdf`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/application\/pdf/);
    expect(res.headers['content-disposition']).toContain(`${receipt.receiptNo}.pdf`);
    const raw = res.body instanceof Buffer ? res.body : Buffer.from(res.text ?? '', 'latin1');
    expect(raw.subarray(0, 5).toString()).toBe('%PDF-');
    expect(raw.toString('latin1')).toContain('/MediaBox [0 0 595.28 419.53]');
    expect(raw.length).toBeGreaterThan(2000);
  });

  it('is for school admins only', async () => {
    expect((await A.teacher.get(`/api/v1/receipts/${receipt.id}/pdf`)).status).toBe(403);
    expect((await B.admin.get(`/api/v1/receipts/${receipt.id}/pdf`)).status).toBe(404);
    expect((await A.admin.get('/api/v1/receipts/000000000000000000000000/pdf')).status).toBe(404);
  });
});

describe('public verification behind the QR code', () => {
  it('confirms a genuine receipt without any student details, no login needed', async () => {
    expect(receipt.verifyToken).toMatch(/^[a-f0-9]{24}\.[\w-]{24}$/);
    const res = await anonymous().get(`/api/v1/public/receipts/verify/${receipt.verifyToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ valid: true, status: 'VALID', receiptNo: receipt.receiptNo, amountPaise: 150000, method: 'UPI', schoolName: 'school-a School' });
    const text = JSON.stringify(res.body);
    expect(text).not.toContain('Receipt Holder');
    expect(text).not.toContain(student.admissionNo);
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('rejects a forged or foreign token, and another school cannot verify it', async () => {
    const forged = receipt.verifyToken.slice(0, -2) + 'AA';
    expect((await anonymous().get(`/api/v1/public/receipts/verify/${forged}`)).status).toBe(404);
    expect((await anonymous().get('/api/v1/public/receipts/verify/not-a-token')).status).toBe(404);
    expect((await anonymous(B.host).get(`/api/v1/public/receipts/verify/${receipt.verifyToken}`)).status).toBe(404);
  });

  it('shows a voided receipt as not valid', async () => {
    expect((await A.admin.post(`/api/v1/payments/${payment.id}/void`, { reason: 'Wrong amount' })).status).toBe(200);
    const res = await anonymous().get(`/api/v1/public/receipts/verify/${receipt.verifyToken}`);
    expect(res.body.data).toMatchObject({ valid: false, status: 'VOID' });
    expect((await A.admin.get(`/api/v1/receipts/${receipt.id}/pdf`)).status).toBe(200);
  });
});

describe('UPI QR link', () => {
  it('says "not configured" until the school sets its UPI ID, then builds the exact payment link', async () => {
    expect((await A.admin.get(`/api/v1/payments/upi-qr?studentId=${student.id}&amountPaise=150000`)).body.data).toEqual({ configured: false, uri: null });
    await A.admin.put('/api/v1/payments/settings', { upiVpa: 'school@okbank', upiPayeeName: 'Alpha School', receiptPrefix: 'RCP' });
    const res = await A.admin.get(`/api/v1/payments/upi-qr?studentId=${student.id}&amountPaise=150050`);
    expect(res.body.data).toEqual({ configured: true, uri: `upi://pay?pa=school@okbank&pn=Alpha%20School&am=1500.50&cu=INR&tn=Fee%20${encodeURIComponent(student.admissionNo)}`, payee: 'Alpha School' });
  });

  it('validates the amount and the student, and is for school admins only', async () => {
    expect((await A.admin.get(`/api/v1/payments/upi-qr?studentId=${student.id}&amountPaise=0`)).status).toBe(400);
    expect((await A.admin.get(`/api/v1/payments/upi-qr?studentId=${student.id}&amountPaise=12.5`)).status).toBe(400);
    expect((await A.admin.get('/api/v1/payments/upi-qr?studentId=000000000000000000000000&amountPaise=1000')).status).toBe(404);
    expect((await A.teacher.get(`/api/v1/payments/upi-qr?studentId=${student.id}&amountPaise=1000`)).status).toBe(403);
    expect((await B.admin.get(`/api/v1/payments/upi-qr?studentId=${student.id}&amountPaise=1000`)).status).toBe(404);
  });
});
