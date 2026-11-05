// Loads what the hours module needs from the database and returns the
// student's progress summary.
const { progressSummary } = require('./hours');
const { loadSchedules } = require('./schedules');
const { manilaDate } = require('./time');

async function loadProgress(db, studentId, today = manilaDate()) {
  const { rows: [profile] } = await db.query(
    'SELECT required_hours FROM student_profiles WHERE user_id = $1',
    [studentId],
  );
  const { rows: records } = await db.query(
    'SELECT work_date, status, time_in, time_out FROM attendance_records WHERE student_id = $1',
    [studentId],
  );
  // Past holidays matter for "behind schedule", future ones for the projection.
  const { rows: holidays } = await db.query('SELECT date FROM holidays');

  return progressSummary({
    requiredHours: profile.required_hours,
    records,
    schedules: await loadSchedules(db, studentId),
    holidays: holidays.map((h) => h.date),
    today,
  });
}

module.exports = { loadProgress };
