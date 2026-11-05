// API tests for corrections, coordinator review and the attendance report.
// They run against a temporary schema on Neon (see helpers/testdb.js).
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { hasDatabase, setupTestDatabase } = require('./helpers/testdb');
const { manilaDate, addDays, manilaDateTime } = require('../src/services/time');

if (!hasDatabase) {
  test('correction tests', { skip: 'DATABASE_URL_UNPOOLED is not set in backend/.env' }, () => {});
  return;
}

let t;
let coordA;
let coordB;
let companyId;
const as = (user) => (method, path, body) => t.request(method, path, { token: t.tokenFor(user), body });
const daysAgo = (n) => addDays(manilaDate(), -n);

before(async () => {
  t = await setupTestDatabase();
  coordA = await t.createUser({ username: 'coord.a', role: 'coordinator' });
  coordB = await t.createUser({ username: 'coord.b', role: 'coordinator' });
  const { rows: [company] } = await t.db.query(
    "INSERT INTO companies (name, latitude, longitude) VALUES ('Test Co', 10.3304, 123.9057) RETURNING id",
  );
  companyId = company.id;
});
after(async () => {
  await t?.teardown();
});

// A student of `coordinator`, scheduled every day 08:00-17:00.
async function makeStudent(username, coordinator) {
  const student = await t.createUser({ username });
  await t.db.query('UPDATE student_profiles SET company_id = $2, coordinator_id = $3 WHERE user_id = $1', [
    student.id, companyId, coordinator.id,
  ]);
  await t.db.query(
    `INSERT INTO schedules (student_id, mon, tue, wed, thu, fri, sat, sun, shift_start, shift_end, effective_from, created_by)
     VALUES ($1, true, true, true, true, true, true, true, '08:00', '17:00', '2026-01-01', $2)`,
    [student.id, coordinator.id],
  );
  return student;
}

// Inserts an attendance record directly. out = null means no time-out.
async function insertRecord(student, date, { inTime = '08:00', outTime = '17:00', status = 'approved', flags = [], minutes = 480 } = {}) {
  const { rows: [record] } = await t.db.query(
    `INSERT INTO attendance_records (student_id, work_date, time_in, time_out, status, flags, rendered_minutes)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
    [student.id, date, manilaDateTime(date, inTime), outTime ? manilaDateTime(date, outTime) : null,
      status, flags, outTime ? minutes : null],
  );
  return record;
}

const allRecords = async (student) =>
  (await t.db.query('SELECT * FROM attendance_records WHERE student_id = $1 ORDER BY id', [student.id])).rows;
const auditCount = async (action) =>
  (await t.db.query('SELECT count(*)::int AS n FROM audit_logs WHERE action = $1', [action])).rows[0].n;

let juan; // coordA's student with a missing time-out
let incomplete; // his incomplete record
let juanRequestId;

test('student files a correction request (and bad requests are refused)', async () => {
  juan = await makeStudent('juan.test', coordA);
  incomplete = await insertRecord(juan, daysAgo(3), { outTime: null, status: 'incomplete' });
  const api = as(juan);

  const res = await api('POST', '/me/corrections', {
    attendance_record_id: incomplete.id, requested_time_out: '17:00', reason: 'Forgot to time out, phone battery died.',
  });
  assert.strictEqual(res.status, 201);
  assert.strictEqual(res.body.correction.status, 'pending');
  assert.strictEqual(res.body.correction.requested_time_in, null);
  assert.strictEqual(res.body.correction.requested_time_out, manilaDateTime(daysAgo(3), '17:00').toISOString());
  juanRequestId = res.body.correction.id;

  const again = await api('POST', '/me/corrections', {
    attendance_record_id: incomplete.id, requested_time_out: '17:30', reason: 'Trying a second time.',
  });
  assert.strictEqual(again.status, 409); // only one pending request per record

  const noReason = await api('POST', '/me/corrections', { work_date: daysAgo(4), requested_time_in: '08:00', requested_time_out: '17:00', reason: '' });
  assert.strictEqual(noReason.status, 400);
  const future = await api('POST', '/me/corrections', {
    work_date: addDays(manilaDate(), 1), requested_time_in: '08:00', requested_time_out: '17:00', reason: 'Tomorrow?',
  });
  assert.strictEqual(future.status, 400);
  const onlyOut = await api('POST', '/me/corrections', { work_date: daysAgo(4), requested_time_out: '17:00', reason: 'No record that day' });
  assert.strictEqual(onlyOut.status, 400); // a day with no record needs both times

  const someoneElse = await makeStudent('someone.else', coordB);
  const theirs = await insertRecord(someoneElse, daysAgo(3));
  const notMine = await api('POST', '/me/corrections', { attendance_record_id: theirs.id, requested_time_in: '07:00', reason: 'Not my record' });
  assert.strictEqual(notMine.status, 404);

  assert.strictEqual((await api('GET', '/me/corrections')).body.corrections.length, 1);
  assert.strictEqual(await auditCount('correction_requested'), 1);
});

test('approval creates a NEW corrected record, supersedes the original, and updates hours', async () => {
  const before = (await as(juan)('GET', '/me/progress')).body.progress;
  assert.strictEqual(before.rendered_hours, 0); // incomplete records don't count

  const pending = await as(coordA)('GET', '/review/corrections');
  const listed = pending.body.corrections.find((c) => c.id === juanRequestId);
  assert.strictEqual(listed.original.status, 'incomplete');

  const res = await as(coordA)('POST', `/review/corrections/${juanRequestId}/approve`, { note: 'Confirmed with the supervisor.' });
  assert.strictEqual(res.status, 200);
  const { correction, corrected_record: corrected, progress } = res.body;

  assert.strictEqual(corrected.status, 'approved');
  assert.strictEqual(corrected.corrects_record_id, incomplete.id);
  assert.strictEqual(corrected.rendered_minutes, 480); // 08:00-17:00 minus lunch
  assert.strictEqual(new Date(corrected.time_in).getTime(), incomplete.time_in.getTime()); // kept from the original
  assert.strictEqual(corrected.review_note, 'Confirmed with the supervisor.');
  assert.strictEqual(correction.status, 'approved');
  assert.strictEqual(correction.corrected_record_id, corrected.id);
  assert.strictEqual(progress.rendered_hours, before.rendered_hours + 8);

  // The original is NOT overwritten: same times, only marked superseded.
  const { rows: [original] } = await t.db.query('SELECT * FROM attendance_records WHERE id = $1', [incomplete.id]);
  assert.strictEqual(original.status, 'superseded');
  assert.strictEqual(original.time_out, null);
  assert.strictEqual(original.time_in.getTime(), incomplete.time_in.getTime());

  assert.strictEqual((await as(coordA)('POST', `/review/corrections/${juanRequestId}/approve`)).status, 409);
  assert.strictEqual(await auditCount('correction_approved'), 1);

  // A day with no record at all: the corrected record links to nothing.
  const noRecord = await as(juan)('POST', '/me/corrections', {
    work_date: daysAgo(5), requested_time_in: '08:00', requested_time_out: '12:00', reason: 'App crashed, could not time in.',
  });
  const approved = await as(coordA)('POST', `/review/corrections/${noRecord.body.correction.id}/approve`, {});
  assert.strictEqual(approved.body.corrected_record.corrects_record_id, null);
  assert.strictEqual(approved.body.corrected_record.rendered_minutes, 240); // short day: no lunch deduction
  assert.strictEqual(approved.body.progress.rendered_hours, 12);
});

test('rejection changes nothing except the request', async () => {
  const student = await makeStudent('reject.me', coordA);
  await insertRecord(student, daysAgo(2));
  const recordsBefore = await allRecords(student);
  const progressBefore = (await as(student)('GET', '/me/progress')).body.progress;

  const filed = await as(student)('POST', '/me/corrections', {
    attendance_record_id: recordsBefore[0].id, requested_time_in: '07:00', reason: 'I arrived at 7, not 8.',
  });
  const id = filed.body.correction.id;
  const res = await as(coordA)('POST', `/review/corrections/${id}/reject`, { note: 'Gate log shows 08:00.' });
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.body.correction.status, 'rejected');
  assert.strictEqual(res.body.correction.review_note, 'Gate log shows 08:00.');
  assert.strictEqual(res.body.correction.corrected_record_id, null);

  assert.deepStrictEqual(await allRecords(student), recordsBefore); // every field identical
  assert.deepStrictEqual((await as(student)('GET', '/me/progress')).body.progress, progressBefore);
  assert.strictEqual(await auditCount('correction_rejected'), 1);
  assert.strictEqual((await as(coordA)('POST', `/review/corrections/${id}/reject`)).status, 409);

  // The student may file a new request after a rejection.
  const retry = await as(student)('POST', '/me/corrections', {
    attendance_record_id: recordsBefore[0].id, requested_time_in: '07:30', reason: 'Attaching a better explanation.',
  });
  assert.strictEqual(retry.status, 201);
});

let bStudent;
let bRequestId;
let bFlagged;

test("a coordinator cannot see or review another coordinator's students", async () => {
  bStudent = await makeStudent('b.student', coordB);
  bFlagged = await insertRecord(bStudent, daysAgo(2), { status: 'pending', flags: ['outside_geofence'] });
  const missing = await insertRecord(bStudent, daysAgo(3), { outTime: null, status: 'incomplete' });
  const filed = await as(bStudent)('POST', '/me/corrections', {
    attendance_record_id: missing.id, requested_time_out: '17:00', reason: 'Forgot to time out.',
  });
  bRequestId = filed.body.correction.id;
  const a = as(coordA);

  // Not in coordinator A's lists...
  const corrections = (await a('GET', '/review/corrections?status=all')).body.corrections;
  assert.ok(!corrections.some((c) => c.student_id === bStudent.id));
  assert.ok(!(await a('GET', '/review/flagged')).body.records.some((r) => r.student_id === bStudent.id));
  assert.ok(!(await a('GET', '/students')).body.students.some((s) => s.id === bStudent.id));
  const range = `from=${daysAgo(7)}&to=${daysAgo(1)}`;
  assert.ok(!(await a('GET', `/reports/attendance?${range}`)).body.students.some((s) => s.student.id === bStudent.id));

  // ...and direct access is refused.
  for (const [method, path] of [
    ['POST', `/review/corrections/${bRequestId}/approve`],
    ['POST', `/review/corrections/${bRequestId}/reject`],
    ['POST', `/review/attendance/${bFlagged.id}/approve`],
    ['GET', `/students/${bStudent.id}/attendance`],
    ['GET', `/students/${bStudent.id}/corrections`],
    ['GET', `/reports/attendance?${range}&student_id=${bStudent.id}`],
  ]) {
    const res = await a(method, path, method === 'POST' ? {} : undefined);
    assert.strictEqual(res.status, 403, `${method} ${path}`);
  }

  // Coordinator B does see them, and nothing was changed.
  assert.ok((await as(coordB)('GET', '/review/corrections')).body.corrections.some((c) => c.id === bRequestId));
  const { rows: [request] } = await t.db.query('SELECT status FROM correction_requests WHERE id = $1', [bRequestId]);
  assert.strictEqual(request.status, 'pending');
});

test('a student cannot approve (or even list) reviews', async () => {
  const s = as(bStudent);
  for (const [method, path] of [
    ['POST', `/review/corrections/${bRequestId}/approve`],
    ['POST', `/review/attendance/${bFlagged.id}/approve`],
    ['GET', '/review/corrections'],
    ['GET', `/reports/attendance?from=${daysAgo(7)}&to=${daysAgo(1)}`],
  ]) {
    const res = await s(method, path, method === 'POST' ? {} : undefined);
    assert.strictEqual(res.status, 403, `${method} ${path}`);
    assert.strictEqual(res.body.code, 'FORBIDDEN');
  }
  const { rows: [request] } = await t.db.query('SELECT status FROM correction_requests WHERE id = $1', [bRequestId]);
  assert.strictEqual(request.status, 'pending');
  const { rows: [record] } = await t.db.query('SELECT status FROM attendance_records WHERE id = $1', [bFlagged.id]);
  assert.strictEqual(record.status, 'pending');
});

let flaggedStudent;

test('coordinator approves or rejects flagged attendance with a note', async () => {
  flaggedStudent = await makeStudent('flagged.student', coordA);
  const outside = await insertRecord(flaggedStudent, daysAgo(4), { status: 'pending', flags: ['outside_geofence'] });
  const noGps = await insertRecord(flaggedStudent, daysAgo(3), { status: 'pending', flags: ['no_location'] });
  const open = await insertRecord(flaggedStudent, manilaDate(), { outTime: null, status: 'pending', flags: ['no_location'] });
  const a = as(coordA);

  // The outside record timed in ~667 m north of Test Co and timed out with no GPS.
  await t.db.query('UPDATE attendance_records SET in_lat = 10.3364, in_lng = 123.9057 WHERE id = $1', [outside.id]);

  const flagged = (await a('GET', '/review/flagged')).body.records.filter((r) => r.student_id === flaggedStudent.id);
  assert.deepStrictEqual(flagged.map((r) => r.id), [outside.id, noGps.id, open.id]);
  assert.strictEqual(flagged.find((r) => r.id === open.id).still_open, true);

  // The coordinator sees where the student was and how far from the company.
  const where = flagged.find((r) => r.id === outside.id).location;
  assert.deepStrictEqual(where.company, { name: 'Test Co', latitude: 10.3304, longitude: 123.9057, radius_m: 150 });
  assert.strictEqual(where.time_in.latitude, 10.3364);
  assert.ok(where.time_in.distance_m > 660 && where.time_in.distance_m < 675);
  assert.strictEqual(where.time_out, null);
  assert.strictEqual(flagged.find((r) => r.id === noGps.id).location.time_in, null);

  const approved = await a('POST', `/review/attendance/${outside.id}/approve`, { note: 'Was at a client site.' });
  assert.strictEqual(approved.status, 200);
  assert.strictEqual(approved.body.record.status, 'approved');
  assert.strictEqual(approved.body.record.review_note, 'Was at a client site.');
  assert.strictEqual(approved.body.progress.rendered_hours, 8); // now counts

  const rejected = await a('POST', `/review/attendance/${noGps.id}/reject`, { note: 'No proof of attendance.' });
  assert.strictEqual(rejected.body.record.status, 'rejected');
  assert.strictEqual(rejected.body.progress.rendered_hours, 8); // never counts

  assert.strictEqual((await a('POST', `/review/attendance/${open.id}/approve`, {})).status, 409); // not timed out yet
  assert.strictEqual((await a('POST', `/review/attendance/${outside.id}/approve`, {})).status, 409); // already reviewed
  assert.strictEqual(await auditCount('attendance_approved'), 1);
  assert.strictEqual(await auditCount('attendance_rejected'), 1);
});

test('attendance report for a date range', async () => {
  const a = as(coordA);
  const res = await a('GET', `/reports/attendance?from=${daysAgo(6)}&to=${daysAgo(1)}&student_id=${flaggedStudent.id}`);
  assert.strictEqual(res.status, 200);
  const [{ summary, records }] = res.body.students;
  assert.strictEqual(summary.approved_hours, 8);
  assert.strictEqual(summary.days_present, 1);
  assert.strictEqual(records.length, 2); // today's open record is outside the range
  // Scheduled every day; only daysAgo(4) has a valid record (daysAgo(3) was rejected).
  assert.deepStrictEqual(summary.absent_dates, [daysAgo(6), daysAgo(5), daysAgo(3), daysAgo(2), daysAgo(1)]);

  const all = await a('GET', `/reports/attendance?from=${daysAgo(6)}&to=${daysAgo(1)}`);
  const names = all.body.students.map((s) => s.student.full_name).sort();
  assert.deepStrictEqual(names, ['flagged.student', 'juan.test', 'reject.me']); // only coordinator A's

  assert.strictEqual((await a('GET', `/reports/attendance?from=${daysAgo(1)}&to=${daysAgo(6)}`)).status, 400);
  assert.strictEqual((await a('GET', '/reports/attendance?from=2025-01-01&to=2026-06-30')).status, 400); // > 366 days
});

test('report includes overall progress and exports as CSV (safe for spreadsheets)', async () => {
  const range = `from=${daysAgo(6)}&to=${daysAgo(1)}`;
  const json = await as(coordA)('GET', `/reports/attendance?${range}&student_id=${flaggedStudent.id}`);
  assert.strictEqual(json.body.students[0].progress.required_hours, 486);
  assert.strictEqual(json.body.students[0].progress.rendered_hours, 8);

  // A name a spreadsheet would run as a formula must come out as plain text.
  await t.db.query(`UPDATE users SET full_name = '=HYPERLINK("x")' WHERE id = $1`, [flaggedStudent.id]);
  const res = await fetch(`${t.baseUrl}/reports/attendance?${range}&format=csv`, {
    headers: { authorization: `Bearer ${t.tokenFor(coordA)}` },
  });
  assert.strictEqual(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/csv/);
  assert.match(res.headers.get('content-disposition'), /attendance-report_.*\.csv/);
  // Check the raw bytes: fetch's res.text() silently drops a leading BOM.
  const bytes = new Uint8Array(await res.arrayBuffer());
  assert.deepStrictEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf], 'UTF-8 BOM for Excel');
  const text = new TextDecoder().decode(bytes);
  const lines = text.trim().split('\r\n');
  assert.match(lines[0], /^Student no\.,Name,Program,Company,Approved hours \(range\)/);
  assert.strictEqual(lines.length, 1 + 3); // header + coordinator A's 3 students (not B's)
  assert.ok(text.includes(`"'=HYPERLINK(""x"")"`)); // quoted, escaped and neutralized
  assert.strictEqual(await auditCount('report_exported'), 1);
});
