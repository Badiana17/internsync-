// Endpoints for scheduled jobs (called by a cron, e.g. GitHub Actions, since
// Render's free plan has no cron). Protected by a shared secret, not a login.
const crypto = require('node:crypto');
const express = require('express');
const { pool, withTransaction } = require('../db');
const { writeAudit } = require('../services/audit');
const { scheduleForDate } = require('../services/hours');
const { loadSchedules } = require('../services/schedules');
const { incompleteDeadline } = require('../services/attendance');
const { addDays, manilaDate, formatDateLabel } = require('../services/time');
const { notifySafely } = require('../services/push');
const { dueReminders, reminderMessage } = require('../services/reminders');
const { notTimedInAlert } = require('../services/coordinatorAlerts');

const router = express.Router();

// The cron sends the secret in the "X-Job-Secret" header.
function requireJobSecret(req, res, next) {
  const expected = process.env.JOB_SECRET;
  if (!expected) {
    console.error('JOB_SECRET is not set, so job endpoints are disabled.');
    return res.status(503).json({ error: 'Job endpoints are not configured.' });
  }
  const given = Buffer.from(req.get('x-job-secret') || '');
  const wanted = Buffer.from(expected);
  // timingSafeEqual takes the same time whether 1 or 30 characters match,
  // so the secret can't be guessed one character at a time.
  if (given.length !== wanted.length || !crypto.timingSafeEqual(given, wanted)) {
    return res.status(401).json({ error: 'Invalid job secret.' });
  }
  next();
}

// End-of-day job: any record still open after its deadline (see
// incompleteDeadline) becomes 'incomplete'. We NEVER guess a time-out; the
// student must file a correction. Safe to run as often as you like.
router.post('/close-open-attendance', requireJobSecret, async (req, res) => {
  const result = await withTransaction(async (db) => {
    const { rows: [{ now }] } = await db.query('SELECT now() AS now');
    const { rows: open } = await db.query(
      `SELECT id, student_id, work_date FROM attendance_records
        WHERE time_out IS NULL AND status IN ('approved', 'pending')
        FOR UPDATE`,
    );

    const closed = [];
    for (const record of open) {
      const schedule = scheduleForDate(await loadSchedules(db, record.student_id), record.work_date);
      if (now < incompleteDeadline(record.work_date, schedule)) continue; // shift may still be running

      await db.query("UPDATE attendance_records SET status = 'incomplete' WHERE id = $1", [record.id]);
      await writeAudit(db, req, {
        userId: null, // done by the system, not a user
        action: 'attendance_marked_incomplete',
        module: 'attendance',
        details: { record_id: record.id, student_id: record.student_id, work_date: record.work_date },
      });
      closed.push(record);
    }
    return { checked: open.length, closed };
  });

  // After the change is saved: ask each student to file a correction.
  for (const record of result.closed) {
    await notifySafely(pool, [record.student_id], {
      title: 'You forgot to time out',
      body: `Your attendance for ${formatDateLabel(record.work_date)} has no time-out. Please file a correction request.`,
      data: { url: '/student/history' },
    });
  }

  res.json({
    checked: result.checked,
    marked_incomplete: result.closed.length,
    record_ids: result.closed.map((r) => r.id),
  });
});

// Time-in and time-out reminders. The cron calls this every 15 minutes;
// each reminder is sent at most once per student per day (notification_log).
router.post('/send-reminders', requireJobSecret, async (req, res) => {
  const { rows: [{ now }] } = await pool.query('SELECT now() AS now');
  const today = manilaDate(now);
  const days = [addDays(today, -1), today];

  const { rows: students } = await pool.query(
    `SELECT u.id, u.full_name, sp.coordinator_id
       FROM users u JOIN roles r ON r.id = u.role_id JOIN student_profiles sp ON sp.user_id = u.id
      WHERE r.name = 'student' AND u.is_active`,
  );
  const ids = students.map((s) => s.id);
  const { rows: schedules } = await pool.query('SELECT * FROM schedules WHERE student_id = ANY($1)', [ids]);
  const { rows: holidays } = await pool.query('SELECT date FROM holidays WHERE date = ANY($1)', [days]);
  const { rows: records } = await pool.query(
    'SELECT student_id, work_date, time_out, status FROM attendance_records WHERE student_id = ANY($1) AND work_date = ANY($2)',
    [ids, days],
  );

  const due = dueReminders({
    now,
    students: students.map((s) => ({ id: s.id, schedules: schedules.filter((x) => x.student_id === s.id) })),
    holidays: new Set(holidays.map((h) => h.date)),
    records,
  });

  const sent = { time_in_reminder: 0, time_out_reminder: 0 };
  let alreadySent = 0;
  const notTimedIn = new Map(); // coordinator id -> students reminded to time in just now
  for (const reminder of due) {
    // Inserted only the first time today; on later runs ON CONFLICT skips it.
    const { rowCount } = await pool.query(
      `INSERT INTO notification_log (user_id, kind, work_date) VALUES ($1, $2, $3)
       ON CONFLICT (user_id, kind, work_date) DO NOTHING`,
      [reminder.studentId, reminder.kind, reminder.workDate],
    );
    if (rowCount === 0) {
      alreadySent++;
      continue;
    }
    await notifySafely(pool, [reminder.studentId], reminderMessage(reminder));
    sent[reminder.kind]++;

    const student = students.find((s) => s.id === reminder.studentId);
    if (reminder.kind === 'time_in_reminder' && student.coordinator_id) {
      if (!notTimedIn.has(student.coordinator_id)) notTimedIn.set(student.coordinator_id, []);
      notTimedIn.get(student.coordinator_id).push({ name: student.full_name, shiftStart: reminder.schedule.shift_start });
    }
  }

  // One message per coordinator listing their students who haven't timed in.
  // (Sent once a day per student, because the student's reminder is.)
  for (const [coordinatorId, list] of notTimedIn) {
    await notifySafely(pool, [coordinatorId], notTimedInAlert(list));
  }

  res.json({
    checked_students: students.length, due: due.length, sent, already_sent: alreadySent, coordinator_alerts: notTimedIn.size,
  });
});

module.exports = router;
