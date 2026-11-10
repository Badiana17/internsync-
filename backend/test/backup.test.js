// System status, backup and restore. Runs against a temporary schema on Neon
// (see helpers/testdb.js).
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { hasDatabase, setupTestDatabase } = require('./helpers/testdb');
const { recordError, recentErrors, MAX_ERRORS } = require('../src/services/errorLog');

test('error ring buffer keeps only the newest 50 errors', () => {
  for (let i = 1; i <= MAX_ERRORS + 5; i++) recordError({ path: `/x/${i}`, message: `error ${i}` });
  const list = recentErrors();
  assert.strictEqual(list.length, MAX_ERRORS);
  assert.strictEqual(list[0].message, `error ${MAX_ERRORS + 5}`); // newest first
});

if (!hasDatabase) {
  test('backup tests', { skip: 'DATABASE_URL_UNPOOLED is not set in backend/.env' }, () => {});
  return;
}

let t;
let admin;
let api;
before(async () => {
  t = await setupTestDatabase();
  admin = await t.createUser({ username: 'backup.admin', role: 'admin' });
  api = (method, path, body) => t.request(method, path, { token: t.tokenFor(admin), body });
});
after(async () => {
  await t?.teardown();
});

const count = async (table, where = 'true', params = []) =>
  (await t.db.query(`SELECT count(*)::int AS n FROM ${table} WHERE ${where}`, params)).rows[0].n;

test('system status shows API, database, table counts and backups (admins only)', async () => {
  const res = await api('GET', '/admin/system');
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.body.api.status, 'ok');
  assert.strictEqual(res.body.database.reachable, true);
  assert.ok(res.body.database.size_bytes > 0);
  assert.ok(res.body.database.version.startsWith('1'));
  assert.strictEqual(res.body.tables.roles, 3);
  assert.ok(Array.isArray(res.body.recent_errors));

  const student = await t.createUser({ username: 'curious.kid' });
  assert.strictEqual((await t.request('GET', '/admin/system', { token: t.tokenFor(student) })).status, 403);
});

let backupFile;

test('"Backup now" exports every table and records it in backup_history', async () => {
  await api('POST', '/admin/holidays', { date: '2026-12-25', name: 'Christmas Day' });
  await api('POST', '/admin/holidays', { date: '2026-12-30', name: 'Rizal Day' });
  // A half-done evaluation (ratings array with "not rated yet" gaps) must survive a restore too.
  const { rows: [kid] } = await t.db.query("SELECT id FROM users WHERE username = 'curious.kid'");
  await t.db.query(
    "INSERT INTO evaluations (student_id, evaluator_id, ratings, comments) VALUES ($1, $2, $3, 'Draft note')",
    [kid.id, admin.id, [5, 4, null, ...Array(17).fill(null)]],
  );

  const res = await api('POST', '/admin/backups');
  assert.strictEqual(res.status, 200);
  backupFile = res.body.backup;
  assert.strictEqual(backupFile.format, 'internsync-backup');
  assert.match(res.body.file_name, /^internsync-backup-\d{4}-\d{2}-\d{2}_\d{4}\.json$/);
  assert.strictEqual(backupFile.tables.holidays.length, 2);
  assert.strictEqual(backupFile.tables.users.length, await count('users'));
  assert.ok(backupFile.tables.users[0].password_hash, 'hashes are needed so accounts still work after a restore');

  const { rows: [row] } = await t.db.query('SELECT * FROM backup_history ORDER BY id DESC LIMIT 1');
  assert.strictEqual(row.type, 'manual');
  assert.strictEqual(row.status, 'success');
  assert.strictEqual(row.triggered_by, admin.id);
  assert.strictEqual(Number(row.size_bytes), res.body.size_bytes);
  assert.strictEqual(await count('audit_logs', "action = 'backup_created'"), 1);
  assert.strictEqual((await api('GET', '/admin/backups')).body.backups.length, 1);
});

test('restore validation rejects bad files and changes nothing', async () => {
  const check = async (backup) => (await api('POST', '/admin/restore/validate', { backup })).body;

  assert.deepStrictEqual((await check({ hello: 'world' })).problems, ['This is not an InternSync backup file.']);
  assert.match((await check({ ...backupFile, schema_version: '001_old.sql' })).problems[0], /database version/);

  const noHolidays = { ...backupFile, tables: { ...backupFile.tables } };
  delete noHolidays.tables.holidays;
  assert.match((await check(noHolidays)).problems[0], /holidays/);

  const holiday = backupFile.tables.holidays[0];
  const extraColumn = { ...backupFile, tables: { ...backupFile.tables, holidays: [{ ...holiday, hacked: true }] } };
  assert.match((await check(extraColumn)).problems[0], /unknown column\(s\) hacked/);
  const { name, ...noName } = holiday;
  const missingColumn = { ...backupFile, tables: { ...backupFile.tables, holidays: [noName] } };
  assert.match((await check(missingColumn)).problems[0], /missing column\(s\) name/);
  assert.strictEqual(name, 'Christmas Day');

  const noAdmin = { ...backupFile, tables: { ...backupFile.tables, users: backupFile.tables.users.filter((u) => u.id !== admin.id) } };
  assert.match((await check(noAdmin)).problems.join(' '), /no active admin/);

  const ok = await check(backupFile);
  assert.strictEqual(ok.valid, true);
  assert.deepStrictEqual(ok.summary.tables.find((x) => x.table === 'holidays'), {
    table: 'holidays', in_backup: 2, now: 2, mode: 'replaced',
  });
  assert.strictEqual(await count('holidays'), 2); // validation changed nothing
});

test('demo: backup -> delete a record -> restore -> the record is back', async () => {
  const { rows: [christmas] } = await t.db.query("SELECT * FROM holidays WHERE name = 'Christmas Day'");
  const { rows: [evaluation] } = await t.db.query('SELECT * FROM evaluations');
  await t.db.query('DELETE FROM evaluations');

  // Something goes wrong after the backup: a holiday is deleted, and a new company is added.
  assert.strictEqual((await api('DELETE', `/admin/holidays/${christmas.id}`)).status, 200);
  await api('POST', '/admin/companies', { name: 'Added After Backup', latitude: 10, longitude: 120 });
  assert.strictEqual(await count('holidays', 'id = $1', [christmas.id]), 0);
  const auditBefore = await count('audit_logs');

  // Wrong confirmation word: refused, nothing changes.
  const refused = await api('POST', '/admin/restore', { backup: backupFile, confirmation: 'restore please' });
  assert.strictEqual(refused.status, 400);
  assert.strictEqual(await count('holidays', 'id = $1', [christmas.id]), 0);

  const res = await api('POST', '/admin/restore', { backup: backupFile, confirmation: 'RESTORE' });
  assert.strictEqual(res.status, 200);

  // The deleted record is back, exactly as before (same id, same values).
  const { rows: [back] } = await t.db.query('SELECT * FROM holidays WHERE id = $1', [christmas.id]);
  assert.deepStrictEqual(back, christmas);
  assert.deepStrictEqual((await t.db.query('SELECT * FROM evaluations')).rows, [evaluation]);
  // Data created after the backup is gone (the database is as it was at backup time)...
  assert.strictEqual(await count('companies', "name = 'Added After Backup'"), 0);
  // ...but the audit history is never erased: older logs are kept, plus the restore itself.
  assert.strictEqual(await count('audit_logs'), auditBefore + 1);
  assert.strictEqual(await count('audit_logs', "action IN ('holiday_deleted', 'company_created', 'restore_completed')"), 3);

  // New rows still get fresh ids (sequences were moved past the restored ids).
  const added = await api('POST', '/admin/holidays', { date: '2026-11-30', name: 'Bonifacio Day' });
  assert.strictEqual(added.status, 201);
  assert.ok(added.body.holiday.id > christmas.id);

  // The admin's session survived the restore.
  assert.strictEqual((await api('GET', '/auth/me')).status, 200);
});

test('a restore that fails half-way changes nothing (one transaction)', async () => {
  const holidaysBefore = (await t.db.query('SELECT * FROM holidays ORDER BY id')).rows;
  const good = (await api('POST', '/admin/backups')).body.backup;

  // A complete-looking attendance record for a student who doesn't exist: the
  // insert fails AFTER users, companies, holidays... were already replaced.
  const ghostRecord = {
    id: 999, student_id: 424242, work_date: '2026-10-01', time_in: '2026-10-01T00:00:00Z', time_out: null,
    in_lat: null, in_lng: null, out_lat: null, out_lng: null, status: 'incomplete', flags: [], rendered_minutes: null,
    corrects_record_id: null, reviewed_by: null, reviewed_at: null, review_note: null,
    created_at: '2026-10-01T00:00:00Z', updated_at: '2026-10-01T00:00:00Z',
  };
  const broken = { ...good, tables: { ...good.tables, holidays: [], attendance_records: [ghostRecord] } };
  assert.strictEqual((await api('POST', '/admin/restore/validate', { backup: broken })).body.valid, true); // looks fine...

  const res = await api('POST', '/admin/restore', { backup: broken, confirmation: 'RESTORE' });
  assert.strictEqual(res.status, 409);
  assert.match(res.body.error, /nothing was changed.*foreign key/);

  // ...but the holidays it had already deleted are all still here.
  assert.deepStrictEqual((await t.db.query('SELECT * FROM holidays ORDER BY id')).rows, holidaysBefore);
  assert.strictEqual(await count('audit_logs', "action = 'restore_failed'"), 1);
});
