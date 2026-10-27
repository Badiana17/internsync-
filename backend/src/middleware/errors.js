// An error with an HTTP status that is safe to show to the client.
// `extra` adds fields to the JSON response, e.g. { code: 'ACCOUNT_LOCKED' }.
const { recordError } = require('../services/errorLog');

class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

// Friendly messages for UNIQUE constraint violations, by constraint name.
const UNIQUE_MESSAGES = {
  users_email_unique: 'That email is already used by another account.',
  users_username_unique: 'That username is already taken.',
  student_profiles_student_no_key: 'That student number is already used.',
  attendance_one_open_time_in: 'You already have an open time-in. Please time out first.',
  schedules_one_current_per_student: 'Someone else just changed this schedule. Please reload and try again.',
  holidays_date_key: 'There is already a holiday on that date.',
  correction_one_pending_per_record: 'You already have a pending correction for this record.',
  correction_one_pending_per_day: 'You already have a pending correction for this day.',
};

function notFound(req, res) {
  res.status(404).json({ error: 'Not found.' });
}

// Express recognizes an error handler by its 4 arguments, so `next` must stay
// even though it's unused.
function errorHandler(err, req, res, next) {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message, ...err.extra });
  }
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Request body is not valid JSON.' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request body is too large.' });
  }
  if (err.code === '23505' && UNIQUE_MESSAGES[err.constraint]) {
    return res.status(409).json({ error: UNIQUE_MESSAGES[err.constraint] });
  }

  // Anything else is a bug or an outage: full details go to the server log
  // only, the client gets a generic message. (We never log req.body, since
  // it may contain passwords.)
  console.error(`[${new Date().toISOString()}] ${req.method} ${req.originalUrl} failed:`, err);
  // For the admin "System status" page. The query string is left out (it may contain search text).
  recordError({ method: req.method, path: req.originalUrl.split('?')[0], status: 500, message: err.message });
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
}

module.exports = { HttpError, notFound, errorHandler };
