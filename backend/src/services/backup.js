// Manual backup ("Backup now") and restore, as one JSON file.
//
// File format:
// { format: 'internsync-backup', format_version: 1, created_at, created_by,
//   schema_version: '016_....sql', tables: { roles: [...], users: [...], ... } }
//
// NOTE: the file contains personal data and password hashes. Only admins can
// create or restore it, and it is never stored on the server's disk.

const FORMAT = 'internsync-backup';
const FORMAT_VERSION = 1;

// App data, parents before children: restore inserts in this order and
// deletes in the reverse order, so foreign keys are always satisfied.
const DATA_TABLES = [
  'roles', 'users', 'companies', 'holidays', 'student_profiles', 'schedules',
  'attendance_records', 'attendance_proof_photos', 'correction_requests', 'evaluations', 'push_tokens', 'consents',
  'profile_photos', 'mobile_notifications',
];
// History is never deleted, not even by a restore: rows from the file that
// are missing are added back, and everything newer is kept.
const HISTORY_TABLES = ['backup_history', 'audit_logs'];
const ALL_TABLES = [...DATA_TABLES, ...HISTORY_TABLES];
const PRIMARY_KEY_COLUMNS = { attendance_proof_photos: 'attendance_record_id' };
// (These names are fixed constants, never user input, so it's safe to put
// them directly into SQL text.)

async function schemaVersion(db) {
  const { rows } = await db.query('SELECT max(file_name) AS version FROM schema_migrations');
  return rows[0].version;
}

async function currentCounts(db) {
  const { rows } = await db.query(
    `SELECT ${ALL_TABLES.map((t) => `(SELECT count(*)::int FROM ${t}) AS ${t}`).join(', ')}`,
  );
  return rows[0];
}

// Reads every table at the SAME moment (REPEATABLE READ snapshot), so the
// file is consistent even if people keep using the app while it runs.
// `client` must be a dedicated connection (pool.connect()), not the pool.
async function createBackup(client, createdBy) {
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  try {
    const tables = {};
    for (const table of ALL_TABLES) {
      tables[table] = (await client.query(`SELECT * FROM ${table} ORDER BY 1`)).rows;
    }
    const version = await schemaVersion(client);
    await client.query('COMMIT');
    return {
      format: FORMAT,
      format_version: FORMAT_VERSION,
      created_at: new Date().toISOString(),
      created_by: { id: createdBy.id, username: createdBy.username },
      schema_version: version,
      tables,
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  }
}

// Checks an uploaded file before anything is changed.
// Returns { problems: [...messages], summary }. Restore only if problems is empty.
async function validateBackup(db, backup) {
  if (!backup || typeof backup !== 'object' || backup.format !== FORMAT) {
    return { problems: ['This is not an InternSync backup file.'], summary: null };
  }
  const problems = [];
  if (backup.format_version !== FORMAT_VERSION) {
    problems.push(`Unsupported backup format version ${backup.format_version}.`);
  }
  const version = await schemaVersion(db);
  if (backup.schema_version !== version) {
    problems.push(
      `The backup was made with database version "${backup.schema_version}", but the database is now at "${version}". ` +
      'A backup can only be restored into the same database version.',
    );
  }

  // Every table must be there, and every row must have exactly the table's
  // columns (a missing column would silently become NULL).
  const { rows: columnRows } = await db.query(
    `SELECT table_name, column_name FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = ANY($1)`,
    [ALL_TABLES],
  );
  const columns = {};
  for (const { table_name: t, column_name: c } of columnRows) (columns[t] ??= new Set()).add(c);

  for (const table of ALL_TABLES) {
    const rows = backup.tables?.[table];
    if (!Array.isArray(rows)) {
      problems.push(`Table "${table}" is missing from the file.`);
      continue;
    }
    for (const [i, row] of rows.entries()) {
      if (!row || typeof row !== 'object' || Array.isArray(row)) {
        problems.push(`Table "${table}", row ${i + 1} is not valid.`);
        break;
      }
      const unknown = Object.keys(row).filter((key) => !columns[table].has(key));
      const missing = [...columns[table]].filter((col) => !(col in row));
      if (unknown.length || missing.length) {
        problems.push(
          `Table "${table}", row ${i + 1}: ` +
          [unknown.length && `unknown column(s) ${unknown.join(', ')}`, missing.length && `missing column(s) ${missing.join(', ')}`]
            .filter(Boolean).join('; ') + '.',
        );
        break;
      }
    }
  }

  // Never restore a file that would leave nobody able to log in to the console.
  if (problems.length === 0) {
    const adminRole = backup.tables.roles.find((r) => r.name === 'admin');
    const hasAdmin = adminRole && backup.tables.users.some((u) => u.role_id === adminRole.id && u.is_active);
    if (!hasAdmin) problems.push('The backup has no active admin account, so nobody could log in after restoring it.');
  }

  const now = await currentCounts(db);
  const summary = {
    created_at: backup.created_at,
    created_by: backup.created_by,
    schema_version: backup.schema_version,
    tables: ALL_TABLES.map((table) => ({
      table,
      in_backup: Array.isArray(backup.tables?.[table]) ? backup.tables[table].length : null,
      now: now[table],
      mode: HISTORY_TABLES.includes(table) ? 'kept + missing rows added' : 'replaced',
    })),
  };
  return { problems, summary };
}

// Replaces all app data with the file's data. MUST be called inside a
// transaction (withTransaction): if any row fails, everything is rolled back.
async function restoreBackup(db, backup) {
  // Nobody else can read or write these tables until we commit.
  await db.query(`LOCK TABLE ${DATA_TABLES.join(', ')} IN ACCESS EXCLUSIVE MODE`);

  // 1. Remove current app data (children first).
  for (const table of [...DATA_TABLES].reverse()) {
    await db.query(`DELETE FROM ${table}`);
  }

  // 2. Insert the file's rows (parents first). json_populate_recordset turns
  //    the JSON rows into table rows, matching columns by name.
  for (const table of DATA_TABLES) {
    await db.query(
      `INSERT INTO ${table} SELECT * FROM json_populate_recordset(NULL::${table}, $1::json)`,
      [JSON.stringify(backup.tables[table])],
    );
  }

  // 3. History: add back rows that are missing; keep everything else.
  for (const table of HISTORY_TABLES) {
    await db.query(
      `INSERT INTO ${table} SELECT * FROM json_populate_recordset(NULL::${table}, $1::json)
       ON CONFLICT (${PRIMARY_KEY_COLUMNS[table] ?? 'id'}) DO NOTHING`,
      [JSON.stringify(backup.tables[table])],
    );
  }

  // 4. New rows must get ids AFTER the restored ones (student_profiles has no id column).
  for (const table of ALL_TABLES.filter((t) => !['student_profiles', 'profile_photos', 'attendance_proof_photos'].includes(t))) {
    await db.query(
      `SELECT setval(pg_get_serial_sequence('${table}', 'id'), COALESCE((SELECT max(id) FROM ${table}), 0) + 1, false)`,
    );
  }
}

// Row counts of a backup file, for audit logs and messages.
function rowCounts(backup) {
  return Object.fromEntries(ALL_TABLES.map((t) => [t, backup.tables[t].length]));
}

module.exports = { ALL_TABLES, HISTORY_TABLES, currentCounts, createBackup, validateBackup, restoreBackup, rowCounts };
