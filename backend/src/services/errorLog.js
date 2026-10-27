// The last 50 server errors, for the admin "System status" page.
//
// Why in memory (a "ring buffer") and not in a database table?
// - Many server errors happen BECAUSE the database is down; those could
//   never be saved to a table, but they can always be kept in memory.
// - No extra writes or storage on the Neon free tier (1 GB).
// - Trade-off: the list starts empty after every restart, and Render's free
//   plan restarts the server when it wakes up from sleep. The full history
//   is still in Render's log viewer, because every error is also printed with
//   console.error.
const MAX_ERRORS = 50;
const errors = [];

function recordError({ method = '-', path = '-', status = 500, message }) {
  errors.unshift({ time: new Date().toISOString(), method, path, status, message });
  if (errors.length > MAX_ERRORS) errors.length = MAX_ERRORS; // drop the oldest
}

function recentErrors() {
  return [...errors];
}

module.exports = { MAX_ERRORS, recordError, recentErrors };
