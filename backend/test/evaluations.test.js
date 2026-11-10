// API tests for the OJT Evaluation Form. They run against a temporary schema
// on Neon (see helpers/testdb.js).
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { hasDatabase, setupTestDatabase } = require('./helpers/testdb');
const { manilaDate, addDays, manilaDateTime } = require('../src/services/time');

if (!hasDatabase) {
  test('evaluation tests', { skip: 'DATABASE_URL_UNPOOLED is not set in backend/.env' }, () => {});
  return;
}

let t;
let admin;
let coord;
let otherCoord;
let student;
const as = (user) => (method, path, body) => t.request(method, path, { token: t.tokenFor(user), body });
const daysAgo = (n) => addDays(manilaDate(), -n);
const path = () => `/students/${student.id}/evaluation`;
const auditCount = async (action) =>
  (await t.db.query('SELECT count(*)::int AS n FROM audit_logs WHERE action = $1', [action])).rows[0].n;

before(async () => {
  t = await setupTestDatabase();
  admin = await t.createUser({ username: 'eval.admin', role: 'admin' });
  coord = await t.createUser({ username: 'eval.coord', role: 'coordinator' });
  otherCoord = await t.createUser({ username: 'eval.other', role: 'coordinator' });
  student = await t.createUser({ username: 'eval.student' });
  const { rows: [company] } = await t.db.query(
    "INSERT INTO companies (name, latitude, longitude) VALUES ('Eval Co', 10.3304, 123.9057) RETURNING id",
  );
  await t.db.query('UPDATE student_profiles SET company_id = $2, coordinator_id = $3 WHERE user_id = $1', [
    student.id, company.id, coord.id,
  ]);
  // First and last attendance days: 10 and 2 days ago.
  for (const n of [10, 2]) {
    const date = daysAgo(n);
    await t.db.query(
      `INSERT INTO attendance_records (student_id, work_date, time_in, time_out, status, rendered_minutes)
       VALUES ($1, $2, $3, $4, 'approved', 480)`,
      [student.id, date, manilaDateTime(date, '08:00'), manilaDateTime(date, '17:00')],
    );
  }
});
after(async () => {
  await t?.teardown();
});

const fullForm = (rating = 4) => ({
  ratings: Array(20).fill(rating),
  period_from: daysAgo(10),
  period_to: daysAgo(2),
  cooperating_office: 'Eval Co',
  rater_position: 'OJT Coordinator',
  comments: 'Hardworking and reliable.',
});

test('a new evaluation is pre-filled from the student records', async () => {
  const res = await as(coord)('GET', path());
  assert.strictEqual(res.status, 200);
  const e = res.body.evaluation;
  assert.strictEqual(e.exists, false);
  assert.strictEqual(e.status, 'draft');
  assert.deepStrictEqual(e.ratings, Array(20).fill(null));
  assert.strictEqual(e.cooperating_office, 'Eval Co');
  assert.strictEqual(e.period_from, daysAgo(10));
  assert.strictEqual(e.period_to, daysAgo(2));
  assert.strictEqual(e.rater_position, 'OJT Coordinator');
  assert.strictEqual(res.body.form.areas.length, 4);
  assert.strictEqual(res.body.student.id, student.id);
});

test('coordinator saves a draft, cannot submit an incomplete form, then submits', async () => {
  const api = as(coord);
  const draft = await api('PUT', path(), { ...fullForm(), ratings: [5, 4, ...Array(18).fill(null)] });
  assert.strictEqual(draft.status, 200);
  assert.strictEqual(draft.body.evaluation.status, 'draft');
  assert.strictEqual(draft.body.evaluation.summary.total, 9);
  assert.strictEqual(await auditCount('evaluation_saved'), 1);

  const incomplete = await api('PUT', path(), { ...fullForm(), ratings: [5, ...Array(19).fill(null)], submit: true });
  assert.strictEqual(incomplete.status, 400);
  assert.match(incomplete.body.fields[0].message, /19 not rated/);

  const bad = await api('PUT', path(), { ...fullForm(), ratings: [6, ...Array(19).fill(4)] });
  assert.strictEqual(bad.status, 400);
  assert.strictEqual((await api('PUT', path(), { ...fullForm(), ratings: Array(19).fill(4) })).status, 400);
  assert.strictEqual((await api('PUT', path(), { ...fullForm(), period_to: daysAgo(20) })).status, 400);

  const submitted = await api('PUT', path(), { ...fullForm(), submit: true });
  assert.strictEqual(submitted.status, 200);
  const e = submitted.body.evaluation;
  assert.strictEqual(e.status, 'submitted');
  assert.ok(e.submitted_at);
  assert.strictEqual(e.summary.total, 80); // 20 x 4
  assert.strictEqual(e.summary.grade_equivalent, '2.5');
  assert.strictEqual(await auditCount('evaluation_submitted'), 1);
});

test('a submitted evaluation stays submitted; changes are logged with old and new values', async () => {
  const api = as(coord);
  // Can't take a submitted form back to an incomplete draft.
  const undo = await api('PUT', path(), { ...fullForm(), ratings: [4, ...Array(19).fill(null)] });
  assert.strictEqual(undo.status, 400);

  const changed = await api('PUT', path(), { ...fullForm(5), comments: 'Excellent trainee.' });
  assert.strictEqual(changed.status, 200);
  assert.strictEqual(changed.body.evaluation.status, 'submitted');
  assert.strictEqual(changed.body.evaluation.summary.grade_equivalent, '1.0');
  const { rows: [log] } = await t.db.query(
    "SELECT details FROM audit_logs WHERE action = 'evaluation_updated' ORDER BY id DESC LIMIT 1",
  );
  assert.strictEqual(log.details.old.comments, 'Hardworking and reliable.');
  assert.strictEqual(log.details.new.comments, 'Excellent trainee.');
  assert.deepStrictEqual(log.details.new.ratings, Array(20).fill(5));
});

test('only the assigned coordinator edits; admins only view; students have no access', async () => {
  assert.strictEqual((await as(otherCoord)('GET', path())).status, 403);
  assert.strictEqual((await as(otherCoord)('PUT', path(), fullForm())).status, 403);
  assert.strictEqual((await as(admin)('GET', path())).status, 200);
  assert.strictEqual((await as(admin)('PUT', path(), fullForm())).status, 403);
  assert.strictEqual((await as(student)('GET', path())).status, 403);
  assert.strictEqual((await as(student)('PUT', path(), fullForm())).status, 403);
});

test('the PDF downloads for the coordinator and admin, not for the student', async () => {
  const download = (user) =>
    fetch(`${t.baseUrl}${path()}/pdf`, { headers: { authorization: `Bearer ${t.tokenFor(user)}` } });
  for (const user of [coord, admin]) {
    const res = await download(user);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.headers.get('content-type'), 'application/pdf');
    assert.match(res.headers.get('content-disposition'), /attachment; filename="OJT-Evaluation_.+\.pdf"/);
    assert.strictEqual(Buffer.from(await res.arrayBuffer()).subarray(0, 5).toString(), '%PDF-');
  }
  assert.strictEqual((await download(student)).status, 403);
  assert.strictEqual((await download(otherCoord)).status, 403);
});
