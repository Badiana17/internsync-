// Unit tests for every case in CLAUDE.md "Hours computation":
// normal day, short day, over 8 hours, late arrival, missing time-out,
// flagged record, holiday, shift that crosses midnight. (No database needed.)
const test = require('node:test');
const assert = require('node:assert');
const { manilaDateTime: at } = require('../src/services/time');
const hours = require('../src/services/hours');
const { evaluateTimeIn, evaluateTimeOut, incompleteDeadline } = require('../src/services/attendance');

// Mon-Fri 08:00-17:00 (Postgres returns TIME as 'HH:MM:SS')
const DAY_SHIFT = {
  effective_from: '2026-01-01', effective_to: null,
  mon: true, tue: true, wed: true, thu: true, fri: true, sat: false, sun: false,
  shift_start: '08:00:00', shift_end: '17:00:00',
};
const NIGHT_SHIFT = { ...DAY_SHIFT, shift_start: '22:00:00', shift_end: '06:00:00' };
const COMPANY = { latitude: 10.3304, longitude: 123.9057, geofence_radius_m: 150 };
const AT_COMPANY = { latitude: 10.3304, longitude: 123.9057 };
const MON = '2026-10-26';
const TUE = '2026-10-27';

// An attendance record (session) from Manila clock times.
const rec = (date, from, to, status = 'approved') =>
  ({ work_date: date, status, time_in: at(date, from), time_out: to ? at(date, to) : null });

const timeIn = (time, extra = {}) =>
  evaluateTimeIn({ timeIn: at(MON, time), workDate: MON, schedule: DAY_SHIFT, isHoliday: false, location: AT_COMPANY, company: COMPANY, ...extra });

test('normal day: 08:00-17:00 is 9h minus 1h lunch = 8.00 hours', () => {
  const minutes = hours.renderedMinutes(at(MON, '08:00'), at(MON, '17:00'));
  assert.strictEqual(minutes, 480);
  assert.strictEqual(hours.minutesToHours(minutes), 8);

  const { flags, status } = timeIn('07:55'); // on time, at the company
  assert.deepStrictEqual(flags, []);
  assert.strictEqual(status, 'approved');
});

test('short day: 5 hours or less gets no lunch deduction', () => {
  assert.strictEqual(hours.renderedMinutes(at(MON, '08:00'), at(MON, '12:00')), 240);
  assert.strictEqual(hours.renderedMinutes(at(MON, '08:00'), at(MON, '13:00')), 300); // exactly 5h: no deduction
  assert.strictEqual(hours.renderedMinutes(at(MON, '08:00'), at(MON, '13:01')), 241); // 5h01m: lunch deducted
});

test('over 8 hours: capped at 480 minutes per day', () => {
  assert.strictEqual(hours.renderedMinutes(at(MON, '07:00'), at(MON, '19:00')), 480);

  // Two sessions on the same day (07:00-12:00 + 12:30-19:00 = 11.5 h) still count 8 h that day.
  const records = [rec(MON, '07:00', '12:00'), rec(MON, '12:30', '19:00'), rec(TUE, '08:00', '09:40')];
  assert.strictEqual(hours.approvedMinutes(records), 480 + 100);
});

test('timed out for lunch: the lunch hour is never deducted twice', () => {
  // 08:00-13:30 + 14:30-17:00: 8 h of work; lunch (13:30-14:30) was already off the clock.
  assert.strictEqual(hours.dayMinutes([rec(MON, '08:00', '13:30'), rec(MON, '14:30', '17:00')]), 480);
  // Only a 30-minute break between sessions: the 1-hour lunch is still deducted.
  assert.strictEqual(hours.dayMinutes([rec(MON, '08:00', '12:00'), rec(MON, '12:30', '17:00')]), 450);
  // One time-in for the whole day: the normal rule.
  assert.strictEqual(hours.dayMinutes([rec(MON, '08:00', '17:00')]), 480);
});

test('late arrival: labelled "late" after the 15-minute grace, still approved, counts the real time worked', () => {
  assert.deepStrictEqual(timeIn('08:15').flags, []); // within the grace period
  assert.deepStrictEqual(timeIn('08:16').flags, ['late']);
  const late = timeIn('08:37');
  assert.deepStrictEqual(late.flags, ['late']);
  assert.strictEqual(late.status, 'approved'); // informational only
  assert.strictEqual(hours.renderedMinutes(at(MON, '08:37'), at(MON, '17:00')), 443); // 8h23m - 1h lunch

  // Leaving early is labelled "undertime", also informational only.
  const out = evaluateTimeOut({
    record: { work_date: MON, time_in: at(MON, '08:37'), flags: late.flags, status: late.status },
    timeOut: at(MON, '16:00'), schedule: DAY_SHIFT, location: AT_COMPANY, company: COMPANY,
  });
  assert.deepStrictEqual(out.flags, ['late', 'undertime']);
  assert.strictEqual(out.status, 'approved');
});

test('missing time-out: never guessed, counts 0, marked incomplete after the deadline', () => {
  assert.strictEqual(hours.renderedMinutes(at(MON, '08:00'), null), 0);
  const records = [{ work_date: MON, status: 'incomplete', rendered_minutes: null, time_out: null }];
  assert.strictEqual(hours.approvedMinutes(records), 0);

  // Day shift: the end-of-day job closes it from 02:00 the next morning (midnight + 2h grace).
  assert.deepStrictEqual(incompleteDeadline(MON, DAY_SHIFT), at(TUE, '02:00'));
});

test('flagged (pending) record does not count until a coordinator approves it', () => {
  const records = [
    rec(MON, '08:00', '17:00', 'pending'),
    rec(TUE, '08:00', '17:00', 'approved'),
    rec('2026-10-28', '08:00', '17:00', 'rejected'),
  ];
  assert.strictEqual(hours.approvedMinutes(records), 480);

  const summary = hours.progressSummary({
    requiredHours: 486, records, schedules: [DAY_SHIFT], holidays: [], today: '2026-10-29',
  });
  assert.strictEqual(summary.rendered_hours, 8);
  assert.strictEqual(summary.pending_review_hours, 8); // shown separately, not counted
  assert.strictEqual(summary.remaining_hours, 478);
});

test('holiday: time-in is flagged for review, and the projection skips the holiday', () => {
  const onHoliday = timeIn('08:00', { isHoliday: true });
  assert.deepStrictEqual(onHoliday.flags, ['unscheduled']);
  assert.strictEqual(onHoliday.status, 'pending');

  // 16 hours left, starting Thu Oct 29: Thu + Fri would finish it...
  const args = { remainingMinutes: 16 * 60, schedules: [DAY_SHIFT], startDate: '2026-10-29' };
  assert.strictEqual(hours.projectCompletionDate({ ...args, holidays: [] }), '2026-10-30');
  // ...but if Fri is a holiday, skip it and the weekend: Mon Nov 2.
  assert.strictEqual(hours.projectCompletionDate({ ...args, holidays: ['2026-10-30'] }), '2026-11-02');
});

test('shift that crosses midnight (22:00-06:00)', () => {
  const start = at(MON, '22:20');
  const end = at(TUE, '06:00');
  assert.strictEqual(hours.renderedMinutes(start, end), 400); // 7h40m - 1h lunch
  assert.strictEqual(hours.shiftMinutes(NIGHT_SHIFT), 420); // a full 8h night shift

  const tin = evaluateTimeIn({ timeIn: start, workDate: MON, schedule: NIGHT_SHIFT, isHoliday: false, location: AT_COMPANY, company: COMPANY });
  assert.deepStrictEqual(tin.flags, ['late']);

  // The shift ends 06:00 the NEXT day, so leaving at 05:00 is undertime.
  const out = evaluateTimeOut({
    record: { work_date: MON, time_in: start, flags: tin.flags, status: tin.status },
    timeOut: at(TUE, '05:00'), schedule: NIGHT_SHIFT, location: AT_COMPANY, company: COMPANY,
  });
  assert.deepStrictEqual(out.flags, ['late', 'undertime']);

  // The end-of-day job must not close a night shift at midnight: deadline = 06:00 + 2h.
  assert.deepStrictEqual(incompleteDeadline(MON, NIGHT_SHIFT), at(TUE, '08:00'));
});

test('progress %: approved hours ÷ the student\'s required hours, max 100%', () => {
  assert.strictEqual(hours.progressPercent(243 * 60, 486), 50);
  assert.strictEqual(hours.progressPercent(100 * 60, 600), 16.67);
  assert.strictEqual(hours.progressPercent(500 * 60, 486), 100);
});

test('projected completion date follows the schedule in effect on each day', () => {
  // 3 full days from Thu Oct 29: Thu, Fri, (weekend skipped) Mon Nov 2
  assert.strictEqual(
    hours.projectCompletionDate({ remainingMinutes: 3 * 480, schedules: [DAY_SHIFT], holidays: [], startDate: '2026-10-29' }),
    '2026-11-02',
  );

  // From Nov 2 the student switches to 4-hour half days (no lunch deduction):
  // Thu 8h + Fri 8h + Mon 4h + Tue 4h = 24h -> Tue Nov 3
  const v1 = { ...DAY_SHIFT, effective_to: '2026-11-01' };
  const v2 = { ...DAY_SHIFT, effective_from: '2026-11-02', shift_end: '12:00:00' };
  assert.strictEqual(
    hours.projectCompletionDate({ remainingMinutes: 24 * 60, schedules: [v1, v2], holidays: [], startDate: '2026-10-29' }),
    '2026-11-03',
  );

  // Already complete, or no schedule at all: no date.
  assert.strictEqual(hours.projectCompletionDate({ remainingMinutes: 0, schedules: [DAY_SHIFT], holidays: [], startDate: MON }), null);
  assert.strictEqual(hours.projectCompletionDate({ remainingMinutes: 60, schedules: [], holidays: [], startDate: MON }), null);
});

test('behind schedule: expected hours up to yesterday vs approved hours', () => {
  // OJT starts Mon Oct 26; today is Fri Oct 30, so Mon-Thu are expected (4 x 8h = 32h).
  const schedules = [{ ...DAY_SHIFT, effective_from: MON }];
  const today = '2026-10-30';
  assert.strictEqual(hours.expectedMinutesToDate({ schedules, holidays: [], today }), 32 * 60);
  // A holiday on Wed is not expected.
  assert.strictEqual(hours.expectedMinutesToDate({ schedules, holidays: ['2026-10-28'], today }), 24 * 60);

  const summary = (records) => hours.progressSummary({ requiredHours: 486, records, schedules, holidays: [], today });

  // Worked Mon-Wed, absent Thu: 8h behind -> flagged.
  const absentThu = summary([rec(MON, '08:00', '17:00'), rec(TUE, '08:00', '17:00'), rec('2026-10-28', '08:00', '17:00')]);
  assert.strictEqual(absentThu.expected_hours, 32);
  assert.strictEqual(absentThu.behind_hours, 8);
  assert.strictEqual(absentThu.behind_schedule, true);

  // Every day worked, one day 2h short: behind, but under the half-day alert.
  const shortDay = summary([
    rec(MON, '08:00', '17:00'), rec(TUE, '08:00', '17:00'), rec('2026-10-28', '08:00', '17:00'), rec('2026-10-29', '08:00', '15:00'),
  ]);
  assert.strictEqual(shortDay.behind_hours, 2);
  assert.strictEqual(shortDay.behind_schedule, false);

  // A pending (flagged) day doesn't count yet, so it still shows as behind.
  const pendingThu = summary([
    rec(MON, '08:00', '17:00'), rec(TUE, '08:00', '17:00'), rec('2026-10-28', '08:00', '17:00'), rec('2026-10-29', '08:00', '17:00', 'pending'),
  ]);
  assert.strictEqual(pendingThu.behind_hours, 8);

  // Never expected to exceed the required hours.
  const tiny = hours.progressSummary({ requiredHours: 10, records: [], schedules, holidays: [], today });
  assert.strictEqual(tiny.expected_hours, 10);
  // No schedule yet: nothing expected.
  assert.strictEqual(hours.progressSummary({ requiredHours: 486, records: [], schedules: [], holidays: [], today }).behind_hours, 0);
});

test('calendar: one status per day', () => {
  const schedules = [{ ...DAY_SHIFT, effective_from: MON }];
  const days = hours.calendarDays({
    records: [
      { work_date: MON, status: 'superseded' }, // corrected: its correction is what shows
      { work_date: MON, status: 'approved' },
      { work_date: TUE, status: 'pending' },
      { work_date: '2026-10-28', status: 'incomplete' },
    ],
    schedules,
    holidays: [{ date: '2026-10-29', name: 'Test Holiday' }],
    from: '2026-10-25', // Sunday, before the OJT started
    to: '2026-11-03',
    today: '2026-11-02',
  });
  assert.deepStrictEqual(
    days.map((d) => [d.date, d.status]),
    [
      ['2026-10-25', 'off'],
      ['2026-10-26', 'approved'],
      ['2026-10-27', 'pending'],
      ['2026-10-28', 'incomplete'],
      ['2026-10-29', 'holiday'],
      ['2026-10-30', 'absent'], // scheduled Friday, no record
      ['2026-10-31', 'off'], // weekend
      ['2026-11-01', 'off'],
      ['2026-11-02', 'today'],
      ['2026-11-03', 'scheduled'],
    ],
  );
  assert.strictEqual(days[4].holiday, 'Test Holiday');
});
