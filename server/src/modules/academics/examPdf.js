import PDFDocument from 'pdfkit';

const DAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const dmy = (iso) => (iso ? `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}` : '-');
const dayName = (iso) => (iso ? DAY[new Date(`${iso}T00:00:00Z`).getUTCDay()] : '-');
const fmt = (n) => (n == null ? '-' : Number.isInteger(n) ? String(n) : n.toFixed(1));

function newDoc(title) {
  const doc = new PDFDocument({ size: 'A4', margin: 36, info: { Title: title } });
  const chunks = [];
  doc.on('data', (c) => chunks.push(c));
  const done = new Promise((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  return { doc, done };
}

function schoolHeader(doc, school, top, width) {
  doc.font('Helvetica-Bold').fontSize(15).fillColor('#111').text((school.name ?? '').toUpperCase(), 36, top, { width, align: 'center' });
  const sub = [school.address, school.phone].filter(Boolean).join('  |  ');
  if (sub) doc.font('Helvetica').fontSize(8.5).fillColor('#444').text(sub, 36, doc.y + 1, { width, align: 'center' });
  doc.moveTo(36, doc.y + 4).lineTo(36 + width, doc.y + 4).lineWidth(1.2).strokeColor('#111').stroke();
  doc.y += 10;
}

function table(doc, { x, y, columns, rows, bold = [] }) {
  const rowH = 17;
  const width = columns.reduce((s, c) => s + c.width, 0);
  doc.rect(x, y, width, rowH).fill('#e5e7eb');
  let cx = x;
  doc.fillColor('#111').font('Helvetica-Bold').fontSize(9);
  for (const c of columns) {
    doc.text(c.label, cx + 4, y + 5, { width: c.width - 8, align: c.align ?? 'left', lineBreak: false });
    cx += c.width;
  }
  let cy = y + rowH;
  rows.forEach((row, i) => {
    doc.rect(x, cy, width, rowH).lineWidth(0.5).strokeColor('#bbb').stroke();
    cx = x;
    doc.font(bold.includes(i) ? 'Helvetica-Bold' : 'Helvetica').fontSize(9).fillColor('#111');
    for (const c of columns) {
      doc.text(String(row[c.key] ?? ''), cx + 4, cy + 5, { width: c.width - 8, align: c.align ?? 'left', lineBreak: false, ellipsis: true });
      cx += c.width;
    }
    cy += rowH;
  });
  return cy;
}

function signatures(doc, labels, y, width) {
  const w = width / labels.length;
  labels.forEach((label, i) => {
    const x = 36 + i * w + 12;
    doc.moveTo(x, y).lineTo(x + w - 24, y).lineWidth(0.7).strokeColor('#111').stroke();
    doc.font('Helvetica').fontSize(8).fillColor('#111').text(label, x, y + 4, { width: w - 24, align: 'center' });
  });
}

function details(doc, pairs, x, y, colWidth) {
  pairs.forEach(([label, value], i) => {
    const cx = x + (i % 2) * colWidth;
    const cy = y + Math.floor(i / 2) * 15;
    doc.font('Helvetica').fontSize(9).fillColor('#555').text(label, cx, cy, { width: 90, lineBreak: false });
    doc.font('Helvetica-Bold').fillColor('#111').text(value ?? '-', cx + 92, cy, { width: colWidth - 96, lineBreak: false, ellipsis: true });
  });
  return y + Math.ceil(pairs.length / 2) * 15;
}

/**
 * Progress reports (FR-034): one page per student and exam with subject marks, total, percentage, the Pass / Fail
 * badge, grade, class rank and three signature lines.
 */
export function reportCardsPdf({ school, session, cards }) {
  const { doc, done } = newDoc('Progress report');
  const width = doc.page.width - 72;
  cards.forEach(({ exam, row }, index) => {
    if (index) doc.addPage();
    schoolHeader(doc, school, 36, width);
    doc.font('Helvetica-Bold').fontSize(13).fillColor('#111').text('PROGRESS REPORT', 36, doc.y, { width, align: 'center' });
    doc.font('Helvetica').fontSize(10).fillColor('#333').text(`${exam.name} - Session ${session}`, 36, doc.y + 2, { width, align: 'center' });
    let y = details(doc, [['Student', row.name], ['Admission no.', row.admissionNo], ['Class', `${exam.className} - ${row.sectionName}`], ['Roll no.', row.rollNo ? String(row.rollNo) : '-'], ["Father's name", row.fatherName ?? '-']], 36, doc.y + 14, width / 2);
    const rows = row.subjects.map((x) => ({ subject: x.subjectName, max: x.maxMarks, pass: fmt(x.passMarks), marks: x.absent ? 'AB' : fmt(x.marks), result: x.passed ? 'Pass' : 'Fail' }));
    rows.push({ subject: 'Total', max: row.maxTotal, pass: '', marks: fmt(row.total), result: '' });
    y = table(doc, {
      x: 36,
      y: y + 12,
      columns: [
        { key: 'subject', label: 'Subject', width: width - 320 },
        { key: 'max', label: 'Max', width: 70, align: 'right' },
        { key: 'pass', label: 'Pass', width: 70, align: 'right' },
        { key: 'marks', label: 'Marks', width: 90, align: 'right' },
        { key: 'result', label: 'Result', width: 90, align: 'center' },
      ],
      rows,
      bold: [rows.length - 1],
    });
    const pass = row.result === 'PASS';
    doc.roundedRect(36, y + 16, 120, 26, 6).fill(pass ? '#d1fae5' : '#fee2e2');
    doc.font('Helvetica-Bold').fontSize(13).fillColor(pass ? '#065f46' : '#991b1b').text(pass ? 'PASS' : 'FAIL', 36, y + 23, { width: 120, align: 'center' });
    doc.font('Helvetica').fontSize(10).fillColor('#111');
    doc.text(`Percentage: ${row.percent.toFixed(2)}%`, 180, y + 16);
    if (row.grade) doc.text(`Grade: ${row.grade}`, 180, y + 30);
    doc.text(`Class rank: ${row.classRank ?? '-'} of ${row.classSize}`, 340, y + 16);
    doc.text(`Section rank: ${row.sectionRank ?? '-'} of ${row.sectionSize}`, 340, y + 30);
    signatures(doc, ['Class Teacher', 'Principal', 'Parent / Guardian'], y + 130, width);
  });
  if (!cards.length) doc.font('Helvetica-Oblique').fontSize(11).text('No students selected.');
  doc.end();
  return done;
}

/** Admit cards (FR-035): two per A4 sheet, with the date sheet, instructions and two signatures. */
export function admitCardsPdf({ school, session, exam, students }) {
  const { doc, done } = newDoc('Admit cards');
  const width = doc.page.width - 72;
  const half = (doc.page.height - 36) / 2;
  students.forEach((s, i) => {
    if (i && i % 2 === 0) doc.addPage();
    const top = i % 2 === 0 ? 30 : half + 18;
    if (i % 2 === 1) {
      doc.moveTo(20, half + 6).lineTo(doc.page.width - 20, half + 6).dash(4, { space: 4 }).strokeColor('#999').stroke().undash();
    }
    schoolHeader(doc, school, top, width);
    doc.font('Helvetica-Bold').fontSize(12).fillColor('#111').text(`ADMIT CARD - ${exam.name}`, 36, doc.y, { width, align: 'center' });
    doc.font('Helvetica').fontSize(9).fillColor('#444').text(`Session ${session}`, 36, doc.y + 1, { width, align: 'center' });
    let y = details(doc, [['Student', s.name], ['Roll no.', s.rollNo ? String(s.rollNo) : '-'], ['Class', `${exam.className} - ${s.sectionName}`], ['Admission no.', s.admissionNo]], 36, doc.y + 8, width / 2);
    const subjects = [...exam.subjects].sort((a, b) => (a.date ?? '9').localeCompare(b.date ?? '9'));
    y = table(doc, {
      x: 36,
      y: y + 6,
      columns: [
        { key: 'subject', label: 'Subject', width: width - 300 },
        { key: 'date', label: 'Date', width: 90 },
        { key: 'day', label: 'Day', width: 90 },
        { key: 'time', label: 'Time', width: 120 },
      ],
      rows: subjects.map((x) => ({ subject: x.subjectName, date: dmy(x.date), day: dayName(x.date), time: x.startTime ? `${x.startTime}${x.endTime ? ` - ${x.endTime}` : ''}` : '-' })),
    });
    if (exam.instructions) doc.font('Helvetica').fontSize(8).fillColor('#333').text(`Instructions: ${exam.instructions}`, 36, y + 6, { width, height: 28, ellipsis: true });
    signatures(doc, ['Class Teacher', 'Principal'], top + half - 52, width);
  });
  if (!students.length) doc.font('Helvetica-Oblique').fontSize(11).text('No students selected.');
  doc.end();
  return done;
}
