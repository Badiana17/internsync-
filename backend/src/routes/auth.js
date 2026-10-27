const express = require('express');
const { z } = require('zod');
const { pool, withTransaction } = require('../db');
const { TOKEN_TTL_SECONDS, signToken, authenticate } = require('../middleware/auth');
const { validateBody } = require('../middleware/validate');
const { HttpError } = require('../middleware/errors');
const { writeAudit } = require('../services/audit');
const { CONSENT_VERSION } = require('../services/consent');
const { formatManilaTime } = require('../services/time');
const {
  newPasswordSchema,
  hashPassword,
  verifyPassword,
  verifyAgainstDummy,
} = require('../services/passwords');

const MAX_FAILED_ATTEMPTS = 5;
const LOCK_MINUTES = 15;
// Same message for "no such user" and "wrong password", so attackers can't
// find out which usernames exist.
const INVALID_LOGIN = 'Invalid username or password.';

const router = express.Router();

const loginSchema = z.strictObject({
  username: z.string().trim().min(1).max(254), // username OR email
  password: z.string().min(1).max(200),
  // The admin console sends portal: 'admin' so non-admins are rejected at login.
  portal: z.enum(['mobile', 'admin']).optional(),
});

const changePasswordSchema = z.strictObject({
  current_password: z.string().min(1).max(200),
  new_password: newPasswordSchema,
});

// What the apps are allowed to know about the logged-in user.
function publicUser(user) {
  return {
    id: user.id,
    full_name: user.full_name,
    username: user.username,
    email: user.email,
    role: user.role,
    must_change_password: user.must_change_password,
    needs_consent: !user.has_consent,
  };
}

// 423 Locked, with the unlock time shown in Manila time.
function lockedError(lockedUntil) {
  return new HttpError(423, `Too many failed login attempts. This account is locked until ${formatManilaTime(lockedUntil)}.`, {
    code: 'ACCOUNT_LOCKED',
    locked_until: lockedUntil,
  });
}

router.post('/login', validateBody(loginSchema), async (req, res) => {
  const { username, password, portal } = req.body;

  const { rows } = await pool.query(
    `SELECT u.id, u.full_name, u.username, u.email, u.password_hash, u.is_active,
            u.must_change_password, u.locked_until,
            (u.locked_until IS NOT NULL AND u.locked_until > now()) AS is_locked,
            r.name AS role,
            EXISTS (SELECT 1 FROM consents c
                    WHERE c.user_id = u.id AND c.consent_version = $2) AS has_consent
       FROM users u JOIN roles r ON r.id = u.role_id
      WHERE lower(u.username) = lower($1) OR lower(u.email) = lower($1)`,
    [username, CONSENT_VERSION],
  );
  const user = rows[0];
  const audit = (action, details, userId = user?.id) =>
    writeAudit(pool, req, { userId, action, module: 'auth', details: { username, ...details } });

  // 1. Unknown username/email
  if (!user) {
    await verifyAgainstDummy(password);
    await audit('login_failed', { reason: 'unknown_user' }, null);
    throw new HttpError(401, INVALID_LOGIN);
  }

  // 2. Locked: reject even if the password is correct
  if (user.is_locked) {
    await audit('login_failed', { reason: 'account_locked' });
    throw lockedError(user.locked_until);
  }

  // 3. Wrong password: count it. On the 5th failure, lock for 15 minutes and
  //    reset the counter. Done in ONE UPDATE so two requests at the same time
  //    can't both "miss" the count. (SET expressions all see the OLD values.)
  if (!(await verifyPassword(password, user.password_hash))) {
    const { rows: [after] } = await pool.query(
      `UPDATE users SET
         failed_login_attempts = CASE WHEN failed_login_attempts + 1 >= $2 THEN 0
                                      ELSE failed_login_attempts + 1 END,
         locked_until = CASE WHEN failed_login_attempts + 1 >= $2
                             THEN now() + make_interval(mins => $3) ELSE NULL END
       WHERE id = $1
       RETURNING failed_login_attempts, locked_until`,
      [user.id, MAX_FAILED_ATTEMPTS, LOCK_MINUTES],
    );

    if (after.locked_until) {
      await audit('login_failed', { reason: 'wrong_password', failed_attempts: MAX_FAILED_ATTEMPTS });
      await audit('account_locked', { lock_minutes: LOCK_MINUTES });
      throw lockedError(after.locked_until);
    }
    await audit('login_failed', { reason: 'wrong_password', failed_attempts: after.failed_login_attempts });
    throw new HttpError(401, INVALID_LOGIN);
  }

  // 4. Correct password, but the account was deactivated by the admin.
  //    (Checked after the password so strangers can't probe for deactivated accounts.)
  if (!user.is_active) {
    await audit('login_failed', { reason: 'account_deactivated' });
    throw new HttpError(403, 'This account has been deactivated. Please contact the administrator.', {
      code: 'ACCOUNT_DEACTIVATED',
    });
  }

  // 5. Only admins may log in to the admin console.
  if (portal === 'admin' && user.role !== 'admin') {
    await audit('login_denied', { reason: 'not_admin', portal });
    throw new HttpError(403, 'Access denied.', { code: 'ADMIN_ONLY' });
  }

  // Success: clear failed attempts and record the login time.
  const { rows: [fresh] } = await pool.query(
    `UPDATE users SET failed_login_attempts = 0, locked_until = NULL, last_login_at = now()
      WHERE id = $1 RETURNING token_version`,
    [user.id],
  );
  await audit('login_success', { portal: portal ?? null });

  res.json({
    token: signToken({ id: user.id, token_version: fresh.token_version }),
    expires_in: TOKEN_TTL_SECONDS,
    user: publicUser(user),
  });
});

router.get('/me', authenticate, (req, res) => {
  res.json({ user: publicUser(req.user) });
});

// Logout: bump token_version so this token (and the user's other sessions)
// stop working right away, instead of staying valid until they expire.
router.post('/logout', authenticate, async (req, res) => {
  await withTransaction(async (db) => {
    await db.query('UPDATE users SET token_version = token_version + 1 WHERE id = $1', [req.user.id]);
    // Logged-out phones must not keep receiving this user's notifications.
    await db.query('DELETE FROM push_tokens WHERE user_id = $1', [req.user.id]);
    await writeAudit(db, req, { action: 'logout', module: 'auth' });
  });
  res.json({ message: 'Logged out.' });
});

// Change password. Required on first login (must_change_password = true).
router.post('/change-password', authenticate, validateBody(changePasswordSchema), async (req, res) => {
  const { current_password, new_password } = req.body;
  const { rows: [row] } = await pool.query('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);

  if (!(await verifyPassword(current_password, row.password_hash))) {
    await writeAudit(pool, req, { action: 'password_change_failed', module: 'auth', details: { reason: 'wrong_current_password' } });
    // 400, not 401: a 401 would make the app think the session expired.
    throw new HttpError(400, 'Your current password is incorrect.');
  }
  if (await verifyPassword(new_password, row.password_hash)) {
    throw new HttpError(400, 'New password must be different from the current one.');
  }

  const newHash = await hashPassword(new_password);
  const tokenVersion = await withTransaction(async (db) => {
    // token_version + 1 signs out other devices that used the old password.
    const { rows: [updated] } = await db.query(
      `UPDATE users SET password_hash = $2, must_change_password = false,
              token_version = token_version + 1
        WHERE id = $1 RETURNING token_version`,
      [req.user.id, newHash],
    );
    await writeAudit(db, req, {
      action: 'password_changed',
      module: 'auth',
      details: { forced: req.user.must_change_password },
    });
    return updated.token_version;
  });

  // Give this device a fresh token so the user stays logged in here.
  res.json({
    message: 'Password changed.',
    token: signToken({ id: req.user.id, token_version: tokenVersion }),
    expires_in: TOKEN_TTL_SECONDS,
    user: publicUser({ ...req.user, must_change_password: false }),
  });
});

module.exports = router;
