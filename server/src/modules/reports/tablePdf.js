import PDFDocument from 'pdfkit';

const inr = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
/** PDF standard fonts have no rupee sign. */
export const pdfMoney = (paise) => `Rs. ${inr.format((paise ?? 0) / 100)}`;

/**
 * Landscape A4 table with a repeated header row, used by every report PDF.
 * `columns`: [{ key, label, width, align? }] — widths in points (page body is 782 pt wide).
 */
export function tablePdf({ title, subtitle, columns, rows, summary = [] }) {
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 30, info: { Title: title } });
  const chunks = [];
  doc.on('data', (c) => chunks.push(c));
  const done = new Promise((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const left = 30;
  const bottom = doc.page.height - 40;
  const drawHeader = () => {
    let x = left;
    const y = doc.y;
    doc.rect(left, y - 2, columns.reduce((s, c) => s + c.width, 0), 16).fill('#e5e7eb');
    doc.fillColor('#111').font('Helvetica-Bold').fontSize(8);
    for (const c of columns) {
      doc.text(c.label, x + 2, y + 2, { width: c.width - 4, align: c.align ?? 'left', lineBreak: false });
      x += c.width;
    }
    doc.y = y + 18;
  };

  doc.font('Helvetica-Bold').fontSize(14).fillColor('#111').text(title, left, 30);
  if (subtitle) doc.font('Helvetica').fontSize(9).fillColor('#555').text(subtitle);
  doc.moveDown(0.6);
  drawHeader();

  doc.font('Helvetica').fontSize(8).fillColor('#000');
  for (const row of rows) {
    if (doc.y > bottom - 14) {
      doc.addPage();
      doc.y = 30;
      drawHeader();
      doc.font('Helvetica').fontSize(8).fillColor('#000');
    }
    let x = left;
    const y = doc.y;
    for (const c of columns) {
      doc.text(String(row[c.key] ?? ''), x + 2, y, { width: c.width - 4, align: c.align ?? 'left', lineBreak: false, ellipsis: true });
      x += c.width;
    }
    doc.y = y + 13;
  }
  if (!rows.length) doc.font('Helvetica-Oblique').text('Nothing to show for these filters.', left, doc.y + 4);

  if (summary.length) {
    if (doc.y > bottom - summary.length * 13 - 10) doc.addPage();
    doc.moveDown(0.8);
    for (const [label, value] of summary) {
      doc.font('Helvetica-Bold').fontSize(9).fillColor('#000').text(`${label}: ${value}`, left, doc.y);
    }
  }
  doc.end();
  return done;
}
