// Unit tests: Asia/Manila "today", Haversine distance, geofence flags.
const test = require('node:test');
const assert = require('node:assert');
const { manilaDate, dayKey, manilaDateTime: at } = require('../src/services/time');
const { distanceMeters } = require('../src/services/geo');
const { evaluateTimeIn, evaluateTimeOut } = require('../src/services/attendance');

const COMPANY = { latitude: 10.3304, longitude: 123.9057, geofence_radius_m: 150 };
const SCHEDULE = {
  effective_from: '2026-01-01', effective_to: null,
  mon: true, tue: true, wed: true, thu: true, fri: true, sat: false, sun: false,
  shift_start: '08:00:00', shift_end: '17:00:00',
};
const MON = '2026-10-26';
const timeInAt = (location) =>
  evaluateTimeIn({ timeIn: at(MON, '08:00'), workDate: MON, schedule: SCHEDULE, isHoliday: false, location, company: COMPANY });

test('"today" is the Asia/Manila date, not the UTC date, around midnight', () => {
  // 23:59:59 in Manila (15:59:59 UTC): still Monday Oct 26
  assert.strictEqual(manilaDate(new Date('2026-10-26T15:59:59Z')), '2026-10-26');
  // 00:00 in Manila is already Tuesday, while UTC is still Monday 16:00
  assert.strictEqual(manilaDate(new Date('2026-10-26T16:00:00Z')), '2026-10-27');
  assert.strictEqual(dayKey(manilaDate(new Date('2026-10-26T16:30:00Z'))), 'tue');
  // New Year in Manila happens 8 hours before UTC
  assert.strictEqual(manilaDate(new Date('2026-12-31T16:30:00Z')), '2027-01-01');
});

test('Haversine distance', () => {
  assert.strictEqual(distanceMeters(10.3304, 123.9057, 10.3304, 123.9057), 0);
  const d = distanceMeters(10.3304, 123.9057, 10.3364, 123.9057); // 0.006° north
  assert.ok(d > 660 && d < 675, `expected ~667 m, got ${d}`);
});

test('outside the geofence: allowed but flagged, pending review', () => {
  const result = timeInAt({ latitude: 10.3364, longitude: 123.9057 }); // ~667 m away, radius 150 m
  assert.deepStrictEqual(result.flags, ['outside_geofence']);
  assert.strictEqual(result.status, 'pending');
  assert.ok(result.distance_m > 660 && result.distance_m < 675);
});

test('inside the radius is approved; no GPS is flagged no_location', () => {
  const inside = timeInAt({ latitude: 10.3313, longitude: 123.9057 }); // ~100 m away
  assert.deepStrictEqual(inside.flags, []);
  assert.strictEqual(inside.status, 'approved');

  const noGps = timeInAt(null);
  assert.deepStrictEqual(noGps.flags, ['no_location']);
  assert.strictEqual(noGps.status, 'pending');
});

test('time-out outside the geofence turns an approved record into pending', () => {
  const out = evaluateTimeOut({
    record: { work_date: MON, time_in: at(MON, '08:00'), flags: [], status: 'approved' },
    timeOut: at(MON, '17:00'), schedule: SCHEDULE, location: { latitude: 10.3364, longitude: 123.9057 }, company: COMPANY,
  });
  assert.deepStrictEqual(out.flags, ['outside_geofence']);
  assert.strictEqual(out.status, 'pending');
  assert.strictEqual(out.rendered_minutes, 480);
});
