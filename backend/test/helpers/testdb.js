// Test helper: gives each test FILE its own fresh copy of all tables inside a
// temporary PostgreSQL schema (test_<random>), so tests never touch real data.
// The schema is dropped again when that file's tests finish.
const crypto = require('node:crypto');
const { once } = require('node:events');
const { Client } = require('pg');
require('../../src/config'); // loads backend/.env
const { runMigrations } = require('../../db/migrate');

const hasDatabase = Boolean(process.env.DATABASE_URL_UNPOOLED);
const TEST_PASSWORD = 'Correct-Horse-1';
process.env.JOB_SECRET ||= 'test-job-secret-that-is-long-enough';

async function setupTestDatabase() {
  const schema = `test_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const db = new Client({ connectionString: process.env.DATABASE_URL_UNPOOLED, ssl: { rejectUnauthorized: true } });
  await db.connect();
  // Safe to put in the SQL text: the name is generated above, not user input.
  await db.query(`CREATE SCHEMA ${schema}`);
  await db.query(`SET search_path TO ${schema}`);
  await runMigrations(db, () => {});

  // Point the app's pool (src/db.js) at the test schema. This must happen
  // BEFORE src/db.js is loaded for the first time, which is why the app is
  // required here and not at the top of the file.
  const url = new URL(process.env.DATABASE_URL_UNPOOLED);
  url.searchParams.set('options', `-c search_path=${schema}`);
  process.env.DATABASE_URL = url.toString();

  const { createApp } = require('../../src/app');
  const { pool, checkDatabase } = require('../../src/db');
  const { signToken } = require('../../src/middleware/auth');
  const { hashPassword } = require('../../src/services/passwords');
  const { CONSENT_VERSION } = require('../../src/services/consent');

  const server = createApp({ checkDatabase }).listen(0);
  await once(server, 'listening');
  const baseUrl = `http://localhost:${server.address().port}`;

  // Sends a JSON request to the test server. Returns { status, body }.
  async function request(method, path, { body, token } = {}) {
    const headers = { 'content-type': 'application/json' };
    if (token) headers.authorization = `Bearer ${token}`;
    const res = await fetch(baseUrl + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  }

  const login = (username, password) => request('POST', '/auth/login', { body: { username, password } });

  // A login token without calling /auth/login (keeps tests under the login rate limit).
  const tokenFor = (user) => signToken({ id: user.id, token_version: 0 });

  // Inserts a user directly into the database (with a student profile if role = student).
  let counter = 0;
  async function createUser({
    username,
    role = 'student',
    password = TEST_PASSWORD,
    mustChangePassword = false,
    consent = true,
    isActive = true,
  }) {
    const { rows: [user] } = await db.query(
      `INSERT INTO users (role_id, full_name, email, username, password_hash, must_change_password, is_active)
       VALUES ((SELECT id FROM roles WHERE name = $1), $2, $3, $2, $4, $5, $6)
       RETURNING id, username`,
      [role, username, `${username}@example.test`, await hashPassword(password), mustChangePassword, isActive],
    );
    if (role === 'student') {
      await db.query(
        `INSERT INTO student_profiles (user_id, student_no, program, required_hours)
         VALUES ($1, $2, 'BS Information Technology', 486)`,
        [user.id, `TEST-${++counter}-${user.id}`],
      );
    }
    if (consent) {
      await db.query('INSERT INTO consents (user_id, consent_version) VALUES ($1, $2)', [user.id, CONSENT_VERSION]);
    }
    return user;
  }

  async function teardown() {
    server.close();
    await pool.end();
    await db.query(`DROP SCHEMA ${schema} CASCADE`); // only the temporary test schema
    await db.end();
  }

  return { db, baseUrl, request, login, tokenFor, createUser, teardown };
}

module.exports = { hasDatabase, TEST_PASSWORD, setupTestDatabase };
