// Admin "System status": API, database, table sizes, users, backups, errors.
const express = require('express');
const { pool } = require('../db');
const { authenticate, requireRole, requireSetupComplete } = require('../middleware/auth');
const { recentErrors, MAX_ERRORS } = require('../services/errorLog');
const { currentCounts } = require('../services/backup');

const STARTED_AT = new Date();
const NEON_FREE_STORAGE_BYTES = 1024 ** 3; // 1 GB per project on the free plan (CLAUDE.md)

const router = express.Router();
router.use(authenticate, requireRole('admin'), requireSetupComplete);

router.get('/', async (req, res) => {
  const started = Date.now();
  const { rows: [db] } = await pool.query(
    `SELECT current_setting('server_version') AS version,
            pg_database_size(current_database())::bigint AS size_bytes`,
  );
  const latencyMs = Date.now() - started;

  const { rows: [{ active_users_24h: activeUsers }] } = await pool.query(
    "SELECT count(*)::int AS active_users_24h FROM users WHERE last_login_at > now() - interval '24 hours'",
  );
  const { rows: [lastBackup] } = await pool.query(
    'SELECT type, status, file_name, created_at FROM backup_history ORDER BY created_at DESC LIMIT 1',
  );
  const { rows: [lastSuccess] } = await pool.query(
    "SELECT type, file_name, created_at FROM backup_history WHERE status = 'success' ORDER BY created_at DESC LIMIT 1",
  );
  const memory = process.memoryUsage();

  res.json({
    api: {
      status: 'ok',
      started_at: STARTED_AT.toISOString(),
      uptime_seconds: Math.round(process.uptime()),
      node_version: process.version,
      environment: process.env.NODE_ENV ?? 'not set',
      memory_mb: Math.round(memory.rss / 1024 / 1024),
    },
    database: {
      reachable: true, // if it weren't, this request would already have failed
      latency_ms: latencyMs,
      version: db.version,
      size_bytes: Number(db.size_bytes),
      storage_limit_bytes: NEON_FREE_STORAGE_BYTES,
    },
    tables: await currentCounts(pool),
    active_users_24h: activeUsers,
    last_backup: lastBackup ?? null,
    last_successful_backup: lastSuccess ?? null,
    recent_errors: recentErrors(),
    recent_errors_note: `Last ${MAX_ERRORS} errors since the server started (kept in memory).`,
  });
});

module.exports = router;
