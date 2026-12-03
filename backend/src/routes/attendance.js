// Student time-in / time-out. The time is ALWAYS the server's clock; the
// phone only sends its GPS position (or nothing).
const express = require('express');
const { z } = require('zod');
const sharp = require('sharp');
const { pool, withTransaction } = require('../db');
const { authenticate, requireRole, requireSetupComplete } = require('../middleware/auth');
const { validateBody } = require('../middleware/validate');
const { HttpError } = require('../middleware/errors');
const { writeAudit } = require('../services/audit');
const { manilaDate, formatManilaTime } = require('../services/time');
const { scheduleForDate, shiftTimes } = require('../services/hours');
const { loadSchedules } = require('../services/schedules');
const { evaluateTimeIn, evaluateTimeOut, formatRecord } = require('../services/attendance');
const { punchAlert } = require('../services/coordinatorAlerts');
const { notifySafely } = require('../services/push');

// Tells the student's coordinator about a late or flagged time-in/out
// (after the change is saved; a failed notification never fails the request).
async function alertCoordinator(req, { coordinatorId, ...punch }) {
  const message = punchAlert({ studentId: req.user.id, studentName: req.user.full_name, ...punch });
  if (coordinatorId && message) await notifySafely(pool, [coordinatorId], message);
}

const router = express.Router();
router.use(authenticate, requireRole('student'), requireSetupComplete);

// There is deliberately NO time field here. strictObject rejects any extra
// field (like "time_in"), because the phone's clock can't be trusted.
const locationSchema = z
  .strictObject({
    latitude: z.number().min(-90).max(90).optional(),
    longitude: z.number().min(-180).max(180).optional(),
    proof_photo: z.string().min(4).max(43692).regex(/^[A-Za-z0-9+/]+={0,2}$/).optional(),
  })
  .refine((d) => (d.latitude === undefined) === (d.longitude === undefined), 'Send both latitude and longitude, or neither.');

const toLocation = (body) =>
  body.latitude === undefined ? null : { latitude: body.latitude, longitude: body.longitude };

// Shown to the student so they know why a record needs review.
const FLAG_MESSAGES = {
  unscheduled: 'today is not a scheduled workday (or is a holiday)',
  outside_geofence: 'you are outside the company area',
  no_location: 'your location was not available',
};
function resultMessage(action, status, flags) {
  if (status === 'approved') return `${action}.`;
  const reasons = flags.filter((f) => FLAG_MESSAGES[f]).map((f) => FLAG_MESSAGES[f]);
  return `${action}, but your coordinator must review this record because ${reasons.join(' and ')}.`;
}

// Locks the student's profile row until the transaction ends, so two taps on
// "Time in" at the same moment are processed one after the other.
async function lockStudent(db, studentId) {
  const { rows: [student] } = await db.query(
    `SELECT sp.user_id, sp.company_id, sp.coordinator_id, c.latitude, c.longitude, c.geofence_radius_m
       FROM student_profiles sp
       LEFT JOIN companies c ON c.id = sp.company_id
      WHERE sp.user_id = $1
      FOR UPDATE OF sp`,
    [studentId],
  );
  if (!student?.company_id) {
    throw new HttpError(409, 'You are not assigned to a company yet. Please contact your coordinator.', { code: 'NO_COMPANY' });
  }
  return student;
}

async function findOpenRecord(db, studentId) {
  const { rows } = await db.query(
    `SELECT * FROM attendance_records
      WHERE student_id = $1 AND time_out IS NULL AND status IN ('approved', 'pending')`,
    [studentId],
  );
  return rows[0] ?? null;
}

// The database server's clock (one clock for every record).
async function serverNow(db) {
  const { rows } = await db.query('SELECT now() AS now');
  return rows[0].now;
}

router.post('/time-in', validateBody(locationSchema), async (req, res) => {
  const location = toLocation(req.body);
  let proofPhoto;
  try {
    if (req.body.proof_photo) {
    const source = Buffer.from(req.body.proof_photo, 'base64');
    if (source.length > 32768 || source.toString('base64') !== req.body.proof_photo || (await sharp(source, { limitInputPixels: 2_000_000 }).metadata()).format !== 'jpeg') throw new Error('invalid');
    proofPhoto = (await sharp(source).rotate().resize(192, 192, { fit: 'cover' }).jpeg({ quality: 70 }).toBuffer()).toString('base64');
    }
  } catch {
    throw new HttpError(400, 'The proof photo could not be processed. Please take another photo.');
  }

  const { record, distance_m, schedule, coordinatorId } = await withTransaction(async (db) => {
    const student = await lockStudent(db, req.user.id);
    const open = await findOpenRecord(db, req.user.id);
    if (open) {
      throw new HttpError(409, `You already timed in at ${formatManilaTime(open.time_in)}. Please time out first.`, {
        code: 'ALREADY_TIMED_IN',
      });
    }

    const timeIn = await serverNow(db);
    const workDate = manilaDate(timeIn); // "today" in Manila, not UTC
    const { rows: [alreadyTimedIn] } = await db.query(
      'SELECT id FROM attendance_records WHERE student_id = $1 AND work_date = $2 LIMIT 1',
      [req.user.id, workDate],
    );
    if (alreadyTimedIn) {
      throw new HttpError(409, 'You can only time in once per day. Contact your coordinator if you need an attendance correction.', { code: 'ALREADY_TIMED_IN_TODAY' });
    }
    const schedule = scheduleForDate(await loadSchedules(db, req.user.id), workDate);
    const { rowCount: holidayCount } = await db.query('SELECT 1 FROM holidays WHERE date = $1', [workDate]);
    if (!schedule || !schedule.shift_start || holidayCount > 0) {
      throw new HttpError(409, 'There is no assigned work shift today, so time in is unavailable.', { code: 'NO_SCHEDULE_TODAY' });
    }
    const { start, end } = shiftTimes(schedule, workDate);
    if (new Date(timeIn) < start || new Date(timeIn) > end) {
      throw new HttpError(409, `Time in is available only during your assigned shift (${formatManilaTime(start)}–${formatManilaTime(end)}).`, { code: 'OUTSIDE_SCHEDULE' });
    }
    const result = evaluateTimeIn({
      timeIn, workDate, schedule, isHoliday: holidayCount > 0, location, company: student,
    });

    const { rows: [created] } = await db.query(
      `INSERT INTO attendance_records (student_id, work_date, time_in, in_lat, in_lng, status, flags)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [req.user.id, workDate, timeIn, location?.latitude ?? null, location?.longitude ?? null,
        result.status, result.flags],
    );
    await writeAudit(db, req, {
      action: 'time_in',
      module: 'attendance',
      details: { record_id: created.id, work_date: workDate, status: result.status, flags: result.flags, distance_m: result.distance_m },
    });
    if (proofPhoto) {
      await db.query('INSERT INTO attendance_proof_photos (attendance_record_id, jpeg_base64) VALUES ($1, $2)', [created.id, proofPhoto]);
    }
    if (result.status === 'pending') {
      await writeAudit(db, req, { action: 'attendance_flagged', module: 'attendance', details: { record_id: created.id, flags: result.flags } });
    }
    return { record: created, distance_m: result.distance_m, schedule, coordinatorId: student.coordinator_id };
  });

  await alertCoordinator(req, {
    coordinatorId, action: 'in', time: record.time_in, flags: record.flags, status: record.status, schedule, distanceM: distance_m,
  });
  res.status(201).json({
    message: resultMessage('Timed in', record.status, record.flags),
    record: formatRecord(record),
    distance_m,
  });
});

router.post('/time-out', validateBody(locationSchema), async (req, res) => {
  const location = toLocation(req.body);

  const { record, distance_m, newFlags, coordinatorId } = await withTransaction(async (db) => {
    const student = await lockStudent(db, req.user.id);
    const open = await findOpenRecord(db, req.user.id);
    if (!open) {
      throw new HttpError(409, "You haven't timed in yet. If you forgot to time out on an earlier day, please file a correction.", {
        code: 'NOT_TIMED_IN',
      });
    }

    const timeOut = await serverNow(db);
    const schedule = scheduleForDate(await loadSchedules(db, req.user.id), open.work_date);
    const result = evaluateTimeOut({ record: open, timeOut, schedule, location, company: student });

    const { rows: [updated] } = await db.query(
      `UPDATE attendance_records
          SET time_out = $2, out_lat = $3, out_lng = $4, status = $5, flags = $6, rendered_minutes = $7
        WHERE id = $1 RETURNING *`,
      [open.id, timeOut, location?.latitude ?? null, location?.longitude ?? null,
        result.status, result.flags, result.rendered_minutes],
    );
    await writeAudit(db, req, {
      action: 'time_out',
      module: 'attendance',
      details: { record_id: open.id, status: result.status, flags: result.flags, rendered_minutes: result.rendered_minutes, distance_m: result.distance_m },
    });
    if (result.status === 'pending' && open.status !== 'pending') {
      await writeAudit(db, req, { action: 'attendance_flagged', module: 'attendance', details: { record_id: open.id, flags: result.flags } });
    }
    return {
      record: updated,
      distance_m: result.distance_m,
      newFlags: result.flags.filter((f) => !open.flags.includes(f)), // e.g. outside the area only at time-out
      coordinatorId: student.coordinator_id,
    };
  });

  await alertCoordinator(req, {
    coordinatorId, action: 'out', time: record.time_out, flags: newFlags, status: record.status, distanceM: distance_m,
  });
  res.json({
    message: resultMessage('Timed out', record.status, record.flags),
    record: formatRecord(record),
    distance_m,
  });
});

module.exports = router;
