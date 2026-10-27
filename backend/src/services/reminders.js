// Which reminders are due right now (CLAUDE.md "Notifications"). Pure functions.
// - Time-in reminder: 15 minutes after the shift starts, if the student has
//   not timed in for that work day yet.
// - Time-out reminder: at the end of the shift, if the student is still timed in.
// The job runs every 15 minutes, so "due" is a time window; notification_log
// makes sure each reminder is sent only once.
const { addDays, manilaDate, formatShiftLabel } = require('./time');
const { scheduleForDate, isWorkday, shiftTimes } = require('./hours');

const TIME_IN_REMINDER_AFTER_MINUTES = 15;
// After this, the record is about to be marked incomplete instead (see incompleteDeadline).
const TIME_OUT_REMINDER_WINDOW_HOURS = 2;
const OPEN_STATUSES = ['approved', 'pending'];

// students: [{ id, schedules }]; holidays: Set of 'YYYY-MM-DD';
// records: attendance rows ({ student_id, work_date, time_out, status }) for yesterday and today.
// Returns [{ studentId, kind, workDate, schedule }].
function dueReminders({ now, students, holidays, records }) {
  const today = manilaDate(now);
  const due = [];
  for (const student of students) {
    // Yesterday too: a night shift (e.g. 22:00-06:00) started yesterday ends this morning.
    for (const workDate of [addDays(today, -1), today]) {
      const schedule = scheduleForDate(student.schedules, workDate);
      if (!isWorkday(schedule, workDate) || holidays.has(workDate)) continue;
      const { start, end } = shiftTimes(schedule, workDate);
      const dayRecords = records.filter(
        (r) => r.student_id === student.id && r.work_date === workDate && r.status !== 'superseded',
      );
      const stillTimedIn = dayRecords.some((r) => r.time_out == null && OPEN_STATUSES.includes(r.status));

      const remindIn = start.getTime() + TIME_IN_REMINDER_AFTER_MINUTES * 60_000;
      if (dayRecords.length === 0 && now >= remindIn && now < end) {
        due.push({ studentId: student.id, kind: 'time_in_reminder', workDate, schedule });
      }
      const remindOutUntil = end.getTime() + TIME_OUT_REMINDER_WINDOW_HOURS * 60 * 60_000;
      if (stillTimedIn && now >= end && now < remindOutUntil) {
        due.push({ studentId: student.id, kind: 'time_out_reminder', workDate, schedule });
      }
    }
  }
  return due;
}

// The notification text for a due reminder. data.url = the screen to open when tapped.
function reminderMessage({ kind, schedule }) {
  if (kind === 'time_in_reminder') {
    return {
      title: "Don't forget to time in ⏰",
      body: `Your shift started at ${formatShiftLabel(schedule.shift_start)}. Open InternSync to time in.`,
      data: { url: '/student' },
    };
  }
  return {
    title: "Don't forget to time out",
    body: `Your shift ended at ${formatShiftLabel(schedule.shift_end)}. Please time out before you leave.`,
    data: { url: '/student' },
  };
}

module.exports = { TIME_IN_REMINDER_AFTER_MINUTES, dueReminders, reminderMessage };
