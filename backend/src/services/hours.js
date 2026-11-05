// Hours computation: every rule from CLAUDE.md "Hours computation" lives here.
// These are pure functions (no database), so they are easy to unit test.
//
// Durations are integer MINUTES everywhere; hours are only for display.
const { addDays, dayKey, manilaDateTime } = require('./time');

const LUNCH_DEDUCTION_MINUTES = 60;
const LUNCH_THRESHOLD_MINUTES = 5 * 60; // lunch is deducted only if raw duration is MORE than 5 hours
const DAILY_CAP_MINUTES = 8 * 60;
const MAX_PROJECTION_DAYS = 3 * 365; // stop looking after 3 years (e.g. no workdays at all)
const BEHIND_ALERT_MINUTES = 4 * 60; // "behind schedule" once the student is half a day short or more

const minutesBetween = (from, to) => Math.floor((new Date(to) - new Date(from)) / 60_000);

// Minutes that count for ONE work day, from all of that day's sessions
// (a student may time out for lunch and time in again):
// - total = sum of (time_out - time_in) of every session
// - lunch: minus 60 minutes if the total is MORE than 5 hours, UNLESS the
//   student already took a break of 60+ minutes between sessions (they timed
//   out for lunch, so it is already off the clock; never deduct it twice)
// - capped at 8 hours
// Sessions without a time-out count 0. We never guess a time-out.
function dayMinutes(sessions) {
  const closed = sessions
    .filter((s) => s.time_in && s.time_out)
    .sort((a, b) => new Date(a.time_in) - new Date(b.time_in));
  let raw = 0;
  let longestBreak = 0;
  closed.forEach((s, i) => {
    raw += Math.max(0, minutesBetween(s.time_in, s.time_out));
    if (i > 0) longestBreak = Math.max(longestBreak, minutesBetween(closed[i - 1].time_out, s.time_in));
  });
  if (raw <= 0) return 0;
  const tookLunchBreak = longestBreak >= LUNCH_DEDUCTION_MINUTES;
  const lunch = raw > LUNCH_THRESHOLD_MINUTES && !tookLunchBreak ? LUNCH_DEDUCTION_MINUTES : 0;
  return Math.min(raw - lunch, DAILY_CAP_MINUTES);
}

// Minutes for a single record on its own (stored in attendance_records.rendered_minutes
// and shown per record). For the usual one-time-in-per-day this IS the day's total;
// totals always use dayMinutes(), so split days are counted correctly.
function renderedMinutes(timeIn, timeOut) {
  return dayMinutes([{ time_in: timeIn, time_out: timeOut }]);
}

// Sum over work days of dayMinutes(), using only records with the given status.
function minutesWithStatus(records, status) {
  const days = new Map();
  for (const r of records) {
    if (r.status !== status) continue;
    if (!days.has(r.work_date)) days.set(r.work_date, []);
    days.get(r.work_date).push(r);
  }
  let total = 0;
  for (const sessions of days.values()) total += dayMinutes(sessions);
  return total;
}

// Minutes that count toward the required hours: only 'approved' records
// (pending/rejected/incomplete/superseded don't count).
function approvedMinutes(records) {
  return minutesWithStatus(records, 'approved');
}

// Minutes of flagged records still waiting for a coordinator (shown, not counted).
function pendingMinutes(records) {
  return minutesWithStatus(records, 'pending');
}

// 125 minutes -> 2.08 hours (2 decimals, for display only)
function minutesToHours(minutes) {
  return Math.round((minutes / 60) * 100) / 100;
}

// approved hours ÷ required hours, as a percentage with 2 decimals, max 100.
function progressPercent(approvedMins, requiredHours) {
  const percent = (approvedMins / (requiredHours * 60)) * 100;
  return Math.min(100, Math.round(percent * 100) / 100);
}

// ---------- Schedules ----------

// The schedule version in effect on a date, or null.
// (effective_from / effective_to are 'YYYY-MM-DD' strings, so < and > compare correctly.)
function scheduleForDate(schedules, date) {
  return (
    schedules.find(
      (s) => s.effective_from <= date && (s.effective_to == null || s.effective_to >= date),
    ) ?? null
  );
}

function isWorkday(schedule, date) {
  return Boolean(schedule && schedule[dayKey(date)]);
}

// Actual start/end moments of the shift for a work date.
// If shift_end is not after shift_start (e.g. 22:00-06:00), the shift ends the next day.
function shiftTimes(schedule, workDate) {
  const crossesMidnight = schedule.shift_end <= schedule.shift_start;
  return {
    start: manilaDateTime(workDate, schedule.shift_start),
    end: manilaDateTime(crossesMidnight ? addDays(workDate, 1) : workDate, schedule.shift_end),
  };
}

// Minutes one full scheduled shift is worth (after lunch deduction and cap).
function shiftMinutes(schedule) {
  const { start, end } = shiftTimes(schedule, '2026-01-05'); // any date works
  return renderedMinutes(start, end);
}

// Projected completion date: walk forward day by day from startDate, and on
// each scheduled workday that isn't a holiday, subtract one full shift.
// Uses whichever schedule version is in effect on each day.
// Returns 'YYYY-MM-DD', or null if already complete / can't be projected.
function projectCompletionDate({ remainingMinutes, schedules, holidays, startDate }) {
  if (remainingMinutes <= 0) return null;
  const holidaySet = new Set(holidays);
  let left = remainingMinutes;
  let date = startDate;
  for (let i = 0; i < MAX_PROJECTION_DAYS; i++, date = addDays(date, 1)) {
    const schedule = scheduleForDate(schedules, date);
    if (!isWorkday(schedule, date) || holidaySet.has(date)) continue;
    left -= shiftMinutes(schedule);
    if (left <= 0) return date;
  }
  return null;
}

// Minutes the student would have by now if they worked every scheduled shift:
// one full shift for each scheduled, non-holiday workday from the first
// schedule up to YESTERDAY (today isn't over yet). schedules: oldest first.
function expectedMinutesToDate({ schedules, holidays, today }) {
  if (!schedules.length) return 0;
  const holidaySet = new Set(holidays);
  let total = 0;
  for (let d = schedules[0].effective_from; d < today; d = addDays(d, 1)) {
    const schedule = scheduleForDate(schedules, d);
    if (isWorkday(schedule, d) && !holidaySet.has(d)) total += shiftMinutes(schedule);
  }
  return total;
}

// Everything the progress screen needs.
// records: the student's attendance rows; holidays: 'YYYY-MM-DD' strings
// (past ones too: they matter for "behind schedule").
function progressSummary({ requiredHours, records, schedules, holidays, today }) {
  const approved = approvedMinutes(records);
  const remaining = Math.max(0, requiredHours * 60 - approved);
  // Never expect more than the required hours (a student who finished isn't "behind").
  const expected = Math.min(expectedMinutesToDate({ schedules, holidays, today }), requiredHours * 60);
  const behind = Math.max(0, expected - approved);
  // If today's shift is already finished, the projection starts tomorrow;
  // otherwise today still counts as a workday.
  const doneToday = records.some((r) => r.work_date === today && r.time_out != null);
  return {
    required_hours: requiredHours,
    rendered_hours: minutesToHours(approved),
    remaining_hours: minutesToHours(remaining),
    progress_percent: progressPercent(approved, requiredHours),
    pending_review_hours: minutesToHours(pendingMinutes(records)),
    expected_hours: minutesToHours(expected),
    behind_hours: minutesToHours(behind),
    behind_schedule: behind >= BEHIND_ALERT_MINUTES,
    completed: remaining === 0,
    projected_completion_date: projectCompletionDate({
      remainingMinutes: remaining,
      schedules,
      holidays,
      startDate: doneToday ? addDays(today, 1) : today,
    }),
  };
}

// Attendance report numbers for one student between two dates (inclusive).
// An "absent" day is a scheduled, non-holiday workday before today with no
// approved, pending or incomplete record. (Today isn't over yet, so it never counts.)
function rangeSummary({ records, schedules, holidays, from, to, today }) {
  const inRange = records.filter((r) => r.work_date >= from && r.work_date <= to);
  const current = inRange.filter((r) => r.status !== 'superseded'); // corrected originals don't count twice
  const holidaySet = new Set(holidays);
  const daysWith = (test) => new Set(current.filter(test).map((r) => r.work_date)).size;
  const attended = new Set(
    current.filter((r) => ['approved', 'pending', 'incomplete'].includes(r.status)).map((r) => r.work_date),
  );

  const absentDates = [];
  const lastDay = to < today ? to : addDays(today, -1);
  for (let d = from; d <= lastDay; d = addDays(d, 1)) {
    if (isWorkday(scheduleForDate(schedules, d), d) && !holidaySet.has(d) && !attended.has(d)) absentDates.push(d);
  }

  return {
    approved_hours: minutesToHours(approvedMinutes(inRange)),
    pending_review_hours: minutesToHours(pendingMinutes(inRange)),
    days_present: daysWith((r) => r.status === 'approved'),
    late_days: daysWith((r) => r.flags.includes('late')),
    undertime_days: daysWith((r) => r.flags.includes('undertime')),
    incomplete_records: current.filter((r) => r.status === 'incomplete').length,
    absent_days: absentDates.length,
    absent_dates: absentDates,
  };
}

// The status of each day from `from` to `to` (inclusive), for the History calendar.
// A day with records shows its best record: approved > pending > incomplete > rejected
// (superseded originals are ignored; their correction is the record that counts).
// A day without records is: holiday, absent (a past scheduled workday), today,
// scheduled (a future workday), or off. Absent matches rangeSummary().
// holidays: [{ date, name }]
const RECORD_PRIORITY = ['approved', 'pending', 'incomplete', 'rejected'];

function calendarDays({ records, schedules, holidays, from, to, today }) {
  const holidayNames = new Map(holidays.map((h) => [h.date, h.name]));
  const days = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const statuses = records.filter((r) => r.work_date === d).map((r) => r.status);
    const best = RECORD_PRIORITY.find((s) => statuses.includes(s));
    const holiday = holidayNames.get(d) ?? null;
    const workday = isWorkday(scheduleForDate(schedules, d), d) && !holiday;
    let status;
    if (best) status = best;
    else if (holiday) status = 'holiday';
    else if (!workday) status = 'off';
    else if (d < today) status = 'absent';
    else status = d === today ? 'today' : 'scheduled';
    days.push({ date: d, status, holiday });
  }
  return days;
}

module.exports = {
  DAILY_CAP_MINUTES,
  BEHIND_ALERT_MINUTES,
  dayMinutes,
  renderedMinutes,
  approvedMinutes,
  pendingMinutes,
  minutesToHours,
  progressPercent,
  scheduleForDate,
  isWorkday,
  shiftTimes,
  shiftMinutes,
  projectCompletionDate,
  expectedMinutesToDate,
  progressSummary,
  rangeSummary,
  calendarDays,
};
