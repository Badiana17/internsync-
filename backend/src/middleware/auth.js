const jwt = require('jsonwebtoken');
const { required } = require('../config');
const { pool } = require('../db');
const { writeAudit } = require('../services/audit');
const { CONSENT_VERSION } = require('../services/consent');

const JWT_SECRET = required('JWT_SECRET');
if (JWT_SECRET.length < 32) {
  console.error('JWT_SECRET must be at least 32 characters long.');
  process.exit(1);
}

const TOKEN_TTL_SECONDS = 8 * 60 * 60; // tokens expire after 8 hours

// The token only holds the user id (sub) and token_version (tv).
// Role, active status, etc. are always read fresh from the database.
function signToken(user) {
  return jwt.sign({ tv: user.token_version }, JWT_SECRET, {
    subject: String(user.id),
    expiresIn: TOKEN_TTL_SECONDS,
    algorithm: 'HS256',
  });
}

const SESSION_EXPIRED = { error: 'Your session has expired. Please log in again.', code: 'SESSION_EXPIRED' };

// Requires "Authorization: Bearer <token>". Loads the user from the database
// on every request, so a deactivation or logout takes effect immediately.
async function authenticate(req, res, next) {
  const [scheme, token] = (req.get('authorization') || '').split(' ');
  if (scheme !== 'Bearer' || !token) {
    return res.status(401).json({ error: 'Please log in.', code: 'AUTH_REQUIRED' });
  }

  let payload;
  try {
    payload = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
  } catch {
    return res.status(401).json(SESSION_EXPIRED); // expired, tampered, or garbage
  }

  const { rows } = await pool.query(
    `SELECT u.id, u.full_name, u.username, u.email, u.is_active, u.must_change_password,
            u.token_version, r.name AS role,
            EXISTS (SELECT 1 FROM consents c
                    WHERE c.user_id = u.id AND c.consent_version = $2) AS has_consent
       FROM users u JOIN roles r ON r.id = u.role_id
      WHERE u.id = $1`,
    [Number(payload.sub), CONSENT_VERSION],
  );
  const user = rows[0];
  // token_version changes on logout / password change / deactivation.
  if (!user || !user.is_active || user.token_version !== payload.tv) {
    return res.status(401).json(SESSION_EXPIRED);
  }

  req.user = user;
  next();
}

// Allows only the given roles, e.g. requireRole('admin'). Everyone else gets
// 403, and the attempt is written to the audit log.
function requireRole(...roles) {
  return async (req, res, next) => {
    if (roles.includes(req.user.role)) return next();
    await writeAudit(pool, req, {
      action: 'access_denied',
      module: 'auth',
      details: { method: req.method, path: req.originalUrl, role: req.user.role },
    });
    res.status(403).json({ error: 'You do not have permission to do this.', code: 'FORBIDDEN' });
  };
}

// Until the user has replaced their temporary password and agreed to the
// privacy notice, only /auth/* and /consent work.
function requireSetupComplete(req, res, next) {
  if (req.user.must_change_password) {
    return res.status(403).json({ error: 'Please change your temporary password first.', code: 'PASSWORD_CHANGE_REQUIRED' });
  }
  if (!req.user.has_consent) {
    return res.status(403).json({ error: 'Please read and agree to the data privacy notice first.', code: 'CONSENT_REQUIRED' });
  }
  next();
}

module.exports = { TOKEN_TTL_SECONDS, signToken, authenticate, requireRole, requireSetupComplete };
