// Numbers for the admin dashboard: who is in today, and attendance over the
// last few days. Pure function (no database), so it is easy to unit test.
const { addDays } = require('./time');
const { scheduleForDate, isWorkday, shiftTimes } = require('./hours');
const { LATE_GRACE_MINUTES } = require('./attendance');

const OPEN_STATUSES = ['approved', 'pending']; // with no time_out = currently timed in

// students: [{ id, full_name, schedules }] (schedules oldest first)
// records:  attendance rows of the last `days` days (superseded ones left out)
// holidays: 'YYYY-MM-DD' strings; now: the current moment (to tell who is late)
function attendanceOverview({ students, records, holidays, today, now, days = 7 }) {
  const holidaySet = new Set(holidays);
  // The schedule if `date` is a scheduled, non-holiday workday for the student, else null.
  const shiftOn = (student, date) => {
    const schedule = scheduleForDate(student.schedules, date);
    return isWorkday(schedule, date) && !holidaySet.has(date) ? schedule : null;
  };
  const recordsOf = (student, date) => records.filter((r) => r.student_id === student.id && r.work_date === date);

  // Today: everyone who is scheduled today or has a record today.
  // status: timed_in | done | late (shift started 15+ min ago, no time-in) | not_yet
  const todayList = [];
  for (const s of students) {
    const mine = recordsOf(s, today);
    const schedule = shiftOn(s, today);
    if (!schedule && !mine.length) continue;
    let status;
    if (mine.some((r) => r.time_out == null && OPEN_STATUSES.includes(r.status))) status = 'timed_in';
    else if (mine.length) status = 'done';
    else {
      const lateAfter = shiftTimes(schedule, today).start.getTime() + LATE_GRACE_MINUTES * 60_000;
      status = now.getTime() > lateAfter ? 'late' : 'not_yet';
    }
    const firstIn = mine.map((r) => r.time_in).sort((a, b) => new Date(a) - new Date(b))[0] ?? null;
    todayList.push({
      student_id: s.id,
      full_name: s.full_name,
      status,
      shift_start: schedule ? schedule.shift_start.slice(0, 5) : null, // null = not scheduled today
      time_in: firstIn,
      arrived_late: mine.some((r) => r.flags?.includes('late')),
    });
  }

  // Each day: how many students were present (approved), still need review
  // (pending / no time-out), or were absent (scheduled, no record).
  // Today isn't over, so nobody is absent yet today (absent: null).
  const daily = [];
  for (let i = days - 1; i >= 0; i--) {
    const date = addDays(today, -i);
    const day = { date, scheduled: 0, present: 0, needs_review: 0, absent: date < today ? 0 : null };
    for (const s of students) {
      const statuses = recordsOf(s, date).map((r) => r.status);
      const scheduled = Boolean(shiftOn(s, date));
      if (scheduled) day.scheduled++;
      if (statuses.includes('approved')) day.present++;
      else if (statuses.includes('pending') || statuses.includes('incomplete')) day.needs_review++;
      else if (scheduled && date < today) day.absent++;
    }
    daily.push(day);
  }

  const count = (status) => todayList.filter((t) => t.status === status).length;
  return {
    today: {
      scheduled: todayList.filter((t) => t.shift_start).length,
      timed_in: count('timed_in'),
      done: count('done'),
      late: count('late'),
      not_yet: count('not_yet'),
      students: todayList,
    },
    daily,
  };
}

module.exports = { attendanceOverview };
