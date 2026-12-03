// API tests for schedules, time-in/out, holidays, progress and the end-of-day
// job. They run against a temporary schema on Neon (see helpers/testdb.js).
// Time-in uses the REAL server clock, so test schedules cover the whole day.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const sharp = require('sharp');
const { hasDatabase, setupTestDatabase } = require('./helpers/testdb');
const { manilaDate, addDays, manilaDateTime } = require('../src/services/time');

if (!hasDatabase) {
  test('attendance tests', { skip: 'DATABASE_URL_UNPOOLED is not set in backend/.env' }, () => {});
  return;
}

const AT_COMPANY = { latitude: 10.3304, longitude: 123.9057 };
const FAR_AWAY = { latitude: 10.3364, longitude: 123.9057 }; // ~667 m north

let t;
let admin;
let coordinator;
let otherCoordinator;
let companyId;
const as = (user) => (method, path, body) => t.request(method, path, { token: t.tokenFor(user), body });

before(async () => {
  t = await setupTestDatabase();
  admin = await t.createUser({ username: 'att.admin', role: 'admin' });
  coordinator = await t.createUser({ username: 'att.coord', role: 'coordinator' });
  otherCoordinator = await t.createUser({ username: 'other.coord', role: 'coordinator' });
  const { rows: [company] } = await t.db.query(
    `INSERT INTO companies (name, latitude, longitude, geofence_radius_m)
     VALUES ('Test Co', $1, $2, 150) RETURNING id`,
    [AT_COMPANY.latitude, AT_COMPANY.longitude],
  );
  companyId = company.id;
});
after(async () => {
  await t?.teardown();
});

// A student assigned to `coordinator` and the test company. By default they
// get an every-day 00:00-23:59 schedule, so any time-in today is "scheduled".
async function makeStudent(username, { schedule = true, company = true } = {}) {
  const student = await t.createUser({ username });
  await t.db.query('UPDATE student_profiles SET company_id = $2, coordinator_id = $3 WHERE user_id = $1', [
    student.id, company ? companyId : null, coordinator.id,
  ]);
  if (schedule) {
    await t.db.query(
      `INSERT INTO schedules (student_id, mon, tue, wed, thu, fri, sat, sun, shift_start, shift_end, effective_from, created_by)
       VALUES ($1, true, true, true, true, true, true, true, '00:00', '23:59', '2026-01-01', $2)`,
      [student.id, coordinator.id],
    );
  }
  return student;
}

async function auditCount(action, userId) {
  const { rows: [{ n }] } = await t.db.query(
    'SELECT count(*)::int AS n FROM audit_logs WHERE action = $1 AND user_id IS NOT DISTINCT FROM $2',
    [action, userId],
  );
  return n;
}

test('coordinator creates schedules; a change adds a new version and keeps the old one', async () => {
  const student = await makeStudent('sched.student', { schedule: false });
  const coord = as(coordinator);
  const path = `/students/${student.id}/schedules`;
  const today = manilaDate();
  const tomorrow = addDays(today, 1);

  // First schedule may start in the past (OJT already began).
  const first = await coord('POST', path, {
    days: ['mon', 'tue', 'wed', 'thu', 'fri'], shift_start: '08:00', shift_end: '17:00', effective_from: '2026-01-05',
  });
  assert.strictEqual(first.status, 201);
  assert.deepStrictEqual(first.body.schedule.days, ['mon', 'tue', 'wed', 'thu', 'fri']);

  const change = { days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'], shift_start: '08:00', shift_end: '12:00' };
  // A change can't rewrite the past...
  assert.strictEqual((await coord('POST', path, { ...change, effective_from: addDays(today, -1) })).status, 400);
  // ...but can start tomorrow.
  const second = await coord('POST', path, { ...change, effective_from: tomorrow });
  assert.strictEqual(second.status, 201);
  // Only one change per start date.
  assert.strictEqual((await coord('POST', path, { ...change, effective_from: tomorrow })).status, 400);
  // Invalid input
  assert.strictEqual((await coord('POST', path, { ...change, shift_start: '25:00', effective_from: addDays(today, 5) })).status, 400);
  assert.strictEqual((await coord('POST', path, { ...change, days: [], effective_from: addDays(today, 5) })).status, 400);

  // The old version still exists and now ends today.
  const list = await coord('GET', path);
  assert.strictEqual(list.body.schedules.length, 2);
  const old = list.body.schedules.find((s) => s.id === first.body.schedule.id);
  assert.strictEqual(old.effective_to, today);
  assert.strictEqual(list.body.current_schedule_id, first.body.schedule.id);
  assert.strictEqual(await auditCount('schedule_changed', coordinator.id), 1);

  // The student sees today's schedule and the upcoming one.
  const mine = await as(student)('GET', '/me/schedule');
  assert.strictEqual(mine.body.current.id, first.body.schedule.id);
  assert.strictEqual(mine.body.upcoming[0].id, second.body.schedule.id);

  // Access control
  const other = await as(otherCoordinator)('GET', path);
  assert.strictEqual(other.status, 403);
  assert.strictEqual(other.body.code, 'NOT_ASSIGNED');
  assert.strictEqual((await as(otherCoordinator)('POST', path, { ...change, effective_from: addDays(today, 9) })).status, 403);
  assert.strictEqual((await as(student)('POST', path, { ...change, effective_from: addDays(today, 9) })).status, 403);
  assert.strictEqual((await as(admin)('GET', path)).status, 200); // admins can view
  assert.strictEqual((await as(admin)('POST', path, { ...change, effective_from: addDays(today, 9) })).status, 403); // ...not edit
});

let worker;

test('time-in uses SERVER time; the phone cannot send its own time', async () => {
  worker = await makeStudent('worker');
  const api = as(worker);

  const withTime = await api('POST', '/attendance/time-in', { ...AT_COMPANY, time_in: '2026-01-01T00:00:00Z' });
  assert.strictEqual(withTime.status, 400);

  const before = Date.now();
  const res = await api('POST', '/attendance/time-in', AT_COMPANY);
  assert.strictEqual(res.status, 201);
  assert.strictEqual(res.body.record.status, 'approved');
  assert.strictEqual(res.body.record.work_date, manilaDate());
  // Stamped with the server's clock (allowing a little clock difference with Neon).
  const stamped = new Date(res.body.record.time_in).getTime();
  assert.ok(Math.abs(stamped - before) < 2 * 60_000, 'time_in should be "now"');
  assert.strictEqual(await auditCount('time_in', worker.id), 1);
});

test('double time-in is blocked', async () => {
  const second = await as(worker)('POST', '/attendance/time-in', AT_COMPANY);
  assert.strictEqual(second.status, 409);
  assert.strictEqual(second.body.code, 'ALREADY_TIMED_IN');

  const { rows: [{ n }] } = await t.db.query(
    'SELECT count(*)::int AS n FROM attendance_records WHERE student_id = $1 AND time_out IS NULL',
    [worker.id],
  );
  assert.strictEqual(n, 1);
});

test('time-out without time-in is blocked; time-out closes the open record', async () => {
  const idle = await makeStudent('never.timed.in');
  const res = await as(idle)('POST', '/attendance/time-out', AT_COMPANY);
  assert.strictEqual(res.status, 409);
  assert.strictEqual(res.body.code, 'NOT_TIMED_IN');

  const out = await as(worker)('POST', '/attendance/time-out', AT_COMPANY);
  assert.strictEqual(out.status, 200);
  assert.ok(out.body.record.time_out);
  assert.strictEqual(typeof out.body.record.rendered_minutes, 'number');

  // Timing out again: there is no open record any more.
  assert.strictEqual((await as(worker)('POST', '/attendance/time-out', AT_COMPANY)).status, 409);
  const secondTimeIn = await as(worker)('POST', '/attendance/time-in', AT_COMPANY);
  assert.strictEqual(secondTimeIn.status, 409);
  assert.strictEqual(secondTimeIn.body.code, 'ALREADY_TIMED_IN_TODAY');
});

test('time-in proof photo is stored and shown to the assigned coordinator', async () => {
  const student = await makeStudent('photo.proof');
  const photo = (await sharp({ create: { width: 16, height: 16, channels: 3, background: '#2457C5' } }).jpeg().toBuffer()).toString('base64');
  const punch = await as(student)('POST', '/attendance/time-in', { ...FAR_AWAY, proof_photo: photo });
  assert.strictEqual(punch.status, 201);
  const flagged = await as(coordinator)('GET', '/review/flagged');
  assert.strictEqual(flagged.status, 200);
  const record = flagged.body.records.find((r) => r.id === punch.body.record.id);
  assert.strictEqual(typeof record.time_in_proof_photo, 'string');
});

test('outside the geofence: record is kept but flagged pending and not counted', async () => {
  const far = await makeStudent('far.away');
  const res = await as(far)('POST', '/attendance/time-in', FAR_AWAY);
  assert.strictEqual(res.status, 201);
  assert.strictEqual(res.body.record.status, 'pending');
  assert.ok(res.body.record.flags.includes('outside_geofence'));
  assert.ok(res.body.distance_m > 600);
  assert.match(res.body.message, /coordinator must review/);
  assert.strictEqual(await auditCount('attendance_flagged', far.id), 1);

  const out = await as(far)('POST', '/attendance/time-out', AT_COMPANY);
  assert.strictEqual(out.body.record.status, 'pending'); // stays pending until reviewed

  const progress = await as(far)('GET', '/me/progress');
  assert.strictEqual(progress.body.progress.rendered_hours, 0);

  // No GPS at all is flagged too.
  const noGps = await makeStudent('no.gps');
  const blind = await as(noGps)('POST', '/attendance/time-in', {});
  assert.strictEqual(blind.body.record.status, 'pending');
  assert.deepStrictEqual(blind.body.record.flags.filter((f) => f !== 'late'), ['no_location']);
});

test('a student without a company cannot time in yet', async () => {
  const s = await makeStudent('no.company', { company: false });
  const res = await as(s)('POST', '/attendance/time-in', AT_COMPANY);
  assert.strictEqual(res.status, 409);
  assert.strictEqual(res.body.code, 'NO_COMPANY');
});

test('progress counts only approved records, with the 8-hour daily cap', async () => {
  const s = await makeStudent('progress.student'); // required 486 hours
  const day = (offset) => addDays(manilaDate(), offset);
  const insert = (date, status, minutes) =>
    t.db.query(
      `INSERT INTO attendance_records (student_id, work_date, time_in, time_out, status, rendered_minutes)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [s.id, date, manilaDateTime(date, '08:00'), manilaDateTime(date, '17:00'), status, minutes],
    );
  await insert(day(-3), 'approved', 300);
  await t.db.query( // a second session the same day (different times)
    `INSERT INTO attendance_records (student_id, work_date, time_in, time_out, status, rendered_minutes)
     VALUES ($1, $2, $3, $4, 'approved', 300)`,
    [s.id, day(-3), manilaDateTime(day(-3), '18:00'), manilaDateTime(day(-3), '23:00')],
  );
  await insert(day(-2), 'approved', 480);
  await insert(day(-1), 'pending', 480);

  const { body: { progress } } = await as(s)('GET', '/me/progress');
  assert.strictEqual(progress.rendered_hours, 16); // 8 (capped) + 8
  assert.strictEqual(progress.pending_review_hours, 8);
  assert.strictEqual(progress.remaining_hours, 470);
  assert.strictEqual(progress.progress_percent, 3.29);
  assert.match(progress.projected_completion_date, /^\d{4}-\d{2}-\d{2}$/);

  // The coordinator sees the same numbers; other coordinators can't.
  const coordView = await as(coordinator)('GET', `/students/${s.id}/progress`);
  assert.deepStrictEqual(coordView.body.progress, progress);
  assert.strictEqual((await as(otherCoordinator)('GET', `/students/${s.id}/progress`)).status, 403);
  assert.strictEqual((await as(otherCoordinator)('GET', `/students/${s.id}/attendance`)).status, 403);

  // GET /students only lists your own students.
  assert.ok((await as(coordinator)('GET', '/students')).body.students.some((x) => x.id === s.id));
  assert.strictEqual((await as(otherCoordinator)('GET', '/students')).body.students.length, 0);
});

test('the Today screen gets the company area; the calendar shows one status per day', async () => {
  const s = await makeStudent('calendar.student'); // scheduled every day
  const api = as(s);
  const today = manilaDate();

  const { body } = await api('GET', '/me/today');
  assert.deepStrictEqual(body.company, { name: 'Test Co', ...AT_COMPANY, radius_m: 150 });

  // Yesterday approved, the day before pending, nothing 3 days ago (absent).
  const insert = (date, status) =>
    t.db.query(
      `INSERT INTO attendance_records (student_id, work_date, time_in, time_out, status, rendered_minutes)
       VALUES ($1, $2, $3, $4, $5, 480)`,
      [s.id, date, manilaDateTime(date, '08:00'), manilaDateTime(date, '17:00'), status],
    );
  await insert(addDays(today, -1), 'approved');
  await insert(addDays(today, -2), 'pending');

  const statusOn = async (date) => {
    const res = await api('GET', `/me/calendar?month=${date.slice(0, 7)}`);
    assert.strictEqual(res.status, 200);
    return res.body.days.find((d) => d.date === date).status;
  };
  assert.strictEqual(await statusOn(today), 'today');
  assert.strictEqual(await statusOn(addDays(today, -1)), 'approved');
  assert.strictEqual(await statusOn(addDays(today, -2)), 'pending');
  assert.strictEqual(await statusOn(addDays(today, -3)), 'absent');

  // Default month = this month, every day of it.
  const thisMonth = await api('GET', '/me/calendar');
  assert.strictEqual(thisMonth.body.month, today.slice(0, 7));
  assert.strictEqual(thisMonth.body.days[0].date, `${today.slice(0, 7)}-01`);
  assert.strictEqual((await api('GET', '/me/calendar?month=2026-13')).status, 400);
  assert.strictEqual((await as(coordinator)('GET', '/me/calendar')).status, 403);
});

test('admin manages holidays; time-in is blocked on a holiday', async () => {
  const today = manilaDate();
  const created = await as(admin)('POST', '/admin/holidays', { date: today, name: 'Test Holiday' });
  assert.strictEqual(created.status, 201);
  assert.strictEqual((await as(admin)('POST', '/admin/holidays', { date: today, name: 'Again' })).status, 409);
  assert.strictEqual((await as(admin)('POST', '/admin/holidays', { date: '2026-02-30', name: 'Bad date' })).status, 400);

  const s = await makeStudent('holiday.worker');
  assert.strictEqual((await as(s)('POST', '/admin/holidays', { date: '2026-12-01', name: 'Nope' })).status, 403);
  const list = await as(s)('GET', `/holidays?year=${today.slice(0, 4)}`);
  assert.ok(list.body.holidays.some((h) => h.date === today));

  const res = await as(s)('POST', '/attendance/time-in', AT_COMPANY);
  assert.strictEqual(res.status, 409);
  assert.strictEqual(res.body.code, 'NO_SCHEDULE_TODAY');

  const id = created.body.holiday.id;
  assert.strictEqual((await as(admin)('PATCH', `/admin/holidays/${id}`, { name: 'Renamed Holiday' })).status, 200);
  assert.strictEqual((await as(admin)('DELETE', `/admin/holidays/${id}`)).status, 200);
  assert.strictEqual(await auditCount('holiday_created', admin.id), 1);
  assert.strictEqual(await auditCount('holiday_updated', admin.id), 1);
  assert.strictEqual(await auditCount('holiday_deleted', admin.id), 1);
});

test('student profile shows OJT details, company and coordinator', async () => {
  const s = await makeStudent('profile.student');
  const res = await as(s)('GET', '/me/profile');
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.body.profile.company_name, 'Test Co');
  assert.strictEqual(res.body.profile.coordinator_name, 'att.coord');
  assert.strictEqual(res.body.profile.required_hours, 486);
  assert.strictEqual((await as(coordinator)('GET', '/me/profile')).status, 403); // students only
});

test('end-of-day job marks forgotten time-outs as incomplete (and only those)', async () => {
  const forgetful = await makeStudent('forgetful.student');
  const oldDate = addDays(manilaDate(), -3);
  const { rows: [stale] } = await t.db.query(
    `INSERT INTO attendance_records (student_id, work_date, time_in, status)
     VALUES ($1, $2, $3, 'approved') RETURNING id`,
    [forgetful.id, oldDate, manilaDateTime(oldDate, '08:00')],
  );
  const busy = await makeStudent('still.working');
  await as(busy)('POST', '/attendance/time-in', AT_COMPANY); // open today: must stay open

  const run = (secret) =>
    fetch(`${t.baseUrl}/jobs/close-open-attendance`, {
      method: 'POST',
      headers: secret ? { 'x-job-secret': secret } : {},
    }).then(async (r) => ({ status: r.status, body: await r.json() }));

  assert.strictEqual((await run(null)).status, 401);
  assert.strictEqual((await run('wrong-secret')).status, 401);

  const res = await run(process.env.JOB_SECRET);
  assert.strictEqual(res.status, 200);
  assert.deepStrictEqual(res.body.record_ids, [stale.id]);

  const { rows: [row] } = await t.db.query('SELECT status, time_out FROM attendance_records WHERE id = $1', [stale.id]);
  assert.strictEqual(row.status, 'incomplete');
  assert.strictEqual(row.time_out, null); // never guessed
  assert.strictEqual(await auditCount('attendance_marked_incomplete', null), 1);

  const today = await as(busy)('GET', '/me/today');
  assert.ok(today.body.open_record, "today's open record is untouched");

  // The incomplete record doesn't block a new time-in, and the job is safe to re-run.
  assert.strictEqual((await as(forgetful)('POST', '/attendance/time-in', AT_COMPANY)).status, 201);
  assert.strictEqual((await run(process.env.JOB_SECRET)).body.marked_incomplete, 0);
});
