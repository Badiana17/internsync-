// Push notifications. The Expo Push Service is replaced by a fake that
// records the messages, so tests never send real notifications.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert');
const { hasDatabase, setupTestDatabase } = require('./helpers/testdb');
const { manilaDateTime: at, manilaDate, addDays } = require('../src/services/time');
const { dueReminders, reminderMessage } = require('../src/services/reminders');
const { punchAlert, notTimedInAlert } = require('../src/services/coordinatorAlerts');

// ---------- Reminder rules (no database) ----------

const DAY_SHIFT = {
  effective_from: '2026-01-01', effective_to: null,
  mon: true, tue: true, wed: true, thu: true, fri: true, sat: false, sun: false,
  shift_start: '08:00:00', shift_end: '17:00:00',
};
const NIGHT_SHIFT = { ...DAY_SHIFT, shift_start: '22:00:00', shift_end: '06:00:00' };
const MON = '2026-10-26';
const TUE = '2026-10-27';

function due(date, time, { schedule = DAY_SHIFT, records = [], holidays = [] } = {}) {
  return dueReminders({
    now: at(date, time),
    students: [{ id: 1, schedules: [schedule] }],
    holidays: new Set(holidays),
    records,
  }).map((r) => `${r.kind} ${r.workDate}`);
}
const openRecord = (work_date) => ({ student_id: 1, work_date, time_out: null, status: 'approved' });

test('time-in reminder: 15 minutes after the shift starts, only if not timed in', () => {
  assert.deepStrictEqual(due(MON, '08:14'), []);
  assert.deepStrictEqual(due(MON, '08:15'), [`time_in_reminder ${MON}`]);
  assert.deepStrictEqual(due(MON, '08:15', { records: [openRecord(MON)] }), []); // already timed in
  assert.deepStrictEqual(due(MON, '08:15', { holidays: [MON] }), []); // holiday
  assert.deepStrictEqual(due('2026-10-31', '08:15'), []); // Saturday: not a workday
  assert.deepStrictEqual(due(MON, '17:30'), []); // shift is over: too late to remind
});

test('time-out reminder: at the end of the shift, only if still timed in', () => {
  assert.deepStrictEqual(due(MON, '16:59', { records: [openRecord(MON)] }), []);
  assert.deepStrictEqual(due(MON, '17:00', { records: [openRecord(MON)] }), [`time_out_reminder ${MON}`]);
  assert.deepStrictEqual(due(MON, '18:59', { records: [openRecord(MON)] }), [`time_out_reminder ${MON}`]);
  assert.deepStrictEqual(due(MON, '19:00', { records: [openRecord(MON)] }), []); // will be marked incomplete instead
  assert.deepStrictEqual(due(MON, '17:30', { records: [{ ...openRecord(MON), time_out: 'x' }] }), []); // timed out
});

test('night shift: the time-out reminder comes the next morning', () => {
  assert.deepStrictEqual(due(MON, '22:15', { schedule: NIGHT_SHIFT }), [`time_in_reminder ${MON}`]);
  assert.deepStrictEqual(due(TUE, '06:00', { schedule: NIGHT_SHIFT, records: [openRecord(MON)] }), [`time_out_reminder ${MON}`]);
});

test('reminder texts show Philippine shift times', () => {
  assert.match(reminderMessage({ kind: 'time_in_reminder', schedule: DAY_SHIFT }).body, /8:00 AM/);
  assert.match(reminderMessage({ kind: 'time_out_reminder', schedule: DAY_SHIFT }).body, /5:00 PM/);
});

test('coordinator alerts: late, needs review, or nothing worth a notification', () => {
  const punch = { studentId: 7, studentName: 'Juan', action: 'in', time: at(MON, '08:37'), schedule: DAY_SHIFT };

  const late = punchAlert({ ...punch, flags: ['late'], status: 'approved' });
  assert.strictEqual(late.title, 'Juan timed in late');
  assert.strictEqual(late.body, '8:37 AM (shift 8:00 AM)');
  assert.strictEqual(late.data.url, '/coordinator/students/7');

  const flagged = punchAlert({ ...punch, flags: ['late', 'outside_geofence'], status: 'pending', distanceM: 667 });
  assert.strictEqual(flagged.title, 'Juan timed in late and outside the company area');
  assert.match(flagged.body, /667 m from the company · Please review it in Approvals\./);
  assert.strictEqual(flagged.data.url, '/coordinator/approvals');

  assert.strictEqual(punchAlert({ ...punch, flags: [], status: 'approved' }), null); // on time, at the company
  assert.strictEqual(punchAlert({ ...punch, action: 'out', flags: ['undertime'], status: 'approved' }), null);

  assert.strictEqual(notTimedInAlert([]), null);
  assert.strictEqual(notTimedInAlert([{ name: 'Juan', shiftStart: '08:00:00' }]).title, "Juan hasn't timed in yet");
  const many = notTimedInAlert([{ name: 'Juan', shiftStart: '08:00:00' }, { name: 'Ana', shiftStart: '09:00:00' }]);
  assert.strictEqual(many.title, "2 students haven't timed in yet");
  assert.match(many.body, /Juan \(shift 8:00 AM\), Ana \(shift 9:00 AM\)/);
});

// ---------- API (temporary schema on Neon) ----------

if (!hasDatabase) {
  test('notification API tests', { skip: 'DATABASE_URL_UNPOOLED is not set in backend/.env' }, () => {});
  return;
}

let t;
let sentMessages = [];
let coordinator;
let student;
const as = (user) => (method, path, body) => t.request(method, path, { token: t.tokenFor(user), body });
const tokenOf = (name) => `ExponentPushToken[${name}]`;
const messagesTo = (name) => sentMessages.filter((m) => m.to === tokenOf(name));

before(async () => {
  t = await setupTestDatabase();
  // Fake Expo: accept every message, except tokens containing "dead".
  require('../src/services/push').setPushTransport(async (batch) => {
    sentMessages.push(...batch);
    return batch.map((m) => (m.to.includes('dead')
      ? { status: 'error', message: 'not registered', details: { error: 'DeviceNotRegistered' } }
      : { status: 'ok', id: 'ticket' }));
  });

  coordinator = await t.createUser({ username: 'push.coord', role: 'coordinator' });
  student = await t.createUser({ username: 'push.student' });
  const { rows: [company] } = await t.db.query(
    "INSERT INTO companies (name, latitude, longitude) VALUES ('Push Co', 10.33, 123.9) RETURNING id",
  );
  await t.db.query('UPDATE student_profiles SET company_id = $2, coordinator_id = $3 WHERE user_id = $1', [
    student.id, company.id, coordinator.id,
  ]);
  // Every day, all day: a time-in reminder is due at any time after 00:15.
  await t.db.query(
    `INSERT INTO schedules (student_id, mon, tue, wed, thu, fri, sat, sun, shift_start, shift_end, effective_from, created_by)
     VALUES ($1, true, true, true, true, true, true, true, '00:00', '23:59', '2026-01-01', $2)`,
    [student.id, coordinator.id],
  );
  await as(student)('POST', '/push-tokens', { token: tokenOf('student') });
  await as(coordinator)('POST', '/push-tokens', { token: tokenOf('coord') });
});
after(async () => {
  await t?.teardown();
});
beforeEach(() => {
  sentMessages = [];
});

test('the app registers its push token; one phone = one user', async () => {
  assert.strictEqual((await as(student)('POST', '/push-tokens', { token: 'not-a-token' })).status, 400);

  // Someone else logs in on the same phone: the token moves to them.
  const other = await t.createUser({ username: 'push.other' });
  await as(other)('POST', '/push-tokens', { token: tokenOf('shared') });
  await as(student)('POST', '/push-tokens', { token: tokenOf('shared') });
  const { rows } = await t.db.query('SELECT user_id FROM push_tokens WHERE token = $1', [tokenOf('shared')]);
  assert.deepStrictEqual(rows, [{ user_id: student.id }]);
  await as(student)('DELETE', '/push-tokens', { token: tokenOf('shared') });

  const res = await as(student)('POST', '/push-tokens/test');
  assert.strictEqual(res.body.sent, 1);
  assert.strictEqual(messagesTo('student')[0].title, 'InternSync test notification');
});

test('correction filed -> coordinator; approved / rejected -> student', async () => {
  const day = addDays(manilaDate(), -3);
  const insert = async () => (await t.db.query(
    `INSERT INTO attendance_records (student_id, work_date, time_in, status)
     VALUES ($1, $2, $3, 'incomplete') RETURNING id`,
    [student.id, day, at(day, '08:00')],
  )).rows[0].id;

  const first = await as(student)('POST', '/me/corrections', {
    attendance_record_id: await insert(), requested_time_out: '17:00', reason: 'Forgot to time out.',
  });
  assert.match(messagesTo('coord')[0].body, /push\.student asked to correct/);

  await as(coordinator)('POST', `/review/corrections/${first.body.correction.id}/approve`, { note: 'OK po' });
  const approved = messagesTo('student').at(-1);
  assert.strictEqual(approved.title, 'Correction approved ✅');
  assert.match(approved.body, /Note: OK po/);
  assert.strictEqual(approved.data.url, '/student/requests');

  const second = await as(student)('POST', '/me/corrections', {
    attendance_record_id: await insert(), requested_time_out: '17:00', reason: 'Forgot again.',
  });
  await as(coordinator)('POST', `/review/corrections/${second.body.correction.id}/reject`, { note: 'No proof' });
  assert.strictEqual(messagesTo('student').at(-1).title, 'Correction rejected');
});

test('the inbox is private, persists without a push token, and supports read state', async () => {
  const recipient = await t.createUser({ username: 'inbox.student' });
  const response = await as(recipient)('POST', '/push-tokens/test');
  assert.equal(response.body.sent, 0);
  const inbox = await as(recipient)('GET', '/mobile-account/notifications');
  assert.equal(inbox.body.notifications.length, 1);
  const [item] = inbox.body.notifications;
  assert.equal(item.read_at, null);
  const path = `/mobile-account/notifications/${item.id}/read`;
  assert.equal((await as(coordinator)('PUT', path)).status, 404);
  const read = await as(recipient)('PUT', path);
  assert.ok(read.body.read_at);
  assert.equal((await as(recipient)('PUT', path)).body.read_at, read.body.read_at);
});

test('profile photo validates the image, normalizes it, and stays private', async () => {
  const sharp = require('sharp');
  const path = '/mobile-account/profile-photo';
  assert.equal((await as(student)('PUT', path, { photo: 'YWJj' })).status, 400);
  const photo = (await sharp({ create: { width: 260, height: 120, channels: 3, background: '#2457c5' } }).jpeg().toBuffer()).toString('base64');
  const saved = await as(student)('PUT', path, { photo });
  assert.equal(saved.status, 200);
  const { width, height } = await sharp(Buffer.from(saved.body.photo, 'base64')).metadata();
  assert.equal(width, 192);
  assert.equal(height, 192);
  assert.equal((await as(student)('GET', path)).body.photo, saved.body.photo);
  assert.equal((await as(coordinator)('GET', path)).body.photo, null);
  assert.equal((await as(student)('DELETE', path)).body.photo, null);
  assert.equal((await as(student)('GET', path)).body.photo, null);
});

test('schedule changed -> student', async () => {
  const res = await as(coordinator)('POST', `/students/${student.id}/schedules`, {
    days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'], shift_start: '00:00', shift_end: '23:59',
    effective_from: addDays(manilaDate(), 30),
  });
  assert.strictEqual(res.status, 201);
  const [message] = messagesTo('student');
  assert.strictEqual(message.title, 'Your OJT schedule changed');
  assert.match(message.body, /12:00 AM – 11:59 PM/);
});

test('reminder job: sends the time-in reminder once, even though the cron runs every 15 minutes', async () => {
  const run = () => fetch(`${t.baseUrl}/jobs/send-reminders`, {
    method: 'POST', headers: { 'x-job-secret': process.env.JOB_SECRET },
  }).then((r) => r.json());

  assert.strictEqual((await fetch(`${t.baseUrl}/jobs/send-reminders`, { method: 'POST' })).status, 401);

  const first = await run();
  assert.ok(first.sent.time_in_reminder >= 1);
  assert.match(messagesTo('student')[0].title, /time in/);
  // The coordinator hears about it too, in one message.
  assert.strictEqual(messagesTo('coord').length, 1);
  assert.strictEqual(messagesTo('coord')[0].title, "push.student hasn't timed in yet");

  sentMessages = [];
  const second = await run();
  assert.ok(second.already_sent >= 1);
  assert.strictEqual(messagesTo('student').length, 0); // not sent twice
  assert.strictEqual(messagesTo('coord').length, 0);
});

test('a late, outside-the-area time-in alerts the coordinator; My students shows today\'s status', async () => {
  // Every-day 00:00-23:59 shift, so any time-in after 00:15 is late. ~667 m from Push Co.
  const res = await as(student)('POST', '/attendance/time-in', { latitude: 10.336, longitude: 123.9 });
  assert.strictEqual(res.status, 201);
  const [alert] = messagesTo('coord');
  assert.match(alert.title, /^push\.student timed in late and outside the company area$/);
  assert.match(alert.body, /shift 12:00 AM.*m from the company · Please review it in Approvals\./);
  assert.strictEqual(alert.data.url, '/coordinator/approvals');

  const { body } = await as(coordinator)('GET', '/students');
  const today = body.students.find((s) => s.id === student.id).today;
  assert.strictEqual(today.status, 'timed_in');
  assert.strictEqual(today.arrived_late, true);
  assert.strictEqual(today.shift_start, '00:00');

  // Timing out at the company adds nothing new: no second alert.
  sentMessages = [];
  await as(student)('POST', '/attendance/time-out', { latitude: 10.33, longitude: 123.9 });
  assert.strictEqual(messagesTo('coord').length, 0);
  assert.strictEqual((await as(coordinator)('GET', '/students')).body.students.find((s) => s.id === student.id).today.status, 'done');
});

test('missing time-out job asks the student to file a correction', async () => {
  const day = addDays(manilaDate(), -5);
  await t.db.query(
    "INSERT INTO attendance_records (student_id, work_date, time_in, status) VALUES ($1, $2, $3, 'approved')",
    [student.id, day, at(day, '08:00')],
  );
  await fetch(`${t.baseUrl}/jobs/close-open-attendance`, { method: 'POST', headers: { 'x-job-secret': process.env.JOB_SECRET } });
  const [message] = messagesTo('student');
  assert.strictEqual(message.title, 'You forgot to time out');
  assert.strictEqual(message.data.url, '/student/history');
});

test('uninstalled apps are removed; logout stops notifications', async () => {
  await as(student)('POST', '/push-tokens', { token: tokenOf('dead-phone') });
  await as(student)('POST', '/push-tokens/test');
  const { rows: left } = await t.db.query('SELECT token FROM push_tokens WHERE user_id = $1 ORDER BY token', [student.id]);
  assert.deepStrictEqual(left.map((r) => r.token), [tokenOf('student')]); // dead token removed

  await as(student)('POST', '/auth/logout');
  const { rows } = await t.db.query('SELECT count(*)::int AS n FROM push_tokens WHERE user_id = $1', [student.id]);
  assert.strictEqual(rows[0].n, 0);
});
