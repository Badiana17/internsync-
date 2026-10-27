// Unit tests: correction times, labels on corrected records, report summary.
const test = require('node:test');
const assert = require('node:assert');
const { manilaDateTime: at } = require('../src/services/time');
const { resolveCorrectionTimes } = require('../src/services/corrections');
const { correctedRecordFlags } = require('../src/services/attendance');
const { rangeSummary } = require('../src/services/hours');

const SCHEDULE = {
  effective_from: '2026-01-01', effective_to: null,
  mon: true, tue: true, wed: true, thu: true, fri: true, sat: false, sun: false,
  shift_start: '08:00:00', shift_end: '17:00:00',
};
const MON = '2026-10-19';

test('correction times: a time not asked about stays as in the original record', () => {
  const original = { time_in: at(MON, '08:05'), time_out: null };
  const { timeIn, timeOut } = resolveCorrectionTimes({ workDate: MON, requestedOut: '17:00', original });
  assert.deepStrictEqual(timeIn, at(MON, '08:05'));
  assert.deepStrictEqual(timeOut, at(MON, '17:00'));
});

test('correction times: a time-out earlier than the time-in is the next day (night shift)', () => {
  const original = { time_in: at(MON, '22:00'), time_out: null };
  const { timeOut } = resolveCorrectionTimes({ workDate: MON, requestedOut: '06:00', original });
  assert.deepStrictEqual(timeOut, at('2026-10-20', '06:00'));
});

test('a corrected record is labelled against the schedule (informational)', () => {
  const flags = (inTime, outTime, isHoliday = false) =>
    correctedRecordFlags({ timeIn: at(MON, inTime), timeOut: at(MON, outTime), workDate: MON, schedule: SCHEDULE, isHoliday });
  assert.deepStrictEqual(flags('08:00', '17:00'), []);
  assert.deepStrictEqual(flags('08:30', '16:00'), ['late', 'undertime']);
  assert.deepStrictEqual(flags('08:00', '17:00', true), ['unscheduled']);
});

test('report summary for a date range (Mon Oct 19 - Sun Oct 25)', () => {
  const rec = (work_date, status, from, to, flags = []) =>
    ({ work_date, status, flags, time_in: at(work_date, from), time_out: to ? at(work_date, to) : null });
  const records = [
    rec('2026-10-19', 'approved', '08:00', '17:00'), // 8 h
    rec('2026-10-20', 'approved', '08:37', '17:00', ['late']), // 7 h 23 m
    rec('2026-10-21', 'superseded', '08:00', null), // original, replaced by the correction below
    rec('2026-10-21', 'approved', '08:00', '17:00'), // 8 h
    // Thu Oct 22: nothing at all
    rec('2026-10-23', 'pending', '08:00', '17:00', ['outside_geofence']),
    rec('2026-10-24', 'approved', '08:00', '12:00', ['unscheduled']), // Saturday, approved after review: 4 h
  ];
  const args = { records, schedules: [SCHEDULE], from: '2026-10-19', to: '2026-10-25', today: '2026-10-27' };

  const summary = rangeSummary({ ...args, holidays: [] });
  assert.strictEqual(summary.approved_hours, 27.38); // (480 + 443 + 480 + 240) / 60
  assert.strictEqual(summary.pending_review_hours, 8);
  assert.strictEqual(summary.days_present, 4);
  assert.strictEqual(summary.late_days, 1);
  assert.deepStrictEqual(summary.absent_dates, ['2026-10-22']);

  // If Thursday was a holiday, it isn't an absence.
  assert.strictEqual(rangeSummary({ ...args, holidays: ['2026-10-22'] }).absent_days, 0);
  // Today isn't over yet, so it is never counted as absent.
  assert.deepStrictEqual(
    rangeSummary({ ...args, from: '2026-10-26', to: '2026-10-27', holidays: [] }).absent_dates,
    ['2026-10-26'],
  );
});
