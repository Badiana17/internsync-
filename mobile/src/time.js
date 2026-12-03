// All times are shown in Asia/Manila (UTC+8, no daylight saving), even if the
// phone is set to another time zone. We shift the moment by +8 hours and then
// read it with the getUTC... methods, so the phone's own time zone never matters.
const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n) => String(n).padStart(2, '0');
const fullDate = new Intl.DateTimeFormat('en-PH', {
  weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'Asia/Manila',
});

function toManila(moment) {
  return new Date(new Date(moment).getTime() + MANILA_OFFSET_MS);
}

// "8:05 AM" from 8 and 5
function clock(hours, minutes) {
  const suffix = hours < 12 ? 'AM' : 'PM';
  return `${hours % 12 || 12}:${pad(minutes)} ${suffix}`;
}

// ISO timestamp from the API -> "8:05 AM" (Manila)
export function formatTime(iso) {
  if (!iso) return '—';
  const m = toManila(iso);
  return clock(m.getUTCHours(), m.getUTCMinutes());
}

// 'YYYY-MM-DD' -> "Mon, Oct 26, 2026"
export function formatDate(ymd, { year = true } = {}) {
  if (!ymd) return '—';
  const d = new Date(`${ymd}T00:00:00Z`);
  const text = `${DAYS[d.getUTCDay()]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
  return year ? `${text}, ${d.getUTCFullYear()}` : text;
}

export function formatFullDate(ymd) {
  return fullDate.format(new Date(`${ymd}T00:00:00+08:00`));
}

export function manilaGreeting(moment = Date.now()) {
  const hour = toManila(moment).getUTCHours();
  if (hour >= 5 && hour < 12) return 'Good morning';
  if (hour >= 12 && hour < 18) return 'Good afternoon';
  return 'Good evening';
}

// ISO timestamp -> "Oct 26, 8:05 PM" (Manila)
export function formatDateTime(iso, { year = false } = {}) {
  if (!iso) return '—';
  const m = toManila(iso);
  const date = `${MONTHS[m.getUTCMonth()]} ${m.getUTCDate()}${year ? `, ${m.getUTCFullYear()}` : ''}`;
  return `${date}, ${clock(m.getUTCHours(), m.getUTCMinutes())}`;
}

// "08:00" (from a schedule) -> "8:00 AM"
export function formatShiftTime(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return clock(h, m);
}

// Today's date in Manila as 'YYYY-MM-DD'
export function manilaToday() {
  return toManila(Date.now()).toISOString().slice(0, 10);
}

export function addDays(ymd, days) {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// ['mon','tue','wed','thu','fri'] -> "Mon–Fri"
const WEEK = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
export function formatDays(days) {
  const key = days.join(',');
  if (key === 'mon,tue,wed,thu,fri') return 'Mon–Fri';
  if (key === 'mon,tue,wed,thu,fri,sat') return 'Mon–Sat';
  if (key === WEEK.join(',')) return 'Every day';
  return days.map((d) => d[0].toUpperCase() + d.slice(1)).join(', ');
}

// 119.4333 -> "119.43"
export function formatHours(hours) {
  return Number(hours ?? 0).toFixed(2);
}

// --- Date pickers work with the phone's local time. These helpers convert
// --- between a picker's Date and the plain strings the API uses.

// Picker Date -> 'YYYY-MM-DD' (the calendar day the user picked)
export function pickerToYmd(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// Picker Date -> 'HH:MM' (the clock time the user picked)
export function pickerToHhmm(date) {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

// 'YYYY-MM-DD' (+ optional 'HH:MM') -> a picker Date showing that day/time
export function ymdToPicker(ymd, hhmm = '08:00') {
  const [y, mo, d] = ymd.split('-').map(Number);
  const [h, mi] = hhmm.split(':').map(Number);
  return new Date(y, mo - 1, d, h, mi);
}

// ISO timestamp -> a picker Date showing the same Manila day and clock time
export function isoToPicker(iso) {
  const m = toManila(iso);
  return new Date(m.getUTCFullYear(), m.getUTCMonth(), m.getUTCDate(), m.getUTCHours(), m.getUTCMinutes());
}
