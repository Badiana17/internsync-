// Summary numbers for the admin console's dashboard.
const express = require('express');
const { pool } = require('../db');
const { authenticate, requireRole, requireSetupComplete } = require('../middleware/auth');
const { manilaDate } = require('../services/time');

const router = express.Router();
router.use(authenticate, requireRole('admin'), requireSetupComplete);

router.get('/', async (req, res) => {
  const today = manilaDate();

  const { rows: [counts] } = await pool.query(
    `SELECT
       (SELECT count(*)::int FROM users u JOIN roles r ON r.id = u.role_id
         WHERE r.name = 'student' AND u.is_active) AS active_students,
       (SELECT count(*)::int FROM users u JOIN roles r ON r.id = u.role_id
         WHERE r.name = 'coordinator' AND u.is_active) AS active_coordinators,
       (SELECT count(*)::int FROM users u JOIN roles r ON r.id = u.role_id
         WHERE r.name = 'admin' AND u.is_active) AS active_admins,
       (SELECT count(*)::int FROM users WHERE NOT is_active) AS deactivated_users,
       (SELECT count(*)::int FROM users WHERE locked_until > now()) AS locked_users,
       (SELECT count(*)::int FROM users WHERE last_login_at > now() - interval '24 hours') AS active_users_24h,
       (SELECT count(*)::int FROM student_profiles sp JOIN users u ON u.id = sp.user_id
         JOIN roles r ON r.id = u.role_id
         WHERE r.name = 'student' AND u.is_active
           AND (sp.company_id IS NULL OR sp.coordinator_id IS NULL)) AS unassigned_students,
       (SELECT count(*)::int FROM companies) AS companies,
       (SELECT count(*)::int FROM attendance_records
         WHERE time_out IS NULL AND status IN ('approved', 'pending')) AS timed_in_now,
       (SELECT count(DISTINCT student_id)::int FROM attendance_records
         WHERE work_date = $1 AND status <> 'superseded') AS attended_today,
       (SELECT count(*)::int FROM correction_requests WHERE status = 'pending') AS pending_corrections,
       (SELECT count(*)::int FROM attendance_records WHERE status = 'pending') AS flagged_records,
       (SELECT count(*)::int FROM audit_logs
         WHERE action = 'login_failed' AND created_at > now() - interval '24 hours') AS failed_logins_24h`,
    [today],
  );

  const { rows: upcomingHolidays } = await pool.query(
    'SELECT id, date, name FROM holidays WHERE date >= $1 ORDER BY date LIMIT 3',
    [today],
  );
  const { rows: recentActivity } = await pool.query(
    `SELECT a.id, a.created_at, a.module, a.action, a.user_id, u.full_name AS user_name
       FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id
      ORDER BY a.id DESC LIMIT 8`,
  );
  const { rows: [lastBackup] } = await pool.query(
    'SELECT type, status, file_name, created_at FROM backup_history ORDER BY created_at DESC LIMIT 1',
  );

  res.json({
    today,
    counts,
    upcoming_holidays: upcomingHolidays,
    recent_activity: recentActivity,
    last_backup: lastBackup ?? null,
  });
});

module.exports = router;
