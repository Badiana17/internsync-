// Correction request helpers (CLAUDE.md "Corrections").
const { addDays, manilaDateTime } = require('./time');

// Turns the student's "HH:MM" answers into real moments on the work date.
// A missing answer keeps the original record's time. A time-out that isn't
// after the time-in means the shift ended the next day (night shift).
function resolveCorrectionTimes({ workDate, requestedIn, requestedOut, original }) {
  const timeIn = requestedIn ? manilaDateTime(workDate, requestedIn) : original?.time_in ?? null;
  let timeOut = requestedOut ? manilaDateTime(workDate, requestedOut) : original?.time_out ?? null;
  if (requestedOut && timeIn && timeOut <= timeIn) {
    timeOut = manilaDateTime(addDays(workDate, 1), requestedOut);
  }
  return {
    timeIn: timeIn ? new Date(timeIn) : null,
    timeOut: timeOut ? new Date(timeOut) : null,
  };
}

// API shape of a correction request.
function formatCorrection(r) {
  return {
    id: r.id,
    student_id: r.student_id,
    attendance_record_id: r.attendance_record_id,
    work_date: r.work_date,
    requested_time_in: r.requested_time_in,
    requested_time_out: r.requested_time_out,
    reason: r.reason,
    status: r.status,
    review_note: r.review_note,
    reviewed_by: r.reviewed_by,
    reviewed_at: r.reviewed_at,
    corrected_record_id: r.corrected_record_id,
    created_at: r.created_at,
  };
}

module.exports = { resolveCorrectionTimes, formatCorrection };
