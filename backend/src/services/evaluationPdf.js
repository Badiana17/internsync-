// Draws the filled-in On-the-Job Training Evaluation Form as a one-page A4 PDF
// that looks like the school's paper form (positions copied from
// docs/forms/eval.pdf, in points from the top-left corner).
// The 1x1 ID picture box is left empty: the real photo is pasted on the printout.
const path = require('path');
const PDFDocument = require('pdfkit');
const { AREAS, GRADE_TABLE } = require('./evaluation');

const LOGOS = path.join(__dirname, '../../assets/forms');
const GRAY = '#d9d9d9';
const DARK = '#333333';
const FONT = { regular: 'Helvetica', bold: 'Helvetica-Bold', italic: 'Helvetica-Oblique', boldItalic: 'Helvetica-BoldOblique' };

// Where each area's table is on the page: [x, labelWidth, ratingWidth, headerTop, headerBottom, row bottoms...]
const TABLES = [
  { x: 43, label: 202, rating: 39, top: 227, header: 250, rows: [272, 294, 309, 324, 339, 354], ratingSize: 8 },
  { x: 316, label: 199, rating: 38, top: 227, header: 252, rows: [278, 305, 321, 337, 353], ratingSize: 6.5 },
  { x: 43, label: 200, rating: 38, top: 379, header: 405, rows: [422, 439, 457, 474, 496], ratingSize: 8 },
  { x: 315, label: 199, rating: 38, top: 379, header: 408, rows: [427, 446, 464, 484], ratingSize: 6.5 },
];

// 'YYYY-MM-DD' -> '10/06/2026'
const shortDate = (ymd) => (ymd ? `${ymd.slice(5, 7)}/${ymd.slice(8, 10)}/${ymd.slice(0, 4)}` : '');

// 'BS Information Technology' -> 'BSIT' (used only when the full name won't fit)
function abbreviate(program) {
  const small = new Set(['of', 'in', 'and', 'the', 'major']);
  return program
    .split(/\s+/)
    .filter((w) => w && !small.has(w.toLowerCase()))
    .map((w) => (w === w.toUpperCase() ? w : w[0].toUpperCase()))
    .join('');
}

// Text on one line, made smaller (down to minSize) until it fits the width.
function fitText(doc, text, x, y, width, { size = 9, minSize = 6, font = FONT.regular, align = 'left' } = {}) {
  let s = size;
  doc.font(font).fontSize(s);
  while (s > minSize && doc.widthOfString(text) > width) doc.fontSize((s -= 0.5));
  doc.text(text, x, y, { width, align, lineBreak: false, ellipsis: true, height: s + 2 });
}

function header(doc) {
  // 1x1 ID picture box (left), school name with logos (middle), form title (right).
  doc.lineWidth(2).strokeColor(DARK);
  doc.rect(44, 20, 77, 71).fillAndStroke(GRAY, DARK);
  doc.rect(131, 20, 345, 71).stroke();
  doc.rect(485, 20, 68, 71).fillAndStroke(GRAY, DARK);
  doc.fillColor('black').font(FONT.regular).fontSize(10).text('1x1 ID Picture', 44, 51, { width: 77, align: 'center' });

  doc.image(path.join(LOGOS, 'earist-logo.jpg'), 136, 29, { width: 52, height: 52 });
  doc.image(path.join(LOGOS, 'ccs-logo.jpg'), 422, 29, { width: 51, height: 52 });
  const lines = [
    ['Republic of the Philippines', 8.5, 31],
    ["EULOGIO 'AMANG' RODRIGUEZ", 8.5, 41],
    ['INSTITUTE OF SCIENCE AND TECHNOLOGY', 8.5, 51],
    ['COLLEGE OF COMPUTING STUDIES', 8.5, 60],
    ['Nagtahan, Sampaloc, Manila', 8, 70],
  ];
  for (const [t, size, y] of lines) doc.font(FONT.regular).fontSize(size).text(t, 131, y, { width: 345, align: 'center' });

  ['ON-THE-JOB', 'TRAINING', 'EVALUATION', 'FORM'].forEach((t, i) =>
    doc.font(FONT.bold).fontSize(9).text(t, 485, 34 + i * 10.5, { width: 68, align: 'center' }));
}

// "Label: ____value____" lines, with a small caption under the line.
function blank(doc, { label, labelX, lineFrom, lineTo, y = 104, value, caption, captionX }) {
  if (label) doc.fillColor('black').font(FONT.regular).fontSize(9.5).text(label, labelX, y, { lineBreak: false });
  doc.moveTo(lineFrom, y + 12.5).lineTo(lineTo, y + 12.5).lineWidth(0.75).strokeColor('black').stroke();
  if (value) fitText(doc, value, lineFrom + 2, y + 1, lineTo - lineFrom - 4, { size: 10, align: 'center', font: FONT.bold });
  if (caption) doc.font(FONT.italic).fontSize(7.6).text(caption, captionX, y + 14, { lineBreak: false });
}

function trainee(doc, { student, evaluation }) {
  // The Course blank is short: use the full program name only if it fits at 7 pt.
  const program = student.program ?? '';
  doc.font(FONT.bold).fontSize(7);
  const course = doc.widthOfString(program) <= 61 ? program : abbreviate(program);
  blank(doc, { label: 'Name:', labelX: 43, lineFrom: 78, lineTo: 259, value: student.full_name, caption: 'Trainee', captionX: 156 });
  blank(doc, { label: 'Course:', labelX: 271, lineFrom: 308, lineTo: 373, value: course });
  doc.font(FONT.regular).fontSize(9.5).text('Inclusive Date:', 386, 104, { lineBreak: false });
  blank(doc, { lineFrom: 453, lineTo: 498, value: shortDate(evaluation.period_from), caption: 'From', captionX: 467 });
  blank(doc, { lineFrom: 507, lineTo: 552, value: shortDate(evaluation.period_to), caption: 'To', captionX: 525 });
  doc.font(FONT.regular).fontSize(9.5).text('Cooperating Office:', 43, 146, { lineBreak: false });
  doc.moveTo(138, 158.5).lineTo(552, 158.5).lineWidth(0.75).stroke();
  if (evaluation.cooperating_office) fitText(doc, evaluation.cooperating_office, 142, 147, 406, { size: 10, font: FONT.bold });

  doc.font(FONT.bold).fontSize(9).text('Directions for Evaluation:', 43, 168, { lineBreak: false });
  doc.font(FONT.boldItalic).fontSize(8.5).text(
    'Please rate the trainee according to the different areas / job factors below by indicating the corresponding points according to the scale:',
    43, 178, { width: 505, lineGap: 0.5 },
  );
  [['5 – Excellent', 73], ['4 – Very Good', 178], ['3 – Good', 283], ['2 – Poor', 363], ['1 – Needs Improvement', 438]].forEach(([t, x]) =>
    doc.font(FONT.boldItalic).fontSize(8).text(t, x, 198, { lineBreak: false }));
}

function areaTable(doc, area, index, t, ratings) {
  const right = t.x + t.label + t.rating;
  doc.lineWidth(0.75).strokeColor('black');
  // Header (gray): "AREA n:" + title, and "Rating".
  doc.rect(t.x, t.top, t.label + t.rating, t.header - t.top).fillAndStroke(GRAY, 'black');
  doc.moveTo(t.x + t.label, t.top).lineTo(t.x + t.label, t.header).stroke();
  doc.fillColor('black').font(FONT.regular).fontSize(8).text(`AREA ${index + 1}:`, t.x + 4, t.top + 2, { lineBreak: false });
  doc.font(FONT.bold).fontSize(8).text(area.title.toUpperCase(), t.x + 4, t.top + 11, { width: t.label - 8, lineGap: -0.5 });
  doc.font(FONT.regular).fontSize(t.ratingSize).text('Rating', t.x + t.label, t.top + (t.header - t.top) / 2 - 4, { width: t.rating, align: 'center' });

  // One row per item: the job factor and its rating.
  let top = t.header;
  area.items.forEach((item, i) => {
    const bottom = t.rows[i];
    doc.rect(t.x, top, t.label, bottom - top).stroke();
    doc.rect(t.x + t.label, top, t.rating, bottom - top).stroke();
    doc.font(FONT.regular).fontSize(8);
    const h = doc.heightOfString(item, { width: t.label - 8 });
    doc.text(item, t.x + 4, top + (bottom - top - h) / 2 + 0.5, { width: t.label - 8 });
    const r = ratings[i];
    if (r != null) doc.font(FONT.bold).fontSize(11).text(String(r), t.x + t.label, top + (bottom - top) / 2 - 5.5, { width: t.rating, align: 'center' });
    top = bottom;
  });
  doc.moveTo(t.x, top).lineTo(right, top).stroke();
}

function gradeTable(doc) {
  doc.rect(58, 541, 215, 124).fill(GRAY);
  doc.fillColor('black').font(FONT.regular).fontSize(7.6).text('Grade Equivalent', 58, 550, { width: 215, align: 'center', underline: true });
  const rows = [...GRADE_TABLE.map(([min, grade], i) => [i === 0 ? '97 – 100' : `${min} – ${GRADE_TABLE[i - 1][0] - 1}`, grade]), ['72 – below', '5.0']];
  rows.forEach(([range, grade], i) => {
    const col = i < 5 ? 0 : 1;
    const y = 568 + (i % 5) * 20;
    doc.text(range, col ? 165 : 75, y, { width: col ? 54 : 49, align: 'center', lineBreak: false });
    doc.text(`- ${grade}`, col ? 223 : 128, y, { lineBreak: false });
  });
}

function summaryTable(doc, summary) {
  doc.fillColor('black').font(FONT.bold).fontSize(7.6).text('SUMMARY', 300, 517, { continued: true, underline: true })
    .font(FONT.regular).text(' (Total of Scores)', { underline: true });
  const bottoms = [551, 575, 599, 623, 646, 670];
  let top = 527;
  doc.lineWidth(0.75).strokeColor('black');
  bottoms.forEach((bottom, i) => {
    const shaded = i >= 4;
    if (shaded) doc.rect(300, top, 219, bottom - top).fillAndStroke(GRAY, 'black');
    else doc.rect(300, top, 219, bottom - top).stroke();
    doc.rect(519, top, 33, bottom - top).stroke();
    doc.fillColor('black');
    if (i < 4) {
      const a = summary.areas[i];
      doc.font(FONT.bold).fontSize(7.6).text(`Area ${i + 1}. ${a.title.replace(' & ', ' and ').replace(' / ', '/')}`, 304, top + 8, { continued: true })
        .font(FONT.boldItalic).text(` (${a.max} pts)`);
      if (a.rated) doc.font(FONT.bold).fontSize(10).text(String(a.score), 519, top + 7, { width: 33, align: 'center' });
    } else {
      const label = i === 4 ? 'Total' : 'Grade Equivalent';
      doc.font(FONT.italic).fontSize(7).text(label, 304, bottom - 10, { width: 211, align: 'right' });
      const value = i === 4 ? (summary.rated ? String(summary.total) : '') : summary.grade_equivalent ?? '';
      if (value) doc.font(FONT.bold).fontSize(10).text(value, 519, top + 7, { width: 33, align: 'center' });
    }
    top = bottom;
  });
}

function signatures(doc, { evaluation, raterName, signedDate }) {
  doc.fillColor('black').font(FONT.regular).fontSize(8.5).text('Comments / Suggestions', 43, 677, { lineBreak: false });
  doc.lineWidth(0.75).moveTo(43, 710).lineTo(552, 710).stroke().moveTo(43, 732).lineTo(552, 732).stroke();
  if (evaluation.comments) {
    // Two written lines; long comments get a smaller font so they still fit.
    let size = 9;
    doc.font(FONT.regular).fontSize(size);
    while (size > 6 && doc.heightOfString(evaluation.comments, { width: 505, lineGap: 22 - size * 1.15 }) > 44) doc.fontSize((size -= 0.5));
    doc.text(evaluation.comments, 45, 710 - size - 1, { width: 505, lineGap: 22 - size * 1.15, height: 44, ellipsis: true });
  }

  doc.font(FONT.regular).fontSize(8.5).text('Rated by:', 43, 740, { lineBreak: false });
  doc.moveTo(43, 781).lineTo(288, 781).stroke().moveTo(362, 781).lineTo(552, 781).stroke();
  if (raterName) fitText(doc, raterName, 43, 769, 245, { size: 10, font: FONT.bold, align: 'center' });
  const positionDate = [evaluation.rater_position, signedDate].filter(Boolean).join(' / ');
  if (positionDate) fitText(doc, positionDate, 362, 769, 190, { size: 9.5, font: FONT.bold, align: 'center' });
  doc.font(FONT.italic).fontSize(7.6).text('Signature over printed name', 43, 783, { width: 245, align: 'center' });
  doc.text('Position / Date', 362, 783, { width: 190, align: 'center' });

  doc.rect(42, 817, 512, 7).fill('#595959');
  doc.fillColor('white').font(FONT.boldItalic).fontSize(5.5).text(
    'Before handing this evaluation form to our trainee, please put it in a white envelope, seal it, and sign across the flap. Thank you for accommodating our trainee.',
    42, 818.3, { width: 512, align: 'center', lineBreak: false },
  );
}

// data: { student: { full_name, program }, evaluation: { ratings, period_from, period_to,
//   cooperating_office, rater_position, comments, status }, summary, raterName, signedDate }
// Resolves to the PDF file as a Buffer.
function renderEvaluationPdf(data) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 0, // everything is placed by hand; no automatic page breaks
      info: { Title: `OJT Evaluation - ${data.student.full_name}`, Author: 'InternSync' },
    });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    if (data.evaluation.status !== 'submitted') {
      // Not final yet: a light "DRAFT" across the page.
      doc.save().rotate(-35, { origin: [297, 421] }).fillColor('#e5e7eb').font(FONT.bold).fontSize(120)
        .text('DRAFT', 0, 360, { width: 595, align: 'center', lineBreak: false }).restore();
    }
    header(doc);
    trainee(doc, data);
    let start = 0;
    AREAS.forEach((area, i) => {
      areaTable(doc, area, i, TABLES[i], data.evaluation.ratings.slice(start, start + area.items.length));
      start += area.items.length;
    });
    gradeTable(doc);
    summaryTable(doc, data.summary);
    signatures(doc, data);
    doc.end();
  });
}

module.exports = { renderEvaluationPdf, abbreviate };
