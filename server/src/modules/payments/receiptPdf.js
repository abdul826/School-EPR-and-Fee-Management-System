import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';

const inr = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
/** PDF standard fonts have no rupee sign, so amounts are written as "Rs." */
const money = (paise) => `Rs. ${inr.format(paise / 100)}`;
const METHODS = { CASH: 'Cash', UPI: 'UPI', CHEQUE: 'Cheque', CREDIT: 'Advance credit' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const period = (label) => (/^\d{4}-\d{2}$/.test(label) ? `${MONTHS[Number(label.slice(5)) - 1]} ${label.slice(0, 4)}` : label);
const dateText = (iso) => (iso ? `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}` : '');

/**
 * Half-A4 fee receipt (148 mm high, FR-024): student and bill details, amount paid, FIFO settlement breakdown,
 * balance due, a QR code that verifies the receipt, and the signatory line. Built from the frozen snapshot.
 */
export async function buildReceiptPdf({ receipt, verifyUrl }) {
  const s = receipt.snapshot;
  const qr = await QRCode.toBuffer(verifyUrl, { margin: 1, width: 240 });
  const doc = new PDFDocument({ size: [595.28, 419.53], margin: 28, info: { Title: `Fee receipt ${receipt.receiptNo}` } });
  const chunks = [];
  doc.on('data', (c) => chunks.push(c));
  const done = new Promise((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const left = 28;
  const width = 595.28 - 56;
  doc.font('Helvetica-Bold').fontSize(15).text(s.school?.name ?? 'School', left, 26, { width, align: 'center' });
  doc.font('Helvetica').fontSize(8.5).fillColor('#444');
  if (s.school?.address) doc.text(s.school.address, { width, align: 'center' });
  if (s.school?.phone) doc.text(s.school.phone, { width, align: 'center' });
  doc.fillColor('#000');

  const top = 80;
  doc.roundedRect(left, top, 100, 18, 9).fill('#1f2937');
  doc.fillColor('#fff').font('Helvetica-Bold').fontSize(9).text('FEE RECEIPT', left, top + 5, { width: 100, align: 'center' });
  doc.fillColor('#000').font('Helvetica-Bold').fontSize(10).text(`#${receipt.receiptNo}`, left + 110, top + 4);
  doc.font('Helvetica').fontSize(9).text(`Date: ${dateText(s.paymentDate)}`, left, top + 4, { width, align: 'right' });

  // Left: student and payment details.
  const rows = [
    ['Student', s.student?.name],
    ['Class', [s.student?.className, s.student?.sectionName].filter(Boolean).join(' - ')],
    ['Admission no.', s.student?.admissionNo],
    ['Father / guardian', s.student?.fatherName],
    ['Session', s.academicYear],
    ['Payment mode', METHODS[s.method] ?? s.method],
    ...(s.utr ? [['UTR / Ref no.', s.utr]] : []),
    ...(s.cheque?.number ? [['Cheque no.', `${s.cheque.number}${s.cheque.bank ? ` (${s.cheque.bank})` : ''}`]] : []),
    ['Received by', s.cashier],
  ];
  let y = top + 32;
  for (const [label, value] of rows) {
    doc.font('Helvetica').fontSize(8.5).fillColor('#666').text(label, left, y, { width: 90 });
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#000').text(String(value ?? '-'), left + 95, y, { width: 170 });
    y += 15;
  }

  // Right: amount paid, settlement breakdown, balance.
  const rx = 320;
  doc.roundedRect(rx, top + 30, 247, 44, 6).fill('#dcfce7');
  doc.fillColor('#166534').font('Helvetica').fontSize(8).text(s.method === 'CREDIT' ? 'ADVANCE CREDIT APPLIED' : 'AMOUNT PAID', rx + 10, top + 37);
  doc.font('Helvetica-Bold').fontSize(18).text(money(s.method === 'CREDIT' ? s.creditUsedPaise : s.amountPaise), rx + 10, top + 49);
  doc.fillColor('#000').font('Helvetica-Bold').fontSize(8.5).text('SETTLEMENT BREAKDOWN', rx, top + 84);
  let by = top + 98;
  for (const item of s.settlement.slice(0, 9)) {
    doc.font('Helvetica').fontSize(8.5).text(`> ${period(item.label)}`, rx, by, { width: 130 });
    doc.text(money(item.appliedPaise - item.lateFeeAddedPaise), rx + 120, by, { width: 127, align: 'right' });
    by += 12;
    if (item.lateFeeAddedPaise > 0) {
      doc.fillColor('#92400e').text('   incl. late fee', rx, by, { width: 130 });
      doc.text(money(item.lateFeeAddedPaise), rx + 120, by, { width: 127, align: 'right' });
      doc.fillColor('#000');
      by += 12;
    }
  }
  if (s.settlement.length > 9) {
    doc.font('Helvetica-Oblique').fontSize(8).text(`and ${s.settlement.length - 9} more bill(s)`, rx, by);
    by += 12;
  }
  if (s.creditUsedPaise > 0 && s.method !== 'CREDIT') {
    doc.font('Helvetica').fontSize(8.5).text('Advance credit used', rx, by, { width: 130 });
    doc.text(money(s.creditUsedPaise), rx + 120, by, { width: 127, align: 'right' });
    by += 12;
  }
  if (s.creditAddedPaise > 0) {
    doc.font('Helvetica').fontSize(8.5).text('Saved as advance credit', rx, by, { width: 130 });
    doc.text(money(s.creditAddedPaise), rx + 120, by, { width: 127, align: 'right' });
    by += 12;
  }
  doc.moveTo(rx, by + 2).lineTo(rx + 247, by + 2).strokeColor('#ddd').stroke();
  doc.fillColor(s.balanceDuePaise > 0 ? '#be123c' : '#166534').font('Helvetica-Bold').fontSize(10).text(`Balance due: ${money(s.balanceDuePaise)}`, rx, by + 8, { width: 247, align: 'right' });
  doc.fillColor('#000');

  // Footer: QR, note, signatory.
  const fy = 320;
  doc.image(qr, left, fy, { width: 62 });
  doc.font('Helvetica').fontSize(7.5).fillColor('#555').text('Computer generated receipt. Scan the QR code to verify it, or reprint anytime at the school office. Thank you!', left + 70, fy + 8, { width: 250 });
  doc.moveTo(rx + 40, fy + 46).lineTo(rx + 247, fy + 46).strokeColor('#000').stroke();
  doc.fillColor('#000').font('Helvetica').fontSize(8).text('AUTHORIZED SIGNATORY', rx + 40, fy + 50, { width: 207, align: 'center' });

  if (receipt.status === 'VOID') {
    doc.save().rotate(-20, { origin: [297, 200] }).font('Helvetica-Bold').fontSize(90).fillColor('#dc2626').fillOpacity(0.22).text('VOID', 160, 150).restore();
  }
  doc.end();
  return done;
}
