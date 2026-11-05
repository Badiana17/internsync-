// Unit tests for the admin dashboard's attendance overview. (No database needed.)
const test = require('node:test');
const assert = require('node:assert');
const { manilaDateTime: at } = require('../src/services/time');
const { attendanceOverview } = require('../src/services/overview');

// Mon-Fri 08:00-17:00
const DAY_SHIFT = {
  effective_from: '2026-10-01', effective_to: null,
  mon: true, tue: true, wed: true, thu: true, fri: true, sat: false, sun: false,
  shift_start: '08:00:00', shift_end: '17:00:00',
};
const TODAY = '2026-10-30'; // Friday
const student = (id, name, schedules = [DAY_SHIFT]) => ({ id, full_name: name, schedules });
const rec = (studentId, date, status, out = true) => ({
  student_id: studentId, work_date: date, status, time_in: at(date, '08:00'), time_out: out ? at(date, '17:00') : null,
});

test('today: timed in, done, late and not yet', () => {
  const students = [
    student(1, 'In Now'), student(2, 'Done'), student(3, 'No Show'),
    student(4, 'Weekend Only', [{ ...DAY_SHIFT, mon: false, tue: false, wed: false, thu: false, fri: false, sat: true }]),
  ];
  const records = [rec(1, TODAY, 'approved', false), rec(2, TODAY, 'approved')];

  const at0810 = attendanceOverview({ students, records, holidays: [], today: TODAY, now: at(TODAY, '08:10') });
  assert.deepStrictEqual(
    at0810.today.students.map((s) => [s.full_name, s.status]),
    [['In Now', 'timed_in'], ['Done', 'done'], ['No Show', 'not_yet']], // not scheduled today = not listed
  );
  assert.strictEqual(at0810.today.scheduled, 3);

  // After the 15-minute grace, "not yet" becomes "late".
  const at0830 = attendanceOverview({ students, records, holidays: [], today: TODAY, now: at(TODAY, '08:30') });
  assert.strictEqual(at0830.today.students[2].status, 'late');
  assert.deepStrictEqual(
    [at0830.today.timed_in, at0830.today.done, at0830.today.late, at0830.today.not_yet],
    [1, 1, 1, 0],
  );

  // On a holiday nobody is scheduled.
  const holiday = attendanceOverview({ students, records: [], holidays: [TODAY], today: TODAY, now: at(TODAY, '09:00') });
  assert.strictEqual(holiday.today.students.length, 0);
});

test('daily: present, needs review and absent per day (today is never absent yet)', () => {
  const students = [student(1, 'A'), student(2, 'B'), student(3, 'C')];
  const records = [
    rec(1, '2026-10-29', 'approved'),
    rec(2, '2026-10-29', 'pending'), // flagged
    // student 3: no record on Thu -> absent
    rec(1, TODAY, 'approved', false),
  ];
  const { daily } = attendanceOverview({ students, records, holidays: [], today: TODAY, now: at(TODAY, '09:00'), days: 7 });
  assert.strictEqual(daily.length, 7);
  assert.strictEqual(daily[0].date, '2026-10-24');

  const thu = daily.find((d) => d.date === '2026-10-29');
  assert.deepStrictEqual(thu, { date: '2026-10-29', scheduled: 3, present: 1, needs_review: 1, absent: 1 });

  const sat = daily.find((d) => d.date === '2026-10-24');
  assert.deepStrictEqual(sat, { date: '2026-10-24', scheduled: 0, present: 0, needs_review: 0, absent: 0 });

  const today = daily.at(-1);
  assert.deepStrictEqual(today, { date: TODAY, scheduled: 3, present: 1, needs_review: 0, absent: null });
});
