// Runs every .sql file in db/migrations/ that hasn't been applied yet, in
// filename order (001_, 002_, ...). Applied files are recorded in the
// schema_migrations table, so running `npm run migrate` twice is safe.
//
// Uses the DIRECT (unpooled) Neon connection, as recommended for schema changes.
const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');
const { required } = require('../src/config');

const MIGRATIONS_DIR = path.join(__dirname, 'migrations');

// Applies pending migrations using an already-connected client.
// Exported so the tests can build the same tables in a temporary schema.
async function runMigrations(client, log = console.log) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      file_name  text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `);

  const { rows } = await client.query('SELECT file_name FROM schema_migrations');
  const applied = new Set(rows.map((r) => r.file_name));

  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  let count = 0;
  for (const file of files) {
    if (applied.has(file)) continue;

    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
    // Each migration runs in its own transaction: it either fully applies
    // or does nothing at all.
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (file_name) VALUES ($1)', [file]);
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw new Error(`Migration ${file} failed: ${err.message}`);
    }
    log(`Applied ${file}`);
    count++;
  }

  log(count === 0 ? 'Database is already up to date.' : `Done. Applied ${count} migration(s).`);
  return count;
}

async function main() {
  const client = new Client({
    connectionString: required('DATABASE_URL_UNPOOLED'),
    ssl: { rejectUnauthorized: true },
    connectionTimeoutMillis: 15_000,
  });
  await client.connect();
  try {
    await runMigrations(client);
  } finally {
    await client.end();
  }
}

// Only run when called as a script (npm run migrate), not when imported by tests.
if (require.main === module) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}

module.exports = { runMigrations };
