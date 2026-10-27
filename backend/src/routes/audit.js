// Audit logs for the admin console: READ-ONLY. There is deliberately no route
// to edit or delete a log (and a database trigger blocks it anyway).
const express = require('express');
const { z } = require('zod');
const { pool } = require('../db');
const { authenticate, requireRole, requireSetupComplete } = require('../middleware/auth');
const { parse, dateString } = require('../middleware/validate');
const { addDays, manilaDateTime } = require('../services/time');

const router = express.Router();
router.use(authenticate, requireRole('admin'), requireSetupComplete);

// Filters come from the URL, e.g. ?user_id=3&module=auth&from=2026-10-01&to=2026-10-31&page=2
// from / to are Manila calendar days (inclusive).
const listQuery = z.object({
  user_id: z.coerce.number().int().positive().optional(),
  module: z.string().trim().min(1).max(50).optional(),
  action: z.string().trim().min(1).max(50).optional(),
  from: dateString.optional(),
  to: dateString.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

router.get('/', async (req, res) => {
  const q = parse(listQuery, req.query);

  // Only placeholders go into the SQL text; the values go in `params`.
  const conditions = [];
  const params = [];
  const add = (sql, value) => {
    params.push(value);
    conditions.push(sql.replace('?', `$${params.length}`));
  };
  if (q.user_id) add('a.user_id = ?', q.user_id);
  if (q.module) add('a.module = ?', q.module);
  if (q.action) add('a.action = ?', q.action);
  if (q.from) add('a.created_at >= ?', manilaDateTime(q.from, '00:00'));
  if (q.to) add('a.created_at < ?', manilaDateTime(addDays(q.to, 1), '00:00')); // up to the end of that day
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  const { rows: [{ total }] } = await pool.query(`SELECT count(*)::int AS total FROM audit_logs a ${where}`, params);
  const { rows: logs } = await pool.query(
    `SELECT a.id, a.created_at, a.user_id, u.full_name AS user_name, u.username,
            a.module, a.action, a.details, a.ip_address, a.user_agent
       FROM audit_logs a
       LEFT JOIN users u ON u.id = a.user_id
       ${where}
      ORDER BY a.id DESC
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, q.limit, (q.page - 1) * q.limit],
  );

  res.json({ logs, total, page: q.page, limit: q.limit, pages: Math.max(1, Math.ceil(total / q.limit)) });
});

// The modules and actions that exist, for the filter dropdowns.
router.get('/filters', async (req, res) => {
  const { rows: modules } = await pool.query('SELECT DISTINCT module FROM audit_logs ORDER BY module');
  const { rows: actions } = await pool.query('SELECT DISTINCT action FROM audit_logs ORDER BY action');
  res.json({ modules: modules.map((r) => r.module), actions: actions.map((r) => r.action) });
});

module.exports = router;
