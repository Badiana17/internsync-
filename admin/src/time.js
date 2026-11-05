// Everything is displayed in Asia/Manila time, whatever the computer's time zone.
const TZ = 'Asia/Manila'

const dateTimeFormat = new Intl.DateTimeFormat('en-PH', {
  timeZone: TZ, year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
})
const timeFormat = new Intl.DateTimeFormat('en-PH', { timeZone: TZ, hour: 'numeric', minute: '2-digit' })
const ymdFormat = new Intl.DateTimeFormat('en-CA', { timeZone: TZ }) // gives YYYY-MM-DD

// ISO timestamp -> "Oct 27, 2026, 3:05 PM"
export function formatDateTime(iso) {
  return iso ? dateTimeFormat.format(new Date(iso)) : '—'
}

export function formatTime(iso) {
  return iso ? timeFormat.format(new Date(iso)) : '—'
}

// 'YYYY-MM-DD' -> "Mon, Oct 26, 2026" (a calendar day, so no time-zone shifting)
export function formatDate(ymd) {
  if (!ymd) return '—'
  return new Date(`${ymd}T00:00:00Z`).toLocaleDateString('en-PH', {
    timeZone: 'UTC', weekday: 'short', year: 'numeric', month: 'short', day: 'numeric',
  })
}

// '08:00' (a schedule's clock time) -> "8:00 AM"
export function formatShift(hhmm) {
  const [h, m] = hhmm.split(':').map(Number)
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}

export function manilaToday() {
  return ymdFormat.format(new Date())
}

// 'login_success' -> 'Login success'
export function humanize(text) {
  const s = String(text ?? '').replaceAll('_', ' ')
  return s.charAt(0).toUpperCase() + s.slice(1)
}
