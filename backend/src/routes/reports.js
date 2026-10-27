// Attendance report for a date range: per student, the records plus a summary
// (approved hours, pending hours, late/undertime days, absences).
// Coordinators get their assigned students; admins get everyone.
const express = require('express');
const { z } = require('zod');
const { pool } = require('../db');
const { authenticate, requireRole, requireSetupComplete } = require('../middleware/auth');
const { loadStudentForStaff, listStudentsForStaff } = require('../middleware/access');
const { parse, dateString } = require('../middleware/validate');
const { manilaDate } = require('../services/time');
const { rangeSummary } = require('../services/hours');
const { loadSchedules } = require('../services/schedules');
const { formatRecord } = require('../services/attendance');

const MAX_RANGE_DAYS = 366;

const router = express.Router();
router.use(authenticate, requireRole('coordinator', 'admin'), requireSetupComplete);

const reportQuery = z
  .object({
    from: dateString,
    to: dateString,
    student_id: z.coerce.number().int().positive().optional(), // one student, or all of mine
  })
  .refine((d) => d.from <= d.to, { message: '"from" must be on or before "to".', path: ['to'] })
  .refine((d) => (new Date(d.to) - new Date(d.from)) / 86_400_000 < MAX_RANGE_DAYS, {
    message: `The range can be at most ${MAX_RANGE_DAYS} days.`,
    path: ['to'],
  });

// GET /reports/attendance?from=2026-10-01&to=2026-10-31[&student_id=5]
router.get('/attendance', async (req, res) => {
  const { from, to, student_id } = parse(reportQuery, req.query);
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
      records: records.map(formatRecord),
    });
  }

  res.json({ from, to, generated_at: new Date().toISOString(), students: report });
});

module.exports = router;
