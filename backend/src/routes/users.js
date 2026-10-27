// Admin-only user management: create, edit, change role, deactivate/activate,
// reset password, and assign students to a company and coordinator.
// Accounts are never deleted (soft delete with is_active).
const express = require('express');
const { z } = require('zod');
const { pool, withTransaction } = require('../db');
const { authenticate, requireRole, requireSetupComplete } = require('../middleware/auth');
const { parse, validateBody, getId } = require('../middleware/validate');
const { HttpError } = require('../middleware/errors');
const { writeAudit, changedFields } = require('../services/audit');
const { hashPassword, generateTemporaryPassword } = require('../services/passwords');

const ROLES = ['student', 'coordinator', 'admin'];

const router = express.Router();
router.use(authenticate, requireRole('admin'), requireSetupComplete);

// ---------- Validation schemas ----------
// strictObject = unknown fields (e.g. "is_active" or "password_hash") are rejected.

const fullName = z.string().trim().min(1).max(150);
const email = z.string().trim().toLowerCase().email('Invalid email address.').max(254);
const username = z
  .string()
  .trim()
  .min(3)
  .max(50)
  .regex(/^[A-Za-z0-9._-]+$/, 'Username may only use letters, numbers, dot, dash and underscore.');
const optionalId = z.number().int().positive().nullable().optional();

const studentProfileSchema = z.strictObject({
  student_no: z.string().trim().min(1).max(50),
  program: z.string().trim().min(1).max(150),
  required_hours: z.number().int().min(1).max(5000),
  company_id: optionalId,
  coordinator_id: optionalId,
});

const createUserSchema = z
  .strictObject({
    full_name: fullName,
    email,
    username,
    role: z.enum(ROLES),
    student_profile: studentProfileSchema.optional(),
  })
  .refine((d) => d.role !== 'student' || d.student_profile, {
    message: 'Student accounts need student_profile details.',
    path: ['student_profile'],
  })
  .refine((d) => d.role === 'student' || !d.student_profile, {
    message: 'Only students have a student_profile.',
    path: ['student_profile'],
  });

const updateUserSchema = z
  .strictObject({
    full_name: fullName.optional(),
    email: email.optional(),
    username: username.optional(),
    student_profile: studentProfileSchema
      .pick({ student_no: true, program: true, required_hours: true })
      .partial()
      .optional(),
  })
  .refine((d) => Object.keys(d).length > 0, 'Nothing to update.');

const roleSchema = z.strictObject({
  role: z.enum(ROLES),
  student_profile: studentProfileSchema.optional(), // needed when making someone a student
});

const assignmentSchema = z.strictObject({
  company_id: z.number().int().positive().nullable(), // null = unassign
  coordinator_id: z.number().int().positive().nullable(),
});

const listQuerySchema = z.object({
  role: z.enum(ROLES).optional(),
  is_active: z.enum(['true', 'false']).optional(),
  q: z.string().trim().max(100).optional(),
});

// ---------- Helpers ----------

// Everything the admin console may see about a user. Never password_hash.
const USER_SELECT = `
  SELECT u.id, u.full_name, u.email, u.username, r.name AS role, u.is_active,
         u.must_change_password,
         (u.locked_until IS NOT NULL AND u.locked_until > now()) AS is_locked,
         u.last_login_at, u.created_at, u.updated_at,
         CASE WHEN sp.user_id IS NULL THEN NULL ELSE json_build_object(
           'student_no', sp.student_no, 'program', sp.program,
           'required_hours', sp.required_hours,
           'company_id', sp.company_id, 'company_name', c.name,
           'coordinator_id', sp.coordinator_id, 'coordinator_name', co.full_name
         ) END AS student_profile
    FROM users u
    JOIN roles r ON r.id = u.role_id
    LEFT JOIN student_profiles sp ON sp.user_id = u.id
    LEFT JOIN companies c ON c.id = sp.company_id
    LEFT JOIN users co ON co.id = sp.coordinator_id`;

// lock: true = lock the user row until the transaction ends, so two admins
// editing the same user at once can't overwrite each other's audit "old" values.
async function findUser(db, id, { lock = false } = {}) {
  const { rows } = await db.query(`${USER_SELECT} WHERE u.id = $1 ${lock ? 'FOR UPDATE OF u' : ''}`, [id]);
  if (!rows[0]) throw new HttpError(404, 'User not found.');
  return rows[0];
}

// The company must exist, and the coordinator must be an ACTIVE coordinator.
async function checkAssignment(db, { company_id, coordinator_id }) {
  if (company_id != null) {
    const { rowCount } = await db.query('SELECT 1 FROM companies WHERE id = $1', [company_id]);
    if (rowCount === 0) throw new HttpError(400, 'Company not found.');
  }
  if (coordinator_id != null) {
    const { rows } = await db.query(
      `SELECT r.name AS role, u.is_active FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = $1`,
      [coordinator_id],
    );
    if (!rows[0] || rows[0].role !== 'coordinator' || !rows[0].is_active) {
      throw new HttpError(400, 'coordinator_id must be an active coordinator account.');
    }
  }
}

async function insertStudentProfile(db, userId, profile) {
  await checkAssignment(db, profile);
  await db.query(
    `INSERT INTO student_profiles (user_id, student_no, program, required_hours, company_id, coordinator_id)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [userId, profile.student_no, profile.program, profile.required_hours,
      profile.company_id ?? null, profile.coordinator_id ?? null],
  );
}

// ---------- Routes ----------

// GET /admin/users?role=student&is_active=true&q=juan
router.get('/', async (req, res) => {
  const { role, is_active, q } = parse(listQuerySchema, req.query);
  // Build the WHERE clause from placeholders only ($1, $2, ...).
  // The actual values go in `params`, never into the SQL text.
  const conditions = [];
  const params = [];
  if (role) {
    params.push(role);
    conditions.push(`r.name = $${params.length}`);
  }
  if (is_active) {
    params.push(is_active === 'true');
    conditions.push(`u.is_active = $${params.length}`);
  }
  if (q) {
    params.push(`%${q}%`);
    const n = params.length;
    conditions.push(`(u.full_name ILIKE $${n} OR u.email ILIKE $${n} OR u.username ILIKE $${n} OR sp.student_no ILIKE $${n})`);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const { rows } = await pool.query(`${USER_SELECT} ${where} ORDER BY u.full_name`, params);
  res.json({ users: rows });
});

router.get('/:id', async (req, res) => {
  res.json({ user: await findUser(pool, getId(req)) });
});

// Create an account with a random temporary password. The password is shown
// ONCE in this response; the user must change it on first login.
router.post('/', validateBody(createUserSchema), async (req, res) => {
  const { full_name, email, username, role, student_profile } = req.body;
  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword);

  const user = await withTransaction(async (db) => {
    const { rows: [created] } = await db.query(
      `INSERT INTO users (role_id, full_name, email, username, password_hash, must_change_password)
       VALUES ((SELECT id FROM roles WHERE name = $1), $2, $3, $4, $5, true)
       RETURNING id`,
      [role, full_name, email, username, passwordHash],
    );
    if (student_profile) await insertStudentProfile(db, created.id, student_profile);

    await writeAudit(db, req, {
      action: 'user_created',
      module: 'users',
      details: { user_id: created.id, new: { full_name, email, username, role, student_profile } },
    });
    return findUser(db, created.id);
  });

  res.status(201).json({ user, temporary_password: temporaryPassword });
});

// Edit name / email / username, and for students: student_no, program, required_hours.
router.patch('/:id', validateBody(updateUserSchema), async (req, res) => {
  const id = getId(req);
  const { student_profile: profileChanges, ...userChanges } = req.body;

  const user = await withTransaction(async (db) => {
    const before = await findUser(db, id, { lock: true });
    if (profileChanges && !before.student_profile) {
      throw new HttpError(400, 'This user has no student profile.');
    }

    const u = { ...before, ...userChanges };
    await db.query('UPDATE users SET full_name = $2, email = $3, username = $4 WHERE id = $1', [
      id, u.full_name, u.email, u.username,
    ]);
    const diff = changedFields(before, u, ['full_name', 'email', 'username']);

    if (profileChanges) {
      const p = { ...before.student_profile, ...profileChanges };
      await db.query(
        'UPDATE student_profiles SET student_no = $2, program = $3, required_hours = $4 WHERE user_id = $1',
        [id, p.student_no, p.program, p.required_hours],
      );
      const profileDiff = changedFields(before.student_profile, p, ['student_no', 'program', 'required_hours']);
      Object.assign(diff.old, profileDiff.old);
      Object.assign(diff.new, profileDiff.new);
    }

    await writeAudit(db, req, { action: 'user_updated', module: 'users', details: { user_id: id, ...diff } });
    return findUser(db, id);
  });

  res.json({ user });
});

// Change a user's role.
router.put('/:id/role', validateBody(roleSchema), async (req, res) => {
  const id = getId(req);
  const { role, student_profile } = req.body;
  // Stops an admin from accidentally removing their own admin access.
  if (id === req.user.id) throw new HttpError(400, "You can't change your own role.");

  const user = await withTransaction(async (db) => {
    const before = await findUser(db, id, { lock: true });
    if (before.role === role) throw new HttpError(400, `This user is already a ${role}.`);

    if (before.role === 'coordinator') {
      const { rows: [{ n }] } = await db.query(
        'SELECT count(*)::int AS n FROM student_profiles WHERE coordinator_id = $1', [id],
      );
      if (n > 0) {
        throw new HttpError(409, `This coordinator still has ${n} assigned student(s). Reassign them first.`);
      }
    }
    // A former student keeps their old profile (and records); otherwise we need details.
    if (role === 'student' && !before.student_profile) {
      if (!student_profile) {
        throw new HttpError(400, 'student_profile details are required to make this user a student.');
      }
      await insertStudentProfile(db, id, student_profile);
    }

    await db.query('UPDATE users SET role_id = (SELECT id FROM roles WHERE name = $2) WHERE id = $1', [id, role]);
    await writeAudit(db, req, {
      action: 'role_changed',
      module: 'users',
      details: { user_id: id, old: { role: before.role }, new: { role } },
    });
    return findUser(db, id);
  });

  res.json({ user });
});

// Deactivate (soft delete). The user is logged out everywhere immediately.
router.post('/:id/deactivate', async (req, res) => {
  const id = getId(req);
  if (id === req.user.id) throw new HttpError(400, "You can't deactivate your own account.");

  const user = await withTransaction(async (db) => {
    const before = await findUser(db, id, { lock: true });
    if (!before.is_active) throw new HttpError(409, 'This account is already deactivated.');
    await db.query('UPDATE users SET is_active = false, token_version = token_version + 1 WHERE id = $1', [id]);
    await db.query('DELETE FROM push_tokens WHERE user_id = $1', [id]); // no more notifications
    await writeAudit(db, req, {
      action: 'user_deactivated',
      module: 'users',
      details: { user_id: id, username: before.username, old: { is_active: true }, new: { is_active: false } },
    });
    return findUser(db, id);
  });

  res.json({ user });
});

router.post('/:id/activate', async (req, res) => {
  const id = getId(req);

  const user = await withTransaction(async (db) => {
    const before = await findUser(db, id, { lock: true });
    if (before.is_active) throw new HttpError(409, 'This account is already active.');
    await db.query(
      'UPDATE users SET is_active = true, failed_login_attempts = 0, locked_until = NULL WHERE id = $1', [id],
    );
    await writeAudit(db, req, {
      action: 'user_reactivated',
      module: 'users',
      details: { user_id: id, username: before.username, old: { is_active: false }, new: { is_active: true } },
    });
    return findUser(db, id);
  });

  res.json({ user });
});

// Forgot password / locked out: give the user a new temporary password.
// Also unlocks the account and signs out all of the user's sessions.
router.post('/:id/reset-password', async (req, res) => {
  const id = getId(req);
  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword);

  await withTransaction(async (db) => {
    const before = await findUser(db, id, { lock: true });
    await db.query(
      `UPDATE users SET password_hash = $2, must_change_password = true, failed_login_attempts = 0,
              locked_until = NULL, token_version = token_version + 1
        WHERE id = $1`,
      [id, passwordHash],
    );
    await writeAudit(db, req, {
      action: 'password_reset',
      module: 'users',
      details: { user_id: id, username: before.username },
    });
  });

  res.json({ temporary_password: temporaryPassword });
});

// Assign (or unassign with null) a student's company and coordinator.
router.put('/:id/assignment', validateBody(assignmentSchema), async (req, res) => {
  const id = getId(req);
  const { company_id, coordinator_id } = req.body;

  const user = await withTransaction(async (db) => {
    const before = await findUser(db, id, { lock: true });
    if (before.role !== 'student' || !before.student_profile) {
      throw new HttpError(400, 'Only students can be assigned to a company and coordinator.');
    }
    await checkAssignment(db, req.body);
    await db.query('UPDATE student_profiles SET company_id = $2, coordinator_id = $3 WHERE user_id = $1', [
      id, company_id, coordinator_id,
    ]);
    const p = before.student_profile;
    await writeAudit(db, req, {
      action: 'student_assigned',
      module: 'users',
      details: {
        user_id: id,
        old: { company_id: p.company_id, coordinator_id: p.coordinator_id },
        new: { company_id, coordinator_id },
      },
    });
    return findUser(db, id);
  });

  res.json({ user });
});

module.exports = router;
