// Admin user/company management tests. They run against a temporary schema
// on Neon (see helpers/testdb.js).
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { hasDatabase, setupTestDatabase } = require('./helpers/testdb');

if (!hasDatabase) {
  test('admin tests', { skip: 'DATABASE_URL_UNPOOLED is not set in backend/.env' }, () => {});
  return;
}

let t;
let admin;
let api; // request helper that is already logged in as the admin
before(async () => {
  t = await setupTestDatabase();
  admin = await t.createUser({ username: 'main.admin', role: 'admin' });
  const token = t.tokenFor(admin);
  api = (method, path, body) => t.request(method, path, { token, body });
});
after(async () => {
  await t?.teardown();
});

async function lastAudit(action) {
  const { rows } = await t.db.query('SELECT * FROM audit_logs WHERE action = $1 ORDER BY id DESC LIMIT 1', [action]);
  return rows[0];
}

let companyId;
let coordinatorId;

test('admin creates and edits a company with a geofence', async () => {
  const created = await api('POST', '/admin/companies', {
    name: 'Test Company', address: 'Cebu IT Park', latitude: 10.3304, longitude: 123.9057,
  });
  assert.strictEqual(created.status, 201);
  assert.strictEqual(created.body.company.geofence_radius_m, 150); // default
  companyId = created.body.company.id;

  const badLat = await api('POST', '/admin/companies', { name: 'Bad', latitude: 95, longitude: 120 });
  assert.strictEqual(badLat.status, 400);
  assert.strictEqual(badLat.body.fields[0].field, 'latitude');

  const edited = await api('PATCH', `/admin/companies/${companyId}`, { geofence_radius_m: 200 });
  assert.strictEqual(edited.status, 200);
  assert.strictEqual(edited.body.company.geofence_radius_m, 200);

  const log = await lastAudit('company_updated');
  assert.deepStrictEqual(log.details.old, { geofence_radius_m: 150 });
  assert.deepStrictEqual(log.details.new, { geofence_radius_m: 200 });
});

test('admin creates accounts with a temporary password that must be changed', async () => {
  const coord = await api('POST', '/admin/users', {
    full_name: 'Test Coordinator', email: 'Coord@Example.test', username: 'test.coord', role: 'coordinator',
  });
  assert.strictEqual(coord.status, 201);
  assert.strictEqual(coord.body.user.email, 'coord@example.test'); // stored lowercase
  coordinatorId = coord.body.user.id;

  const created = await api('POST', '/admin/users', {
    full_name: 'Test Student', email: 'student@example.test', username: 'test.student', role: 'student',
    student_profile: {
      student_no: '2022-00001', program: 'BS Information Technology', required_hours: 486,
      company_id: companyId, coordinator_id: coordinatorId,
    },
  });
  assert.strictEqual(created.status, 201);
  const { user, temporary_password } = created.body;
  assert.strictEqual(temporary_password.length, 12);
  assert.strictEqual(user.must_change_password, true);
  assert.strictEqual(user.password_hash, undefined);
  assert.strictEqual(user.student_profile.coordinator_name, 'Test Coordinator');

  // The temporary password is never written to the audit log.
  const log = await lastAudit('user_created');
  assert.ok(!JSON.stringify(log.details).includes(temporary_password));

  const login = await t.login('test.student', temporary_password);
  assert.strictEqual(login.status, 200);
  assert.strictEqual(login.body.user.must_change_password, true);
});

test('invalid input is rejected: unknown fields, bad email, duplicates', async () => {
  const base = { full_name: 'Someone', email: 'someone@example.test', username: 'someone', role: 'coordinator' };

  assert.strictEqual((await api('POST', '/admin/users', { ...base, is_active: false })).status, 400);
  assert.strictEqual((await api('POST', '/admin/users', { ...base, email: 'not-an-email' })).status, 400);
  assert.strictEqual((await api('POST', '/admin/users', { ...base, username: 'has@sign' })).status, 400);
  assert.strictEqual((await api('POST', '/admin/users', { ...base, role: 'student' })).status, 400); // no profile

  const dupe = await api('POST', '/admin/users', { ...base, username: 'TEST.COORD' }); // same, different case
  assert.strictEqual(dupe.status, 409);
  assert.strictEqual(dupe.body.error, 'That username is already taken.');
});

test('assigning a student checks the company and coordinator', async () => {
  const { body: { users: [student] } } = await api('GET', '/admin/users?role=student&q=test.student');
  const assign = (body) => api('PUT', `/admin/users/${student.id}/assignment`, body);

  assert.strictEqual((await assign({ company_id: companyId, coordinator_id: admin.id })).status, 400); // not a coordinator
  assert.strictEqual((await assign({ company_id: 99999, coordinator_id: coordinatorId })).status, 400); // no such company

  const ok = await assign({ company_id: null, coordinator_id: coordinatorId });
  assert.strictEqual(ok.status, 200);
  assert.strictEqual(ok.body.user.student_profile.company_id, null);

  const log = await lastAudit('student_assigned');
  assert.strictEqual(log.details.old.company_id, companyId);
  assert.strictEqual(log.details.new.company_id, null);
});

test('editing a user records old and new values', async () => {
  const res = await api('PATCH', `/admin/users/${coordinatorId}`, { full_name: 'Renamed Coordinator' });
  assert.strictEqual(res.status, 200);
  const log = await lastAudit('user_updated');
  assert.deepStrictEqual(log.details.old, { full_name: 'Test Coordinator' });
  assert.deepStrictEqual(log.details.new, { full_name: 'Renamed Coordinator' });
});

test('role change rules', async () => {
  // Coordinator still has an assigned student.
  const blocked = await api('PUT', `/admin/users/${coordinatorId}/role`, { role: 'admin' });
  assert.strictEqual(blocked.status, 409);

  // Admins can't change their own role.
  assert.strictEqual((await api('PUT', `/admin/users/${admin.id}/role`, { role: 'student' })).status, 400);

  const spare = await t.createUser({ username: 'spare.coord', role: 'coordinator' });
  const changed = await api('PUT', `/admin/users/${spare.id}/role`, { role: 'admin' });
  assert.strictEqual(changed.status, 200);
  assert.strictEqual(changed.body.user.role, 'admin');
  const log = await lastAudit('role_changed');
  assert.deepStrictEqual(log.details.new, { role: 'admin' });
});

test('deactivate / reactivate, but never yourself', async () => {
  assert.strictEqual((await api('POST', `/admin/users/${admin.id}/deactivate`)).status, 400);

  assert.strictEqual((await api('POST', `/admin/users/${coordinatorId}/deactivate`)).status, 200);
  assert.strictEqual((await api('POST', `/admin/users/${coordinatorId}/deactivate`)).status, 409);
  const back = await api('POST', `/admin/users/${coordinatorId}/activate`);
  assert.strictEqual(back.status, 200);
  assert.strictEqual(back.body.user.is_active, true);
  assert.ok(await lastAudit('user_reactivated'));
});

test('reset password unlocks the account and forces a change', async () => {
  const user = await t.createUser({ username: 'forgetful' });
  await t.db.query("UPDATE users SET locked_until = now() + interval '10 minutes' WHERE id = $1", [user.id]);

  const reset = await api('POST', `/admin/users/${user.id}/reset-password`);
  assert.strictEqual(reset.status, 200);

  const login = await t.login('forgetful', reset.body.temporary_password);
  assert.strictEqual(login.status, 200);
  assert.strictEqual(login.body.user.must_change_password, true);
});

test('admin reads audit logs with filters (read-only)', async () => {
  const all = await api('GET', '/admin/audit-logs?limit=5');
  assert.strictEqual(all.status, 200);
  assert.ok(all.body.total > 5);
  assert.strictEqual(all.body.logs.length, 5);
  assert.ok(all.body.logs[0].id > all.body.logs[1].id); // newest first

  const byAction = await api('GET', '/admin/audit-logs?action=user_created');
  assert.ok(byAction.body.logs.length >= 2);
  assert.ok(byAction.body.logs.every((l) => l.action === 'user_created' && l.user_name === 'main.admin'));

  const byUserAndModule = await api('GET', `/admin/audit-logs?user_id=${admin.id}&module=companies`);
  assert.ok(byUserAndModule.body.logs.every((l) => l.user_id === admin.id && l.module === 'companies'));
  assert.ok(byUserAndModule.body.logs.length >= 2);

  // Date range in Manila days: today has logs, a past range has none.
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
  assert.ok((await api('GET', `/admin/audit-logs?from=${today}&to=${today}`)).body.total > 0);
  assert.strictEqual((await api('GET', '/admin/audit-logs?from=2020-01-01&to=2020-01-31')).body.total, 0);
  assert.strictEqual((await api('GET', '/admin/audit-logs?from=2026-02-30')).status, 400);

  const filters = await api('GET', '/admin/audit-logs/filters');
  assert.ok(filters.body.modules.includes('users'));
  assert.ok(filters.body.actions.includes('company_created'));

  // No way to change or delete logs through the API.
  const id = all.body.logs[0].id;
  assert.strictEqual((await api('DELETE', `/admin/audit-logs/${id}`)).status, 404);
  assert.strictEqual((await api('PATCH', `/admin/audit-logs/${id}`, { action: 'x' })).status, 404);

  // Students can't read them.
  const student = await t.createUser({ username: 'nosy.student' });
  assert.strictEqual((await t.request('GET', '/admin/audit-logs', { token: t.tokenFor(student) })).status, 403);
});

test('admin dashboard summary', async () => {
  const res = await api('GET', '/admin/dashboard');
  assert.strictEqual(res.status, 200);
  const { counts } = res.body;
  assert.ok(counts.active_students >= 1);
  assert.ok(counts.active_coordinators >= 1);
  assert.strictEqual(counts.companies, 1);
  assert.strictEqual(typeof counts.pending_corrections, 'number');
  assert.strictEqual(res.body.recent_activity.length, 8);
  assert.strictEqual(res.body.last_backup, null);
  // Attendance overview: today's counts and the last 7 days.
  const { attendance } = res.body;
  assert.strictEqual(typeof attendance.today.timed_in, 'number');
  assert.ok(Array.isArray(attendance.today.students));
  assert.strictEqual(attendance.daily.length, 7);
  assert.strictEqual(attendance.daily.at(-1).date, res.body.today);
  assert.strictEqual(attendance.daily.at(-1).absent, null);
});

test('audit logs cannot be changed or deleted, even with direct SQL', async () => {
  await assert.rejects(t.db.query('DELETE FROM audit_logs'), /append-only/);
  await assert.rejects(t.db.query("UPDATE audit_logs SET action = 'hacked'"), /append-only/);
});
