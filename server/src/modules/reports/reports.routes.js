import { Router } from 'express';
import { csrfProtection } from '../../auth/csrf.js';
import { authenticate, requireRole } from '../../middleware/authenticate.js';
import * as reports from './reports.service.js';
import { pdfMoney, tablePdf } from './tablePdf.js';

const STAFF = ['SCHOOL_SUPER_ADMIN', 'SCHOOL_ADMIN'];
const dateText = (iso) => (iso ? `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}` : '');
const MODE = { CASH: 'Cash', UPI: 'UPI', CHEQUE: 'Cheque', CREDIT: 'Advance credit', RAZORPAY: 'Online' };

const sendPdf = (res, name, buffer) => res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${name}"`, 'Cache-Control': 'private, no-store' }).send(buffer);

/** Fee reports (FR-026, Phase 5): School Super Admin and School Admin. */
export function reportRoutes(ctx) {
  const router = Router();
  router.use(csrfProtection(), authenticate(ctx), requireRole(...STAFF));

  router.get('/payments', async (req, res) => {
    const { items, meta } = await reports.paymentsReport(req.tenant, req.query);
    res.json({ success: true, data: items, meta });
  });

  router.get('/payments/pdf', async (req, res) => {
    const { items, meta, filters } = await reports.paymentsReport(req.tenant, req.query, { all: true });
    const s = meta.summary;
    const range = [filters.dateFrom && `from ${dateText(filters.dateFrom)}`, filters.dateTo && `to ${dateText(filters.dateTo)}`, filters.method !== 'ALL' && MODE[filters.method], filters.receiptFrom && `receipts ${filters.receiptFrom}-${filters.receiptTo ?? '...'}`].filter(Boolean).join(' · ');
    const pdf = await tablePdf({
      title: 'Collection report',
      subtitle: range || 'All payments',
      columns: [
        { key: 'receiptNo', label: 'Receipt', width: 70 },
        { key: 'date', label: 'Date', width: 62 },
        { key: 'student', label: 'Student', width: 170 },
        { key: 'cls', label: 'Class', width: 70 },
        { key: 'mode', label: 'Mode', width: 70 },
        { key: 'ref', label: 'UTR / Cheque', width: 110 },
        { key: 'by', label: 'Received by', width: 100 },
        { key: 'status', label: 'Status', width: 50 },
        { key: 'amount', label: 'Amount', width: 80, align: 'right' },
      ],
      rows: items.map((p) => ({
        receiptNo: p.receiptNo ?? '-',
        date: dateText(p.paymentDate),
        student: `${p.student.name} (${p.student.admissionNo})`,
        cls: [p.className, p.sectionName].filter(Boolean).join('-'),
        mode: MODE[p.method],
        ref: p.utr ?? p.cheque ?? '',
        by: p.collectedByName ?? '',
        status: p.status === 'SUCCESS' ? '' : p.status === 'PENDING_CLEARANCE' ? 'Pending' : p.status === 'VOIDED' ? 'VOID' : p.status === 'REFUNDED' ? 'Refunded' : 'Bounced',
        amount: pdfMoney(p.method === 'CREDIT' ? p.creditUsedPaise : p.amountPaise),
      })),
      summary: [
        ['Total collected', pdfMoney(s.collectedPaise)],
        ['Cash', pdfMoney(s.byMethod.CASH)],
        ['UPI', pdfMoney(s.byMethod.UPI)],
        ['Cheque', pdfMoney(s.byMethod.CHEQUE)],
        ['Online (Razorpay)', pdfMoney(s.byMethod.RAZORPAY)],
        ['Advance credit used', pdfMoney(s.creditUsedPaise)],
        ['Voided', `${s.voided.count} (${pdfMoney(s.voided.amountPaise)})`],
        ['Refunded', `${s.refunded.count} (${pdfMoney(s.refunded.amountPaise)})`],
      ],
    });
    sendPdf(res, 'collection-report.pdf', pdf);
  });

  router.get('/online-payments', async (req, res) => {
    const { items, meta, intents, refunds } = await reports.onlinePaymentsReport(req.tenant, req.query);
    res.json({ success: true, data: { items, intents, refunds }, meta });
  });

  router.get('/items-sold', async (req, res) => {
    res.json({ success: true, data: await reports.itemsSoldReport(req.tenant, req.query) });
  });

  router.get('/concessions', async (req, res) => {
    const { items, meta } = await reports.concessionsReport(req.tenant, req.query);
    res.json({ success: true, data: items, meta });
  });

  router.get('/defaulters', async (req, res) => {
    res.json({ success: true, data: await reports.defaultersReport(req.tenant, req.query) });
  });

  router.get('/defaulters/pdf', async (req, res) => {
    const report = await reports.defaultersReport(req.tenant, req.query);
    const pdf = await tablePdf({
      title: 'Defaulters list',
      subtitle: `Dues up to ${report.upTo} - ${report.totals.students} student(s)`,
      columns: [
        { key: 'cls', label: 'Class', width: 70 },
        { key: 'name', label: 'Student', width: 170 },
        { key: 'adm', label: 'Adm. no.', width: 90 },
        { key: 'guardian', label: 'Parent', width: 130 },
        { key: 'phone', label: 'Mobile', width: 90 },
        { key: 'months', label: 'Months', width: 50, align: 'right' },
        { key: 'due', label: 'Due', width: 90, align: 'right' },
        { key: 'late', label: 'Late fee', width: 70, align: 'right' },
        { key: 'total', label: 'Payable', width: 80, align: 'right' },
      ],
      rows: report.items.map((d) => ({ cls: [d.className, d.sectionName].filter(Boolean).join('-'), name: d.name, adm: d.admissionNo, guardian: d.guardianName ?? '', phone: d.guardianPhone ?? '', months: d.months, due: pdfMoney(d.duePaise), late: pdfMoney(d.lateFeePaise), total: pdfMoney(d.payablePaise) })),
      summary: [['Total payable', pdfMoney(report.totals.payablePaise)], ...report.classes.map((c) => [c.className, `${c.students} student(s), ${pdfMoney(c.payablePaise)}`])],
    });
    sendPdf(res, 'defaulters.pdf', pdf);
  });

  return router;
}
