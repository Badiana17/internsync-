// Authentication and access-control tests. They run against a temporary
// schema on Neon (see helpers/testdb.js).
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { hasDatabase, TEST_PASSWORD, setupTestDatabase } = require('./helpers/testdb');

if (!hasDatabase) {
  test('auth tests', { skip: 'DATABASE_URL_UNPOOLED is not set in backend/.env' }, () => {});
  return;
}

let t;
before(async () => {
  t = await setupTestDatabase();
});
after(async () => {
  await t?.teardown();
});

async function auditRows(action, userId) {
  const { rows } = await t.db.query(
    'SELECT details FROM audit_logs WHERE action = $1 AND user_id = $2 ORDER BY id',
    [action, userId],
  );
  return rows;
}

test('correct password logs in and returns a token (no password hash)', async () => {
  const user = await t.createUser({ username: 'ok.user' });
  const res = await t.login('ok.user', TEST_PASSWORD);

  assert.strictEqual(res.status, 200);
  assert.ok(res.body.token);
  assert.strictEqual(res.body.user.role, 'student');
  assert.strictEqual(res.body.user.password_hash, undefined);
  assert.strictEqual((await auditRows('login_success', user.id)).length, 1);
});

test('wrong password is rejected with a generic message and counted', async () => {
  const user = await t.createUser({ username: 'wrong.pw' });
  const res = await t.login('wrong.pw', 'not-the-password');

  assert.strictEqual(res.status, 401);
  assert.strictEqual(res.body.error, 'Invalid username or password.');
  assert.strictEqual(res.body.token, undefined);

  const { rows: [row] } = await t.db.query('SELECT failed_login_attempts FROM users WHERE id = $1', [user.id]);
  assert.strictEqual(row.failed_login_attempts, 1);

  const [log] = await auditRows('login_failed', user.id);
  assert.strictEqual(log.details.reason, 'wrong_password');

  // An unknown username gets the exact same answer (no username guessing).
  const unknown = await t.login('nobody.here', 'whatever123');
  assert.strictEqual(unknown.status, 401);
  assert.strictEqual(unknown.body.error, res.body.error);
});

test('5 wrong passwords lock the account for 15 minutes', async () => {
  const user = await t.createUser({ username: 'lock.me' });

  for (let i = 1; i <= 4; i++) {
    assert.strictEqual((await t.login('lock.me', 'bad-password')).status, 401, `attempt ${i}`);
  }
  const fifth = await t.login('lock.me', 'bad-password');
  assert.strictEqual(fifth.status, 423);
  assert.strictEqual(fifth.body.code, 'ACCOUNT_LOCKED');

  // While locked, even the CORRECT password is refused.
  const correct = await t.login('lock.me', TEST_PASSWORD);
  assert.strictEqual(correct.status, 423);
  assert.strictEqual(correct.body.token, undefined);

  const { rows: [row] } = await t.db.query(
    'SELECT extract(epoch FROM locked_until - now())::float / 60 AS minutes_left FROM users WHERE id = $1',
    [user.id],
  );
  assert.ok(row.minutes_left > 14 && row.minutes_left <= 15, `locked for ${row.minutes_left} min`);
  assert.strictEqual((await auditRows('account_locked', user.id)).length, 1);

  // Pretend 15 minutes have passed: the correct password works again.
  await t.db.query("UPDATE users SET locked_until = now() - interval '1 second' WHERE id = $1", [user.id]);
  assert.strictEqual((await t.login('lock.me', TEST_PASSWORD)).status, 200);
});

test('first login forces a password change before anything else works', async () => {
  const user = await t.createUser({ username: 'new.admin', role: 'admin', mustChangePassword: true });
  const login = await t.login('new.admin', TEST_PASSWORD);
  assert.strictEqual(login.status, 200);
  assert.strictEqual(login.body.user.must_change_password, true);
  const oldToken = login.body.token;

  // Blocked from normal routes until the password is changed.
  const blocked = await t.request('GET', '/admin/users', { token: oldToken });
  assert.strictEqual(blocked.status, 403);
  assert.strictEqual(blocked.body.code, 'PASSWORD_CHANGE_REQUIRED');

  const change = (current_password, new_password) =>
    t.request('POST', '/auth/change-password', { token: oldToken, body: { current_password, new_password } });

  assert.strictEqual((await change(TEST_PASSWORD, 'short')).status, 400); // under 8 characters
  assert.strictEqual((await change('wrong-current', 'Brand-New-Pass-2')).status, 400);

  const changed = await change(TEST_PASSWORD, 'Brand-New-Pass-2');
  assert.strictEqual(changed.status, 200);
  assert.strictEqual(changed.body.user.must_change_password, false);

  // The old token is dead; the new one works on admin routes.
  assert.strictEqual((await t.request('GET', '/auth/me', { token: oldToken })).status, 401);
  assert.strictEqual((await t.request('GET', '/admin/users', { token: changed.body.token })).status, 200);

  // Old password no longer works; the new one does.
  assert.strictEqual((await t.login('new.admin', TEST_PASSWORD)).status, 401);
  const relogin = await t.login('new.admin', 'Brand-New-Pass-2');
  assert.strictEqual(relogin.status, 200);
  assert.strictEqual(relogin.body.user.must_change_password, false);

  const [log] = await auditRows('password_changed', user.id);
  assert.strictEqual(log.details.forced, true);
});

test('a student calling admin routes gets 403', async () => {
  const student = await t.createUser({ username: 'curious.student' });
  const token = t.tokenFor(student);

  const attempts = [
    ['GET', '/admin/users'],
    ['POST', '/admin/users', { full_name: 'X', email: 'x@example.test', username: 'xx.yy', role: 'admin' }],
    ['GET', '/admin/companies'],
    ['POST', `/admin/users/${student.id}/reset-password`],
  ];
  for (const [method, path, body] of attempts) {
    const res = await t.request(method, path, { token, body });
    assert.strictEqual(res.status, 403, `${method} ${path}`);
    assert.strictEqual(res.body.code, 'FORBIDDEN');
  }
  assert.strictEqual((await auditRows('access_denied', student.id)).length, attempts.length);

  // No token at all: 401.
  assert.strictEqual((await t.request('GET', '/admin/users')).status, 401);

  // A student can't log in to the admin console either.
  const portal = await t.request('POST', '/auth/login', {
    body: { username: 'curious.student', password: TEST_PASSWORD, portal: 'admin' },
  });
  assert.strictEqual(portal.status, 403);
  assert.strictEqual(portal.body.token, undefined);
});

test('a deactivated user cannot log in, and their old token stops working', async () => {
  const admin = await t.createUser({ username: 'the.admin', role: 'admin' });
  const student = await t.createUser({ username: 'leaving.student' });
  const studentToken = t.tokenFor(student);
  assert.strictEqual((await t.request('GET', '/auth/me', { token: studentToken })).status, 200);

  const res = await t.request('POST', `/admin/users/${student.id}/deactivate`, { token: t.tokenFor(admin) });
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.body.user.is_active, false);

  const login = await t.login('leaving.student', TEST_PASSWORD);
  assert.strictEqual(login.status, 403);
  assert.strictEqual(login.body.code, 'ACCOUNT_DEACTIVATED');
  assert.strictEqual(login.body.token, undefined);

  assert.strictEqual((await t.request('GET', '/auth/me', { token: studentToken })).status, 401);
  assert.strictEqual((await auditRows('user_deactivated', admin.id)).length, 1);
  const [failed] = await auditRows('login_failed', student.id);
  assert.strictEqual(failed.details.reason, 'account_deactivated');
});

test('logout makes the token stop working', async () => {
  const user = await t.createUser({ username: 'bye.user' });
  const token = t.tokenFor(user);

  assert.strictEqual((await t.request('POST', '/auth/logout', { token })).status, 200);
  assert.strictEqual((await t.request('GET', '/auth/me', { token })).status, 401);
  assert.strictEqual((await auditRows('logout', user.id)).length, 1);
});

test('privacy consent is required before using the system', async () => {
  const admin = await t.createUser({ username: 'no.consent', role: 'admin', consent: false });
  const token = t.tokenFor(admin);

  const blocked = await t.request('GET', '/admin/users', { token });
  assert.strictEqual(blocked.status, 403);
  assert.strictEqual(blocked.body.code, 'CONSENT_REQUIRED');

  const notice = await t.request('GET', '/consent', { token });
  assert.strictEqual(notice.body.agreed, false);
  assert.match(notice.body.text, /10173/);

  const wrongVersion = await t.request('POST', '/consent', { token, body: { consent_version: '0.1', agree: true } });
  assert.strictEqual(wrongVersion.status, 409);

  const agreed = await t.request('POST', '/consent', {
    token,
    body: { consent_version: notice.body.consent_version, agree: true },
  });
  assert.strictEqual(agreed.status, 200);
  assert.strictEqual((await t.request('GET', '/admin/users', { token })).status, 200);
  assert.strictEqual((await auditRows('consent_given', admin.id)).length, 1);
});
