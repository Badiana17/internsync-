// Date/time helpers. All business dates ("today", work_date, holidays) are
// calendar days in Asia/Manila. The Philippines is always UTC+8 (no daylight
// saving time), so a fixed offset is safe.
const MANILA_TZ = 'Asia/Manila';
const MANILA_OFFSET = '+08:00';

// The Manila calendar date ('YYYY-MM-DD') of a moment.
// Example: 2026-10-26T16:30:00Z is already 00:30 on Oct 27 in Manila → '2026-10-27'.
function manilaDate(moment = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: MANILA_TZ }).format(moment);
}

function addDays(date, days) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

// 'mon', 'tue', ... for a 'YYYY-MM-DD' date (matches the schedules columns).
function dayKey(date) {
  return DAY_KEYS[new Date(`${date}T00:00:00Z`).getUTCDay()];
}

// A Manila wall-clock time on a date, as a real Date.
// time is 'HH:MM' or 'HH:MM:SS' (Postgres returns TIME columns as 'HH:MM:SS').
function manilaDateTime(date, time) {
  const hhmmss = time.length === 5 ? `${time}:00` : time;
  return new Date(`${date}T${hhmmss}${MANILA_OFFSET}`);
}

// e.g. "8:05 AM", for messages shown to users.
function formatManilaTime(moment) {
  return new Date(moment).toLocaleTimeString('en-PH', {
    timeZone: process.env.TZ_DISPLAY || MANILA_TZ,
    hour: 'numeric',
    minute: '2-digit',
  });
}

// '08:00' or '08:00:00' -> "8:00 AM" (a schedule's clock time)
function formatShiftLabel(time) {
  const [h, m] = time.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

// 'YYYY-MM-DD' -> "Mon, Oct 26" (for notification texts)
function formatDateLabel(date) {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-PH', {
    timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric',
  });
}

// True for a real calendar date in 'YYYY-MM-DD' form (rejects 2026-02-30).
function isValidDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

module.exports = {
  manilaDate, addDays, dayKey, manilaDateTime, formatManilaTime, formatShiftLabel, formatDateLabel, isValidDate,
};
