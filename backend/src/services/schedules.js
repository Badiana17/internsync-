// Loading and formatting schedules (shared by the student and coordinator routes).
const WEEK = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

// All schedule versions of a student, oldest first.
async function loadSchedules(db, studentId) {
  const { rows } = await db.query(
    'SELECT * FROM schedules WHERE student_id = $1 ORDER BY effective_from',
    [studentId],
  );
  return rows;
}

// API shape: days as a list (['mon', 'tue', ...]) and times as 'HH:MM'.
function formatSchedule(s) {
  if (!s) return null;
  return {
    id: s.id,
    days: WEEK.filter((d) => s[d]),
    shift_start: s.shift_start.slice(0, 5),
    shift_end: s.shift_end.slice(0, 5),
    crosses_midnight: s.shift_end <= s.shift_start,
    effective_from: s.effective_from,
    effective_to: s.effective_to,
    created_by: s.created_by,
    created_at: s.created_at,
  };
}

module.exports = { WEEK, loadSchedules, formatSchedule };
