// Staff view of students. Coordinators can only see and manage students
// assigned to them; admins can view all students (read-only here).
const express = require('express');
const { z } = require('zod');
const { pool, withTransaction } = require('../db');
const { authenticate, requireRole, requireSetupComplete } = require('../middleware/auth');
const { loadStudentForStaff, listStudentsForStaff } = require('../middleware/access');
const { parse, validateBody, getId, dateString, timeString } = require('../middleware/validate');
const { HttpError } = require('../middleware/errors');
const { writeAudit } = require('../services/audit');
const { manilaDate } = require('../services/time');
const { scheduleForDate } = require('../services/hours');
const { WEEK, loadSchedules, formatSchedule } = require('../services/schedules');
const { loadProgress } = require('../services/progress');
const { attendanceOverview } = require('../services/overview');
const { formatRecord } = require('../services/attendance');
const { formatCorrection } = require('../services/corrections');
const { notifySafely } = require('../services/push');
const { formatDateLabel, formatShiftLabel } = require('../services/time');

const router = express.Router();
router.use(authenticate, requireRole('coordinator', 'admin'), requireSetupComplete);

// GET /students: my assigned students (all students for admins), with
// progress, today's attendance status, and how many items are waiting for review.
router.get('/', async (req, res) => {
  const today = manilaDate();
  const list = await listStudentsForStaff(pool, req);
  const todayStatus = await loadTodayStatus(list, today);
  const students = [];
  for (const s of list) {
    students.push({
      ...s,
      progress: await loadProgress(pool, s.id, today),
      // timed_in | done | late (not in yet, 15+ min after shift start) | not_yet | off (no shift today)
      today: todayStatus.get(s.id) ?? { status: 'off', shift_start: null, time_in: null, arrived_late: false },
    });
  }
  res.json({ students });
});

// Today's status of each student (same rules as the admin dashboard).
async function loadTodayStatus(list, today) {
  const ids = list.map((s) => s.id);
  const { rows: schedules } = await pool.query('SELECT * FROM schedules WHERE student_id = ANY($1) ORDER BY effective_from', [ids]);
  const { rows: records } = await pool.query(
    `SELECT student_id, work_date, status, time_in, time_out, flags FROM attendance_records
      WHERE student_id = ANY($1) AND work_date = $2 AND status <> 'superseded'`,
    [ids, today],
  );
  const { rows: holidays } = await pool.query('SELECT date FROM holidays WHERE date = $1', [today]);
  const { today: overview } = attendanceOverview({
    students: list.map((s) => ({ ...s, schedules: schedules.filter((x) => x.student_id === s.id) })),
    records,
    holidays: holidays.map((h) => h.date),
    today,
    now: new Date(),
    days: 1,
  });
  return new Map(overview.students.map(({ student_id: id, full_name: _name, ...status }) => [id, status]));
}

router.get('/:id/schedules', async (req, res) => {
  const student = await loadStudentForStaff(pool, req, getId(req));
  const schedules = await loadSchedules(pool, student.id);
  const current = scheduleForDate(schedules, manilaDate());
  res.json({
    current_schedule_id: current?.id ?? null,
    schedules: schedules.reverse().map(formatSchedule), // newest first
  });
});

const scheduleSchema = z
  .strictObject({
    days: z.array(z.enum(WEEK)).min(1, 'Pick at least one workday.'),
    shift_start: timeString,
    shift_end: timeString, // earlier than shift_start = night shift that ends the next day
    effective_from: dateString,
  })
  .refine((d) => d.shift_start !== d.shift_end, {
    message: 'Shift start and end must be different.',
    path: ['shift_end'],
  });

// Create a schedule, or change one by adding a NEW version.
// The old version is kept and ends the day before the new one starts,
// so attendance in the past is always judged by the schedule it had then.
router.post('/:id/schedules', requireRole('coordinator'), validateBody(scheduleSchema), async (req, res) => {
  const { days, shift_start, shift_end, effective_from } = req.body;
  const today = manilaDate();

  const created = await withTransaction(async (db) => {
    const student = await loadStudentForStaff(db, req, getId(req), { lock: true });
    if (!student.is_active) throw new HttpError(409, 'This student account is deactivated.');

    const latest = (await loadSchedules(db, student.id)).at(-1);
    // The FIRST schedule may start in the past (e.g. the OJT already began).
    // Changes may not: that would rewrite past schedules.
    if (latest) {
      if (effective_from < today) {
        throw new HttpError(400, 'A schedule change can only start today or later. Past schedules are kept as they are.');
      }
      if (effective_from <= latest.effective_from) {
        throw new HttpError(400, `The new schedule must start after ${latest.effective_from}, when the latest schedule starts.`);
      }
      await db.query(
        'UPDATE schedules SET effective_to = $2::date - 1 WHERE student_id = $1 AND effective_to IS NULL',
        [student.id, effective_from],
      );
    }

    const dayFlags = WEEK.map((d) => days.includes(d));
    const { rows: [schedule] } = await db.query(
      `INSERT INTO schedules (student_id, mon, tue, wed, thu, fri, sat, sun,
                              shift_start, shift_end, effective_from, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING *`,
      [student.id, ...dayFlags, shift_start, shift_end, effective_from, req.user.id],
    );
    await writeAudit(db, req, {
      action: latest ? 'schedule_changed' : 'schedule_created',
      module: 'schedules',
      details: {
        student_id: student.id,
        schedule_id: schedule.id,
        old: latest ? formatSchedule(latest) : null,
        new: formatSchedule(schedule),
      },
    });
    return schedule;
  });

  const s = formatSchedule(created);
  await notifySafely(pool, [created.student_id], {
    title: 'Your OJT schedule changed',
    body: `From ${formatDateLabel(s.effective_from)}: ${s.days.map((d) => d[0].toUpperCase() + d.slice(1)).join(', ')}, ` +
      `${formatShiftLabel(s.shift_start)} – ${formatShiftLabel(s.shift_end)}.`,
    data: { url: '/student' },
  });
  res.status(201).json({ schedule: s });
});

const rangeSchema = z.object({ from: dateString.optional(), to: dateString.optional() });

// One student's attendance history (every record, including superseded originals).
router.get('/:id/attendance', async (req, res) => {
  const student = await loadStudentForStaff(pool, req, getId(req));
  const { from, to } = parse(rangeSchema, req.query);
  const { rows } = await pool.query(
    `SELECT * FROM attendance_records
      WHERE student_id = $1
        AND ($2::date IS NULL OR work_date >= $2)
        AND ($3::date IS NULL OR work_date <= $3)
      ORDER BY work_date DESC, time_in DESC`,
    [student.id, from ?? null, to ?? null],
  );
  res.json({ student, records: rows.map(formatRecord) });
});

// One student's correction requests (all statuses), newest first.
router.get('/:id/corrections', async (req, res) => {
  const student = await loadStudentForStaff(pool, req, getId(req));
  const { rows } = await pool.query(
    'SELECT * FROM correction_requests WHERE student_id = $1 ORDER BY created_at DESC',
    [student.id],
  );
  res.json({ student, corrections: rows.map(formatCorrection) });
});

router.get('/:id/progress', async (req, res) => {
  const student = await loadStudentForStaff(pool, req, getId(req));
  res.json({ student, progress: await loadProgress(pool, student.id) });
});

module.exports = router;
