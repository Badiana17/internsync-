// Push messages that tell a coordinator about their students' attendance:
// - a time-in/out that is late or needs review (outside the area, no GPS,
//   not a scheduled day), sent right away;
// - students who haven't timed in yet, sent together with the students'
//   own "Don't forget to time in" reminder.
// Pure functions (no database), so the wording is easy to test.
const { formatManilaTime, formatShiftLabel } = require('./time');

// Flags worth telling the coordinator about, in the order they're listed.
const ALERT_FLAGS = {
  late: 'late',
  outside_geofence: 'outside the company area',
  no_location: 'without GPS',
  unscheduled: 'on a non-scheduled day',
};

const formatDistance = (m) => (m < 1000 ? `${m} m` : `${(m / 1000).toFixed(1)} km`);

// action: 'in' | 'out'. flags: the flags that are NEW with this punch.
// Returns the message, or null when there's nothing worth a notification.
function punchAlert({ studentId, studentName, action, time, flags, status, schedule, distanceM }) {
  const reasons = Object.keys(ALERT_FLAGS).filter((f) => flags.includes(f));
  if (!reasons.length) return null;

  const needsReview = status === 'pending';
  const details = [formatManilaTime(time)];
  if (reasons.includes('late') && schedule) details[0] += ` (shift ${formatShiftLabel(schedule.shift_start)})`;
  if (reasons.includes('outside_geofence') && distanceM != null) details.push(`${formatDistance(distanceM)} from the company`);
  if (needsReview) details.push('Please review it in Approvals.');

  return {
    title: `${studentName} timed ${action} ${reasons.map((f) => ALERT_FLAGS[f]).join(' and ')}`,
    body: details.join(' · '),
    data: { url: needsReview ? '/coordinator/approvals' : `/coordinator/students/${studentId}` },
  };
}

// students: [{ name, shiftStart: 'HH:MM:SS' }] who got a time-in reminder just now.
function notTimedInAlert(students) {
  if (!students.length) return null;
  const list = students.map((s) => `${s.name} (shift ${formatShiftLabel(s.shiftStart)})`).join(', ');
  return {
    title: students.length === 1 ? `${students[0].name} hasn't timed in yet` : `${students.length} students haven't timed in yet`,
    body: `${list}. They were reminded to time in.`,
    data: { url: '/coordinator' },
  };
}

module.exports = { ALERT_FLAGS, punchAlert, notTimedInAlert };
