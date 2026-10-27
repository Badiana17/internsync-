// Attendance & progress report for a date range (DFD process 7.0): per student,
// the records plus a summary (approved hours, pending hours, late/undertime
// days, absences) and overall OJT progress.
// Coordinators get their assigned students; admins get everyone.
// ?format=csv downloads a spreadsheet instead of JSON.
const express = require('express');
const { z } = require('zod');
const { pool } = require('../db');
const { authenticate, requireRole, requireSetupComplete } = require('../middleware/auth');
const { loadStudentForStaff, listStudentsForStaff } = require('../middleware/access');
const { parse, dateString } = require('../middleware/validate');
const { writeAudit } = require('../services/audit');
const { manilaDate } = require('../services/time');
const { rangeSummary } = require('../services/hours');
const { loadSchedules } = require('../services/schedules');
const { loadProgress } = require('../services/progress');
const { formatRecord } = require('../services/attendance');

const MAX_RANGE_DAYS = 366;

const router = express.Router();
router.use(authenticate, requireRole('coordinator', 'admin'), requireSetupComplete);

const reportQuery = z
  .object({
    from: dateString,
    to: dateString,
    student_id: z.coerce.number().int().positive().optional(), // one student, or all of mine
    format: z.enum(['json', 'csv']).default('json'),
  })
  .refine((d) => d.from <= d.to, { message: '"from" must be on or before "to".', path: ['to'] })
  .refine((d) => (new Date(d.to) - new Date(d.from)) / 86_400_000 < MAX_RANGE_DAYS, {
    message: `The range can be at most ${MAX_RANGE_DAYS} days.`,
    path: ['to'],
  });

// One CSV cell. Quotes values that contain commas, quotes or line breaks, and
// neutralizes text starting with = + - @ so a spreadsheet won't run it as a
// formula ("CSV injection").
function csvCell(value) {
  if (value == null) return '';
  let text = String(value);
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

const CSV_COLUMNS = [
  ['Student no.', (r) => r.student.student_no],
  ['Name', (r) => r.student.full_name],
  ['Program', (r) => r.student.program],
  ['Company', (r) => r.student.company_name],
  ['Approved hours (range)', (r) => r.summary.approved_hours],
  ['Pending review hours (range)', (r) => r.summary.pending_review_hours],
  ['Days present', (r) => r.summary.days_present],
  ['Late days', (r) => r.summary.late_days],
  ['Undertime days', (r) => r.summary.undertime_days],
  ['Missing time-outs', (r) => r.summary.incomplete_records],
  ['Absent days', (r) => r.summary.absent_days],
  ['Absent dates', (r) => r.summary.absent_dates.join(' ')],
  ['Total rendered hours', (r) => r.progress.rendered_hours],
  ['Required hours', (r) => r.progress.required_hours],
  ['Progress %', (r) => r.progress.progress_percent],
  ['Projected completion', (r) => r.progress.projected_completion_date],
];

function toCsv(report) {
  const lines = [CSV_COLUMNS.map(([title]) => csvCell(title)).join(',')];
  for (const row of report) lines.push(CSV_COLUMNS.map(([, get]) => csvCell(get(row))).join(','));
  // The BOM tells Excel the file is UTF-8, so names like "Peñaranda" show correctly.
  return `﻿${lines.join('\r\n')}\r\n`;
}

// GET /reports/attendance?from=2026-10-01&to=2026-10-31[&student_id=5][&format=csv]
router.get('/attendance', async (req, res) => {
  const { from, to, student_id, format } = parse(reportQuery, req.query);
  const students = student_id
    ? [await loadStudentForStaff(pool, req, student_id)] // 403 if not my student
    : await listStudentsForStaff(pool, req);

  const { rows: holidayRows } = await pool.query(
    'SELECT date FROM holidays WHERE date BETWEEN $1 AND $2', [from, to],
  );
  const holidays = holidayRows.map((h) => h.date);
  const today = manilaDate();

  const report = [];
  for (const s of students) {
    const { rows: records } = await pool.query(
      `SELECT * FROM attendance_records
        WHERE student_id = $1 AND work_date BETWEEN $2 AND $3
        ORDER BY work_date, time_in`,
      [s.id, from, to],
    );
    report.push({
      student: { id: s.id, full_name: s.full_name, student_no: s.student_no, program: s.program, company_name: s.company_name },
      summary: rangeSummary({ records, schedules: await loadSchedules(pool, s.id), holidays, from, to, today }),
      progress: await loadProgress(pool, s.id, today),
      records: records.map(formatRecord),
    });
  }

  if (format === 'csv') {
    // Exporting personal data: keep a record of who downloaded what.
    await writeAudit(pool, req, {
      action: 'report_exported',
      module: 'reports',
      details: { from, to, student_id: student_id ?? null, students: report.length, format: 'csv' },
    });
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set('Content-Disposition', `attachment; filename="attendance-report_${from}_to_${to}.csv"`);
    return res.send(toCsv(report));
  }

  res.json({ from, to, generated_at: new Date().toISOString(), students: report });
});

module.exports = router;
