import { Link } from 'react-router'
import { api } from '../api'
import { useLoad } from '../useLoad'
import { formatDate, formatDateTime, formatShift, formatTime, humanize } from '../time'
import { Alert, Badge, Card, Loading, PageHeader } from '../components/ui'
import AttendanceChart from '../components/AttendanceChart'

// Today's list: who needs attention first.
const TODAY_ORDER = { late: 0, not_yet: 1, timed_in: 2, done: 3 }

function TodayBadge({ s }) {
  const shift = s.shift_start ? ` · shift ${formatShift(s.shift_start)}` : ' · not scheduled'
  if (s.status === 'timed_in') return <Badge color="green">Timed in {formatTime(s.time_in)}</Badge>
  if (s.status === 'done') return <Badge color="gray">Done for today</Badge>
  if (s.status === 'late') return <Badge color="red">Late, not in yet{shift}</Badge>
  return <Badge color="amber">Not yet{shift}</Badge>
}

function MiniStat({ value, label, warn = false }) {
  return (
    <div className={`mini-stat${warn ? ' stat-warn' : ''}`}>
      <div className="stat-value">{value}</div>
      <div className="stat-label">{label}</div>
    </div>
  )
}

export default function DashboardPage() {
  const { data, error, loading } = useLoad(() => api('/admin/dashboard'))

  if (loading && !data) return <Loading />
  if (!data) return <Alert type="error">{error}</Alert>
  const c = data.counts
  const today = data.attendance.today
  const todayList = [...today.students].sort((a, b) => TODAY_ORDER[a.status] - TODAY_ORDER[b.status])

  const stats = [
    { label: 'Active students', value: c.active_students },
    { label: 'Active coordinators', value: c.active_coordinators },
    { label: 'Users logged in (24 h)', value: c.active_users_24h },
    { label: 'Timed in right now', value: c.timed_in_now },
    { label: 'Students with attendance today', value: c.attended_today },
    { label: 'Companies', value: c.companies },
    { label: 'Pending corrections', value: c.pending_corrections, warn: c.pending_corrections > 0 },
    { label: 'Flagged records', value: c.flagged_records, warn: c.flagged_records > 0 },
    { label: 'Students without company/coordinator', value: c.unassigned_students, warn: c.unassigned_students > 0, to: '/users?role=student' },
    { label: 'Failed logins (24 h)', value: c.failed_logins_24h, warn: c.failed_logins_24h > 0, to: '/audit-logs?action=login_failed' },
    { label: 'Locked accounts', value: c.locked_users, warn: c.locked_users > 0 },
    { label: 'Deactivated accounts', value: c.deactivated_users },
  ]

  return (
    <>
      <PageHeader title="Dashboard" subtitle={formatDate(data.today)} />
      <Alert type="error">{error}</Alert>

      <div className="grid-2">
        <Card title="Today's attendance">
          <div className="mini-stats">
            <MiniStat value={today.timed_in} label="Timed in now" />
            <MiniStat value={today.done} label="Done for today" />
            <MiniStat value={today.late} label="Late, not in yet" warn={today.late > 0} />
            <MiniStat value={today.not_yet} label="Shift not started" />
          </div>
          {todayList.length === 0 ? <p className="muted">Nobody is scheduled today.</p> : null}
          <ul className="list today-list">
            {todayList.map((s) => (
              <li key={s.student_id}>
                <Link to={`/users/${s.student_id}`}>{s.full_name}</Link>
                <TodayBadge s={s} />
              </li>
            ))}
          </ul>
        </Card>

        <Card title="Last 7 days">
          <AttendanceChart daily={data.attendance.daily} />
        </Card>
      </div>

      <div className="stats">
        {stats.map((s) => {
          const body = (
            <>
              <div className="stat-value">{s.value}</div>
              <div className="stat-label">{s.label}</div>
            </>
          )
          return s.to ? (
            <Link key={s.label} to={s.to} className={`stat${s.warn ? ' stat-warn' : ''}`} style={{ color: 'inherit', textDecoration: 'none' }}>
              {body}
            </Link>
          ) : (
            <div key={s.label} className={`stat${s.warn ? ' stat-warn' : ''}`}>{body}</div>
          )
        })}
      </div>

      <div className="grid-2">
        <Card title="Recent activity" actions={<Link to="/audit-logs" className="link">All audit logs →</Link>}>
          <ul className="list">
            {data.recent_activity.map((a) => (
              <li key={a.id}>
                <span>
                  <strong>{a.user_name ?? (a.user_id ? `Deleted user #${a.user_id}` : 'System')}</strong> · {humanize(a.action)}
                </span>
                <span className="muted">{formatDateTime(a.created_at)}</span>
              </li>
            ))}
          </ul>
        </Card>

        <div className="form">
          <Card title="Upcoming holidays" actions={<Link to="/holidays" className="link">Manage →</Link>}>
            {data.upcoming_holidays.length === 0 ? <p className="muted">No upcoming holidays.</p> : null}
            <ul className="list">
              {data.upcoming_holidays.map((h) => (
                <li key={h.id}>
                  <span>{h.name}</span>
                  <span className="muted">{formatDate(h.date)}</span>
                </li>
              ))}
            </ul>
          </Card>
          <Card title="Last backup">
            {data.last_backup ? (
              <p>
                {humanize(data.last_backup.type)} · {data.last_backup.status} · {formatDateTime(data.last_backup.created_at)}
              </p>
            ) : (
              <p className="muted">No backups recorded yet (set up in the backup phase).</p>
            )}
          </Card>
        </div>
      </div>
    </>
  )
}
