const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const { rateLimit } = require('express-rate-limit');
const { required } = require('./config');
const { notFound, errorHandler } = require('./middleware/errors');
const authRoutes = require('./routes/auth');
const consentRoutes = require('./routes/consent');
const userRoutes = require('./routes/users');
const companyRoutes = require('./routes/companies');
const attendanceRoutes = require('./routes/attendance');
const meRoutes = require('./routes/me');
const studentRoutes = require('./routes/students');
const evaluationRoutes = require('./routes/evaluations');
const holidayRoutes = require('./routes/holidays');
const jobRoutes = require('./routes/jobs');
const reviewRoutes = require('./routes/review');
const reportRoutes = require('./routes/reports');
const auditRoutes = require('./routes/audit');
const dashboardRoutes = require('./routes/dashboard');
const systemRoutes = require('./routes/system');
const { backupsRouter, restoreRouter } = require('./routes/backups');
const pushTokenRoutes = require('./routes/pushTokens');
const mobileAccountRoutes = require('./routes/mobileAccount');

// Builds the Express app. checkDatabase is passed in so tests can use a fake
// one without connecting to Neon.
function createApp({ checkDatabase }) {
  const app = express();

  // On Render, requests pass through one proxy. Trusting it makes req.ip the
  // real client IP (for rate limits and audit logs). Locally there is no proxy.
  if (process.env.NODE_ENV === 'production') app.set('trust proxy', 1);

  app.use(helmet()); // secure HTTP headers
  // Only the admin website may call the API from a browser. (The mobile app
  // isn't a browser, so CORS doesn't apply to it.)
  app.use(cors({ origin: required('ADMIN_ORIGIN') }));
  // A restore uploads a whole backup file, so that route accepts bigger bodies.
  // (It must come before the normal 100 kb limit below.)
  app.use('/admin/restore', express.json({ limit: '20mb' }));
  app.use(express.json({ limit: '100kb' }));

  // Public health check, used by the uptime monitor (keeps Render awake).
  // Returns 503 when the database is unreachable so monitors flag it.
  // It's above the rate limiters so frequent monitor pings are never blocked.
  app.get('/health', async (req, res) => {
    const dbOk = await checkDatabase();
    res.status(dbOk ? 200 : 503).json({
      status: dbOk ? 'ok' : 'degraded',
      uptime_seconds: Math.round(process.uptime()),
      database: dbOk ? 'reachable' : 'unreachable',
      timestamp: new Date().toISOString(),
    });
  });

  // Rate limits per IP address. The login limit is on top of the per-account
  // lockout: lockout stops guessing ONE account's password, this stops one
  // device from trying many accounts.
  const limitMessage = { error: 'Too many requests. Please wait a few minutes and try again.' };
  app.use(rateLimit({ windowMs: 15 * 60 * 1000, limit: 600, standardHeaders: 'draft-8', legacyHeaders: false, message: limitMessage }));
  app.use(['/auth/login', '/auth/change-password'],
    rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false, message: limitMessage }));

  app.use('/auth', authRoutes);
  app.use('/consent', consentRoutes);
  app.use('/admin/users', userRoutes);
  app.use('/admin/companies', companyRoutes);
  app.use('/admin/holidays', holidayRoutes.adminRouter);
  app.use('/admin/audit-logs', auditRoutes);
  app.use('/admin/dashboard', dashboardRoutes);
  app.use('/admin/system', systemRoutes);
  app.use('/admin/backups', backupsRouter);
  app.use('/admin/restore', restoreRouter);
  app.use('/holidays', holidayRoutes.publicRouter);
  app.use('/attendance', attendanceRoutes);
  app.use('/me', meRoutes);
  app.use('/students/:id/evaluation', evaluationRoutes);
  app.use('/students', studentRoutes);
  app.use('/review', reviewRoutes);
  app.use('/reports', reportRoutes);
  app.use('/push-tokens', pushTokenRoutes);
  app.use('/mobile-account', mobileAccountRoutes);
  app.use('/jobs', jobRoutes);

  app.use(notFound);
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
