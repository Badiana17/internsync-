// Attendance rules (CLAUDE.md "Attendance"): which flags a time-in/out gets,
// and when an open record counts as "missing time-out". Pure functions.
const { addDays, manilaDateTime } = require('./time');
const { distanceMeters } = require('./geo');
const { renderedMinutes, minutesToHours, isWorkday, shiftTimes } = require('./hours');

// These flags need a coordinator's approval before the hours count.
// 'late' and 'undertime' are informational only.
const REVIEW_FLAGS = ['unscheduled', 'outside_geofence', 'no_location'];
// Arriving up to 15 minutes after the shift start is still on time (group decision;
// CLAUDE.md doesn't set a grace period). 8:00 shift: 8:15 on time, 8:16 late.
const LATE_GRACE_MINUTES = 15;
const INCOMPLETE_GRACE_HOURS = 2;

// Checks the phone's GPS against the company geofence.
// location: { latitude, longitude } or null when the phone sent none.
function checkLocation(location, company) {
  if (!location) return { flag: 'no_location', distance_m: null };
  const distance = Math.round(
    distanceMeters(location.latitude, location.longitude, company.latitude, company.longitude),
  );
  return {
    flag: distance > company.geofence_radius_m ? 'outside_geofence' : null,
    distance_m: distance,
  };
}

function statusFor(flags) {
  return flags.some((f) => REVIEW_FLAGS.includes(f)) ? 'pending' : 'approved';
}

// Flags and status for a new time-in.
// timeIn is the SERVER time; schedule is the version in effect on workDate (or null).
function evaluateTimeIn({ timeIn, workDate, schedule, isHoliday, location, company }) {
  const flags = [];
  const scheduled = isWorkday(schedule, workDate) && !isHoliday;
  if (!scheduled) {
    flags.push('unscheduled'); // allowed, but the coordinator must review it
  } else {
    const lateAfter = shiftTimes(schedule, workDate).start.getTime() + LATE_GRACE_MINUTES * 60_000;
    if (new Date(timeIn).getTime() > lateAfter) flags.push('late');
  }
  const { flag, distance_m } = checkLocation(location, company);
  if (flag) flags.push(flag);
  return { flags, status: statusFor(flags), distance_m };
}

// Flags, status and rendered minutes when an open record is timed out.
// A record that is already pending stays pending.
function evaluateTimeOut({ record, timeOut, schedule, location, company }) {
  const flags = [...record.flags];
  const add = (f) => {
    if (!flags.includes(f)) flags.push(f);
  };

  const scheduled = !record.flags.includes('unscheduled') && isWorkday(schedule, record.work_date);
  if (scheduled && new Date(timeOut) < shiftTimes(schedule, record.work_date).end) add('undertime');

  const { flag, distance_m } = checkLocation(location, company);
  if (flag) add(flag);

  return {
    flags,
    status: record.status === 'pending' ? 'pending' : statusFor(flags),
    rendered_minutes: renderedMinutes(record.time_in, timeOut),
    distance_m,
  };
}

// Labels for the NEW record created when a correction is approved. It is
// 'approved' (a coordinator checked it), so these flags are informational.
function correctedRecordFlags({ timeIn, timeOut, workDate, schedule, isHoliday }) {
  if (!isWorkday(schedule, workDate) || isHoliday) return ['unscheduled'];
  const { start, end } = shiftTimes(schedule, workDate);
  const flags = [];
  if (new Date(timeIn).getTime() > start.getTime() + LATE_GRACE_MINUTES * 60_000) flags.push('late');
  if (new Date(timeOut) < end) flags.push('undertime');
  return flags;
}

// When an open record should be marked 'incomplete' by the end-of-day job:
// 2 hours after the later of (midnight after the work day) and (the scheduled
// shift end). The shift end matters for night shifts like 22:00-06:00, which
// are still running after midnight.
function incompleteDeadline(workDate, schedule) {
  let deadline = manilaDateTime(addDays(workDate, 1), '00:00');
  if (isWorkday(schedule, workDate)) {
    const { end } = shiftTimes(schedule, workDate);
    if (end > deadline) deadline = end;
  }
  return new Date(deadline.getTime() + INCOMPLETE_GRACE_HOURS * 60 * 60_000);
}

// API shape of an attendance record.
function formatRecord(r) {
  return {
    id: r.id,
    work_date: r.work_date,
    time_in: r.time_in,
    time_out: r.time_out,
    status: r.status,
    flags: r.flags,
    rendered_minutes: r.rendered_minutes,
    rendered_hours: r.rendered_minutes == null ? null : minutesToHours(r.rendered_minutes),
    corrects_record_id: r.corrects_record_id,
    reviewed_by: r.reviewed_by,
    reviewed_at: r.reviewed_at,
    review_note: r.review_note,
  };
}

module.exports = {
  REVIEW_FLAGS,
  LATE_GRACE_MINUTES,
  checkLocation,
  evaluateTimeIn,
  evaluateTimeOut,
  incompleteDeadline,
  correctedRecordFlags,
  formatRecord,
};
