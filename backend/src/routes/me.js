// A student's own data: today's status, schedule, attendance history,
// progress, and attendance correction requests.
const express = require('express');
const { z } = require('zod');
const { pool, withTransaction } = require('../db');
const { authenticate, requireRole, requireSetupComplete } = require('../middleware/auth');
const { parse, validateBody, dateString, timeString } = require('../middleware/validate');
const { HttpError } = require('../middleware/errors');
const { writeAudit } = require('../services/audit');
const { manilaDate, addDays } = require('../services/time');
const { scheduleForDate, isWorkday, calendarDays, shiftTimes } = require('../services/hours');
const { loadSchedules, formatSchedule } = require('../services/schedules');
const { loadProgress } = require('../services/progress');
const { formatRecord } = require('../services/attendance');
const { resolveCorrectionTimes, formatCorrection } = require('../services/corrections');
const { notifySafely } = require('../services/push');
const { formatDateLabel } = require('../services/time');

const router = express.Router();
router.use(authenticate, requireRole('student'), requireSetupComplete);

const OPEN_STATUSES = ['approved', 'pending']; // with no time_out = currently timed in

// Home screen: is today a workday, and am I currently timed in?
router.get('/today', async (req, res) => {
  const today = manilaDate();
  const schedule = scheduleForDate(await loadSchedules(pool, req.user.id), today);
  const { rows: [holiday] } = await pool.query('SELECT name FROM holidays WHERE date = $1', [today]);
  const { rows: records } = await pool.query(
    `SELECT * FROM attendance_records
      WHERE student_id = $1 AND (work_date = $2 OR (time_out IS NULL AND status IN ('approved', 'pending')))
      ORDER BY time_in`,
    [req.user.id, today],
  );
  const open = records.find((r) => r.time_out == null && OPEN_STATUSES.includes(r.status));
  const serverNow = (await pool.query('SELECT now() AS now')).rows[0].now;
  const alreadyTimedInToday = records.some((r) => r.work_date === today);
  let timeInUnavailableReason = null;
  if (open) timeInUnavailableReason = 'You already have an open attendance record.';
  else if (alreadyTimedInToday) timeInUnavailableReason = 'You can only time in once per day.';
  else if (!schedule || !schedule.shift_start || holiday) timeInUnavailableReason = 'There is no assigned work shift today.';
  else {
    const { start, end } = shiftTimes(schedule, today);
    if (serverNow < start || serverNow > end) timeInUnavailableReason = 'Time in is available only during your assigned shift.';
  }
  // The company area, so the app can show "you're inside / outside" BEFORE time-in.
  // (That check runs on the phone and sends nothing; the server still decides at time-in.)
  const { rows: [company] } = await pool.query(
    `SELECT c.name, c.latitude, c.longitude, c.geofence_radius_m
       FROM student_profiles sp JOIN companies c ON c.id = sp.company_id
      WHERE sp.user_id = $1`,
    [req.user.id],
  );

  res.json({
    today,
    holiday: holiday?.name ?? null,
    is_workday: isWorkday(schedule, today) && !holiday,
    can_time_in: !timeInUnavailableReason,
    time_in_unavailable_reason: timeInUnavailableReason,
    schedule: formatSchedule(schedule),
    company: company
      ? { name: company.name, latitude: company.latitude, longitude: company.longitude, radius_m: company.geofence_radius_m }
      : null,
    open_record: open ? formatRecord(open) : null,
    records: records.filter((r) => r.work_date === today).map(formatRecord),
  });
});

const monthSchema = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM.').optional(),
});

// GET /me/calendar?month=2026-11 (default: this month): one status per day,
// for the History calendar (see calendarDays in services/hours.js).
router.get('/calendar', async (req, res) => {
  const today = manilaDate();
  const { month = today.slice(0, 7) } = parse(monthSchema, req.query);
  const from = `${month}-01`;
  const to = addDays(`${addDays(from, 31).slice(0, 7)}-01`, -1); // last day of the month
  const { rows: records } = await pool.query(
    'SELECT work_date, status FROM attendance_records WHERE student_id = $1 AND work_date BETWEEN $2 AND $3',
    [req.user.id, from, to],
  );
  const { rows: holidays } = await pool.query(
    'SELECT date, name FROM holidays WHERE date BETWEEN $1 AND $2',
    [from, to],
  );
  const schedules = await loadSchedules(pool, req.user.id);
  res.json({
    month,
    today,
    days: calendarDays({ records, schedules, holidays, from, to, today }),
  });
});

router.get('/schedule', async (req, res) => {
  const today = manilaDate();
  const schedules = await loadSchedules(pool, req.user.id);
  res.json({
    current: formatSchedule(scheduleForDate(schedules, today)),
    upcoming: schedules.filter((s) => s.effective_from > today).map(formatSchedule),
  });
});

const rangeSchema = z.object({ from: dateString.optional(), to: dateString.optional() });

router.get('/attendance', async (req, res) => {
  const { from, to } = parse(rangeSchema, req.query);
  const { rows } = await pool.query(
    `SELECT * FROM attendance_records
      WHERE student_id = $1
        AND ($2::date IS NULL OR work_date >= $2)
        AND ($3::date IS NULL OR work_date <= $3)
      ORDER BY work_date DESC, time_in DESC`,
    [req.user.id, from ?? null, to ?? null],
  );
  res.json({ records: rows.map(formatRecord) });
});

// Student details for the profile screen: OJT info, company and coordinator.
router.get('/profile', async (req, res) => {
  const { rows: [profile] } = await pool.query(
    `SELECT sp.student_no, sp.program, sp.required_hours,
            c.name AS company_name, c.address AS company_address,
            co.full_name AS coordinator_name, co.email AS coordinator_email
       FROM student_profiles sp
       LEFT JOIN companies c ON c.id = sp.company_id
       LEFT JOIN users co ON co.id = sp.coordinator_id
      WHERE sp.user_id = $1`,
    [req.user.id],
  );
  res.json({ profile: profile ?? null });
});

router.get('/progress', async (req, res) => {
  res.json({ progress: await loadProgress(pool, req.user.id) });
});

// ---------- Correction requests ----------

// Times are Manila wall-clock "HH:MM" on the work date. Give the record to
// fix (attendance_record_id), or a work_date if there's no record at all.
const correctionSchema = z
  .strictObject({
    attendance_record_id: z.number().int().positive().optional(),
    work_date: dateString.optional(),
    requested_time_in: timeString.optional(),
    requested_time_out: timeString.optional(),
    reason: z.string().trim().min(5, 'Please explain what happened (at least 5 characters).').max(1000),
  })
  .refine((d) => d.attendance_record_id || d.work_date, {
    message: 'Give the attendance_record_id to correct, or the work_date if you have no record that day.',
    path: ['attendance_record_id'],
  })
  .refine((d) => d.requested_time_in || d.requested_time_out, {
    message: 'Give the corrected time in, time out, or both.',
    path: ['requested_time_out'],
  });

router.post('/corrections', validateBody(correctionSchema), async (req, res) => {
  const { attendance_record_id, requested_time_in, requested_time_out, reason } = req.body;

  const request = await withTransaction(async (db) => {
    let original = null;
    let workDate = req.body.work_date;

    if (attendance_record_id) {
      const { rows } = await db.query(
        'SELECT * FROM attendance_records WHERE id = $1 AND student_id = $2 FOR UPDATE',
        [attendance_record_id, req.user.id],
      );
      original = rows[0];
      if (!original) throw new HttpError(404, 'Attendance record not found.'); // or not yours
      if (workDate && workDate !== original.work_date) {
        throw new HttpError(400, 'work_date does not match the attendance record.');
      }
      if (original.status === 'superseded') throw new HttpError(409, 'This record was already corrected.');
      if (!original.time_out && OPEN_STATUSES.includes(original.status)) {
        throw new HttpError(409, "You're still timed in on this record. Please time out first.");
      }
      workDate = original.work_date;
    } else if (!requested_time_in || !requested_time_out) {
      throw new HttpError(400, 'For a day with no time-in record, give both the time in and the time out.');
    }

    const { timeIn, timeOut } = resolveCorrectionTimes({
      workDate, requestedIn: requested_time_in, requestedOut: requested_time_out, original,
    });
    if (!timeOut) throw new HttpError(400, 'This record has no time-out, so please give the correct time out.');
    if (timeOut <= timeIn) throw new HttpError(400, 'Time out must be after time in.');
    if (timeOut - timeIn > 24 * 60 * 60_000) throw new HttpError(400, "A shift can't be longer than 24 hours.");
    if (timeOut > new Date()) throw new HttpError(400, "You can't correct a time that hasn't happened yet.");

    const { rows: [created] } = await db.query(
      `INSERT INTO correction_requests
         (attendance_record_id, student_id, work_date, requested_time_in, requested_time_out, reason)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [original?.id ?? null, req.user.id, workDate,
        requested_time_in ? timeIn : null, requested_time_out ? timeOut : null, reason],
    );
    await writeAudit(db, req, {
      action: 'correction_requested',
      module: 'corrections',
      details: {
        request_id: created.id,
        attendance_record_id: created.attendance_record_id,
        work_date: workDate,
        requested_time_in: created.requested_time_in,
        requested_time_out: created.requested_time_out,
      },
    });
    return created;
  });

  const { rows: [profile] } = await pool.query('SELECT coordinator_id FROM student_profiles WHERE user_id = $1', [req.user.id]);
  if (profile?.coordinator_id) {
    await notifySafely(pool, [profile.coordinator_id], {
      title: 'New correction request',
      body: `${req.user.full_name} asked to correct ${formatDateLabel(request.work_date)}.`,
      data: { url: '/coordinator/approvals' },
    });
  }
  res.status(201).json({ correction: formatCorrection(request) });
});

router.get('/corrections', async (req, res) => {
  const { rows } = await pool.query(
    'SELECT * FROM correction_requests WHERE student_id = $1 ORDER BY created_at DESC',
    [req.user.id],
  );
  res.json({ corrections: rows.map(formatCorrection) });
});

module.exports = router;
