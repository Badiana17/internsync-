const { Pool, types } = require('pg');
const { required } = require('./config');
const { recordError } = require('./services/errorLog');

// By default pg turns DATE columns (e.g. work_date) into JS Date objects at
// local midnight, which shifts the day when the server runs in UTC.
// Keep them as plain 'YYYY-MM-DD' strings instead. (1082 = DATE type id)
types.setTypeParser(1082, (value) => value);

// One shared pool for the whole app, using Neon's POOLED connection string.
const pool = new Pool({
  connectionString: required('DATABASE_URL'),
  // Always use SSL and verify Neon's certificate, even if the URL has no sslmode.
  ssl: { rejectUnauthorized: true },
  max: 10,
  idleTimeoutMillis: 30_000,
  // Neon's free compute sleeps after 5 minutes idle, so the first connection
  // can take a few seconds. Wait up to 10s before giving up.
  connectionTimeoutMillis: 10_000,
});

// Neon closes idle connections when the compute suspends. Without this
// handler, that error would crash the whole server.
pool.on('error', (err) => {
  console.error('Idle database client error:', err.message);
  recordError({ path: 'database connection', message: err.message });
});

// Returns true if the database answers a simple query.
async function checkDatabase() {
  try {
    await pool.query('SELECT 1');
    return true;
  } catch (err) {
    console.error('Database check failed:', err.message);
    recordError({ path: 'database check', status: 503, message: err.message });
    return false;
  }
}

// Runs fn(client) inside BEGIN ... COMMIT. If anything throws, the whole
// transaction is rolled back, so a change and its audit log are saved together
// or not at all.
async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { pool, checkDatabase, withTransaction };
