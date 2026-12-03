// Coordinator review: correction requests and flagged attendance, for the
// coordinator's OWN assigned students only.
//
// Golden rule (CLAUDE.md "Corrections"): raw attendance is never overwritten.
// Approving a correction creates a NEW record linked to the original
// (corrects_record_id), and the original is only marked 'superseded'.
const express = require('express');
const { z } = require('zod');
const { pool, withTransaction } = require('../db');
const { authenticate, requireRole, requireSetupComplete } = require('../middleware/auth');
const { loadStudentForStaff } = require('../middleware/access');
const { parse, validateBody, getId } = require('../middleware/validate');
const { HttpError } = require('../middleware/errors');
const { writeAudit } = require('../services/audit');
const { scheduleForDate, renderedMinutes } = require('../services/hours');
const { loadSchedules } = require('../services/schedules');
const { loadProgress } = require('../services/progress');
const { correctedRecordFlags, formatRecord } = require('../services/attendance');
const { formatCorrection } = require('../services/corrections');
const { notifySafely } = require('../services/push');
const { formatDateLabel } = require('../services/time');
const { distanceMeters } = require('../services/geo');

// Notification to the student after a review. (Sent after the change is saved.)
function reviewNotice(request, approved) {
  const day = formatDateLabel(request.work_date);
  const note = request.review_note ? ` Note: ${request.review_note}` : '';
  return {
    title: approved ? 'Correction approved ✅' : 'Correction rejected',
    body: approved
      ? `Your correction for ${day} was approved. Your hours are updated.${note}`
      : `Your correction for ${day} was rejected.${note}`,
    data: { url: '/student/requests' },
  };
}

const router = express.Router();
router.use(authenticate, requireRole('coordinator'), requireSetupComplete);

const noteSchema = z.strictObject({ note: z.string().trim().max(1000).optional() });

// ---------- Lists ----------

const statusQuery = z.object({
  status: z.enum(['pending', 'approved', 'rejected', 'all']).default('pending'),
});

// GET /review/corrections?status=pending (default)
router.get('/corrections', async (req, res) => {
  const { status } = parse(statusQuery, req.query);
  const { rows } = await pool.query(
    `SELECT cr.*, u.full_name AS student_name,
            ar.time_in AS original_time_in, ar.time_out AS original_time_out,
            ar.status AS original_status, ar.flags AS original_flags
       FROM correction_requests cr
       JOIN student_profiles sp ON sp.user_id = cr.student_id
       JOIN users u ON u.id = cr.student_id
       LEFT JOIN attendance_records ar ON ar.id = cr.attendance_record_id
      WHERE sp.coordinator_id = $1 AND ($2::text = 'all' OR cr.status = $2::text)
      ORDER BY cr.created_at`,
    [req.user.id, status],
  );
  res.json({
    corrections: rows.map((r) => ({
      ...formatCorrection(r),
      student_name: r.student_name,
      original: r.attendance_record_id
        ? { time_in: r.original_time_in, time_out: r.original_time_out, status: r.original_status, flags: r.original_flags }
        : null,
    })),
  });
});

// Where the student was at time-in/out and how far from the company (meters).
// null = no GPS for that punch. Lets the coordinator judge a geofence flag.
function punchLocation(lat, lng, r) {
  if (lat == null) return null;
  const distance_m = r.company_lat == null ? null : Math.round(distanceMeters(lat, lng, r.company_lat, r.company_lng));
  return { latitude: lat, longitude: lng, distance_m };
}

// GET /review/flagged: records waiting for review (outside geofence, no GPS, unscheduled).
router.get('/flagged', async (req, res) => {
  const { rows } = await pool.query(
    `SELECT ar.*, u.full_name AS student_name, app.jpeg_base64 AS time_in_proof_photo,
            c.name AS company_name, c.latitude AS company_lat, c.longitude AS company_lng,
            c.geofence_radius_m
       FROM attendance_records ar
       JOIN student_profiles sp ON sp.user_id = ar.student_id
       JOIN users u ON u.id = ar.student_id
       LEFT JOIN companies c ON c.id = sp.company_id
       LEFT JOIN attendance_proof_photos app ON app.attendance_record_id = ar.id
      WHERE sp.coordinator_id = $1 AND ar.status = 'pending'
      ORDER BY ar.work_date, ar.time_in`,
    [req.user.id],
  );
  res.json({
    records: rows.map((r) => ({
      ...formatRecord(r),
      time_in_proof_photo: r.time_in_proof_photo ?? null,
      student_id: r.student_id,
      student_name: r.student_name,
      still_open: r.time_out == null, // can be reviewed once the student times out
      location: {
        company: r.company_lat == null ? null : {
          name: r.company_name, latitude: r.company_lat, longitude: r.company_lng, radius_m: r.geofence_radius_m,
        },
        time_in: punchLocation(r.in_lat, r.in_lng, r),
        time_out: punchLocation(r.out_lat, r.out_lng, r),
      },
    })),
  });
});

// ---------- Correction requests ----------

// Locks the request, checks it's one of MY students and still pending.
async function lockPendingRequest(db, req) {
  const { rows: [request] } = await db.query('SELECT * FROM correction_requests WHERE id = $1 FOR UPDATE', [getId(req)]);
  if (!request) throw new HttpError(404, 'Correction request not found.');
  await loadStudentForStaff(db, req, request.student_id); // 403 if not assigned to me
  if (request.status !== 'pending') throw new HttpError(409, `This request was already ${request.status}.`);
  return request;
}

router.post('/corrections/:id/approve', validateBody(noteSchema), async (req, res) => {
  const note = req.body.note ?? null;

  const { request, corrected } = await withTransaction(async (db) => {
    const request = await lockPendingRequest(db, req);

    let original = null;
    if (request.attendance_record_id) {
      ({ rows: [original] } = await db.query(
        'SELECT * FROM attendance_records WHERE id = $1 FOR UPDATE', [request.attendance_record_id],
      ));
      if (original.status === 'superseded') {
        throw new HttpError(409, 'The original record was already corrected by another request.');
      }
      if (!original.time_out && ['approved', 'pending'].includes(original.status)) {
        throw new HttpError(409, 'The student is still timed in on this record.');
      }
    }

    // A time the student didn't ask to change stays as in the original.
    const timeIn = request.requested_time_in ?? original.time_in;
    const timeOut = request.requested_time_out ?? original.time_out;
    const schedule = scheduleForDate(await loadSchedules(db, request.student_id), request.work_date);
    const { rowCount: holidayCount } = await db.query('SELECT 1 FROM holidays WHERE date = $1', [request.work_date]);
    const flags = correctedRecordFlags({
      timeIn, timeOut, workDate: request.work_date, schedule, isHoliday: holidayCount > 0,
    });

    // 1. A NEW, approved record with the corrected times (GPS copied from the original).
    const { rows: [corrected] } = await db.query(
      `INSERT INTO attendance_records
         (student_id, work_date, time_in, time_out, in_lat, in_lng, out_lat, out_lng, status, flags,
          rendered_minutes, corrects_record_id, reviewed_by, reviewed_at, review_note)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'approved', $9, $10, $11, $12, now(), $13)
       RETURNING *`,
      [request.student_id, request.work_date, timeIn, timeOut,
        original?.in_lat ?? null, original?.in_lng ?? null, original?.out_lat ?? null, original?.out_lng ?? null,
        flags, renderedMinutes(timeIn, timeOut), original?.id ?? null, req.user.id, note],
    );

    // 2. The original keeps its times; it is only marked as replaced.
    if (original) {
      await db.query("UPDATE attendance_records SET status = 'superseded' WHERE id = $1", [original.id]);
    }

    // 3. Close the request and link it to the new record.
    const { rows: [updated] } = await db.query(
      `UPDATE correction_requests
          SET status = 'approved', reviewed_by = $2, reviewed_at = now(), review_note = $3, corrected_record_id = $4
        WHERE id = $1 RETURNING *`,
      [request.id, req.user.id, note, corrected.id],
    );

    await writeAudit(db, req, {
      action: 'correction_approved',
      module: 'corrections',
      details: {
        request_id: request.id,
        student_id: request.student_id,
        note,
        original_record_id: original?.id ?? null,
        corrected_record_id: corrected.id,
        old: original
          ? { time_in: original.time_in, time_out: original.time_out, status: original.status }
          : null,
        new: { time_in: corrected.time_in, time_out: corrected.time_out, rendered_minutes: corrected.rendered_minutes },
      },
    });
    return { request: updated, corrected };
  });

  await notifySafely(pool, [request.student_id], reviewNotice(request, true));
  res.json({
    correction: formatCorrection(request),
    corrected_record: formatRecord(corrected),
    progress: await loadProgress(pool, request.student_id),
  });
});

router.post('/corrections/:id/reject', validateBody(noteSchema), async (req, res) => {
  const note = req.body.note ?? null;

  const request = await withTransaction(async (db) => {
    const pending = await lockPendingRequest(db, req);
    // Only the request changes. Attendance records are not touched at all.
    const { rows: [updated] } = await db.query(
      `UPDATE correction_requests
          SET status = 'rejected', reviewed_by = $2, reviewed_at = now(), review_note = $3
        WHERE id = $1 RETURNING *`,
      [pending.id, req.user.id, note],
    );
    await writeAudit(db, req, {
      action: 'correction_rejected',
      module: 'corrections',
      details: { request_id: pending.id, student_id: pending.student_id, note },
    });
    return updated;
  });

  await notifySafely(pool, [request.student_id], reviewNotice(request, false));
  res.json({ correction: formatCorrection(request) });
});

// ---------- Flagged attendance ----------

async function lockFlaggedRecord(db, req) {
  const { rows: [record] } = await db.query('SELECT * FROM attendance_records WHERE id = $1 FOR UPDATE', [getId(req)]);
  if (!record) throw new HttpError(404, 'Attendance record not found.');
  await loadStudentForStaff(db, req, record.student_id); // 403 if not assigned to me
  if (record.status !== 'pending') throw new HttpError(409, `This record is ${record.status}, not waiting for review.`);
  if (!record.time_out) throw new HttpError(409, 'The student has not timed out yet. Review it after they time out.');
  return record;
}

// Approve (hours now count) or reject (hours never count) a flagged record.
// Times are not changed; only the review status, reviewer and note.
function reviewFlagged(newStatus) {
  return async (req, res) => {
    const note = req.body.note ?? null;
    const record = await withTransaction(async (db) => {
      const before = await lockFlaggedRecord(db, req);
      const { rows: [updated] } = await db.query(
        `UPDATE attendance_records
            SET status = $2, reviewed_by = $3, reviewed_at = now(), review_note = $4
          WHERE id = $1 RETURNING *`,
        [before.id, newStatus, req.user.id, note],
      );
      await writeAudit(db, req, {
        action: newStatus === 'approved' ? 'attendance_approved' : 'attendance_rejected',
        module: 'attendance',
        details: {
          record_id: before.id,
          student_id: before.student_id,
          flags: before.flags,
          note,
          old: { status: 'pending' },
          new: { status: newStatus },
        },
      });
      return updated;
    });
    res.json({ record: formatRecord(record), progress: await loadProgress(pool, record.student_id) });
  };
}

router.post('/attendance/:id/approve', validateBody(noteSchema), reviewFlagged('approved'));
router.post('/attendance/:id/reject', validateBody(noteSchema), reviewFlagged('rejected'));

module.exports = router;
