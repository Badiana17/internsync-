// Admin-only: backup history, "Backup now", and restore.
//
// Restore flow (CLAUDE.md): upload file -> validate -> show summary ->
// admin types RESTORE -> restore in ONE transaction -> audit log.
const express = require('express');
const { pool, withTransaction } = require('../db');
const { authenticate, requireRole, requireSetupComplete } = require('../middleware/auth');
const { HttpError } = require('../middleware/errors');
const { writeAudit } = require('../services/audit');
const { manilaDate, manilaDateTime } = require('../services/time');
const { createBackup, validateBackup, restoreBackup, rowCounts } = require('../services/backup');

const CONFIRMATION_WORD = 'RESTORE';

const backupsRouter = express.Router();
const restoreRouter = express.Router();
for (const r of [backupsRouter, restoreRouter]) r.use(authenticate, requireRole('admin'), requireSetupComplete);

// GET /admin/backups: latest 50 backups (manual + automated).
backupsRouter.get('/', async (req, res) => {
  const { rows } = await pool.query(
    `SELECT b.id, b.type, b.status, b.file_name, b.size_bytes::int AS size_bytes, b.created_at, b.notes,
            b.triggered_by, u.full_name AS triggered_by_name
       FROM backup_history b LEFT JOIN users u ON u.id = b.triggered_by
      ORDER BY b.created_at DESC LIMIT 50`,
  );
  res.json({ backups: rows });
});

// "internsync-backup-2026-10-27_1545.json" (Manila time)
function backupFileName() {
  const now = new Date();
  const today = manilaDate(now);
  const minutesIntoDay = Math.floor((now - manilaDateTime(today, '00:00')) / 60_000);
  const hhmm = `${String(Math.floor(minutesIntoDay / 60)).padStart(2, '0')}${String(minutesIntoDay % 60).padStart(2, '0')}`;
  return `internsync-backup-${today}_${hhmm}.json`;
}

// POST /admin/backups: "Backup now". Returns the whole backup; the admin
// console saves it as a file. Nothing is written to the server's disk.
backupsRouter.post('/', async (req, res) => {
  const fileName = backupFileName();
  let backup;
  const client = await pool.connect();
  try {
    backup = await createBackup(client, req.user);
  } catch (err) {
    await pool.query(
      `INSERT INTO backup_history (type, status, file_name, triggered_by, notes) VALUES ('manual', 'failed', $1, $2, $3)`,
      [fileName, req.user.id, err.message],
    );
    await writeAudit(pool, req, { action: 'backup_failed', module: 'backup', details: { file_name: fileName, error: err.message } });
    throw err;
  } finally {
    client.release();
  }

  // The console saves exactly this text, so this is the real file size.
  const sizeBytes = Buffer.byteLength(JSON.stringify(backup, null, 2));
  await withTransaction(async (db) => {
    await db.query(
      `INSERT INTO backup_history (type, status, file_name, size_bytes, triggered_by)
       VALUES ('manual', 'success', $1, $2, $3)`,
      [fileName, sizeBytes, req.user.id],
    );
    await writeAudit(db, req, {
      action: 'backup_created',
      module: 'backup',
      details: { file_name: fileName, size_bytes: sizeBytes, rows: rowCounts(backup) },
    });
  });

  res.json({ file_name: fileName, size_bytes: sizeBytes, backup });
});

// POST /admin/restore/validate  { backup }  -> problems + summary. Changes nothing.
restoreRouter.post('/validate', async (req, res) => {
  const { problems, summary } = await validateBackup(pool, req.body?.backup);
  res.json({ valid: problems.length === 0, problems, summary, confirmation_word: CONFIRMATION_WORD });
});

// POST /admin/restore  { backup, confirmation: "RESTORE" }
restoreRouter.post('/', async (req, res) => {
  const { backup, confirmation } = req.body ?? {};
  if (confirmation !== CONFIRMATION_WORD) {
    throw new HttpError(400, `Type ${CONFIRMATION_WORD} to confirm the restore.`);
  }
  const { problems } = await validateBackup(pool, backup);
  if (problems.length) throw new HttpError(400, 'The backup file is not valid.', { problems });

  const about = { backup_created_at: backup.created_at, backup_created_by: backup.created_by, schema_version: backup.schema_version };
  try {
    await withTransaction(async (db) => {
      await restoreBackup(db, backup);
      // Same transaction: if this log can't be written, nothing is restored.
      await writeAudit(db, req, { action: 'restore_completed', module: 'backup', details: { ...about, rows: rowCounts(backup) } });
    });
  } catch (err) {
    // Everything was rolled back. Record the failure separately (outside the transaction).
    console.error('Restore failed:', err);
    await writeAudit(pool, req, { action: 'restore_failed', module: 'backup', details: { ...about, error: err.message } });
    throw new HttpError(409, `Restore failed, so nothing was changed. Reason: ${err.message}`);
  }

  res.json({ message: 'Restore complete.', restored_rows: rowCounts(backup) });
});

module.exports = { backupsRouter, restoreRouter };
