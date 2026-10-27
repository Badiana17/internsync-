// System monitoring: API, database, table sizes, users, backups, recent errors.
import { api } from '../api'
import { useLoad } from '../useLoad'
import { formatDateTime, humanize } from '../time'
import { Alert, Badge, Button, Card, Loading, PageHeader } from '../components/ui'

export function formatBytes(bytes) {
  if (bytes == null) return '—'
  const units = ['B', 'KB', 'MB', 'GB']
  let n = bytes
  let i = 0
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024
    i++
  }
  return `${n.toFixed(i === 0 ? 0 : 1)} ${units[i]}`
}

function formatUptime(seconds) {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  return h ? `${h} h ${m} min` : `${m} min ${seconds % 60} s`
}

export default function SystemStatusPage() {
  const { data, error, loading, reload } = useLoad(() => api('/admin/system'))

  if (loading && !data) return <Loading />
  if (!data) return <Alert type="error">{error}</Alert>
  const { api: server, database: db, tables } = data
  const usedPercent = (db.size_bytes / db.storage_limit_bytes) * 100

  return (
    <>
      <PageHeader title="System status" actions={<Button variant="secondary" onClick={reload} loading={loading}>Refresh</Button>} />
      <Alert type="error">{error}</Alert>

      <div className="stats">
        <div className="stat">
          <div className="stat-label">API</div>
          <div className="stat-value"><Badge color="green">Online</Badge></div>
          <div className="stat-label">Up {formatUptime(server.uptime_seconds)}</div>
        </div>
        <div className="stat">
          <div className="stat-label">Database</div>
          <div className="stat-value"><Badge color={db.reachable ? 'green' : 'red'}>{db.reachable ? 'Connected' : 'Unreachable'}</Badge></div>
          <div className="stat-label">Response {db.latency_ms} ms · PostgreSQL {db.version}</div>
        </div>
        <div className={`stat${usedPercent > 80 ? ' stat-warn' : ''}`}>
          <div className="stat-label">Database size</div>
          <div className="stat-value">{formatBytes(db.size_bytes)}</div>
          <div className="stat-label">{usedPercent.toFixed(1)}% of the {formatBytes(db.storage_limit_bytes)} free plan</div>
        </div>
        <div className="stat">
          <div className="stat-label">Active users (24 h)</div>
          <div className="stat-value">{data.active_users_24h}</div>
          <div className="stat-label">logged in during the last day</div>
        </div>
        <div className={`stat${data.last_backup?.status === 'failed' ? ' stat-warn' : ''}`}>
          <div className="stat-label">Last backup</div>
          <div className="stat-value" style={{ fontSize: 18 }}>
            {data.last_backup ? <Badge color={data.last_backup.status === 'success' ? 'green' : 'red'}>{data.last_backup.status}</Badge> : 'None yet'}
          </div>
          <div className="stat-label">
            {data.last_backup ? `${humanize(data.last_backup.type)} · ${formatDateTime(data.last_backup.created_at)}` : 'Use Backup & restore'}
          </div>
        </div>
      </div>

      <div className="grid-2">
        <Card title="Table row counts">
          <table>
            <thead><tr><th>Table</th><th style={{ textAlign: 'right' }}>Rows</th></tr></thead>
            <tbody>
              {Object.entries(tables).map(([name, rows]) => (
                <tr key={name}><td><code>{name}</code></td><td style={{ textAlign: 'right' }}>{rows}</td></tr>
              ))}
            </tbody>
          </table>
        </Card>

        <Card title="Server">
          <ul className="list">
            <li><span>Started</span><span>{formatDateTime(server.started_at)}</span></li>
            <li><span>Environment</span><span>{server.environment}</span></li>
            <li><span>Node.js</span><span>{server.node_version}</span></li>
            <li><span>Memory used</span><span>{server.memory_mb} MB</span></li>
            <li>
              <span>Last successful backup</span>
              <span>{data.last_successful_backup ? formatDateTime(data.last_successful_backup.created_at) : '—'}</span>
            </li>
          </ul>
        </Card>
      </div>

      <Card title={`Recent server errors (${data.recent_errors.length})`}>
        <p className="muted" style={{ marginBottom: 10 }}>
          {data.recent_errors_note} Kept in memory so errors are captured even when the database is down; the list
          resets when the server restarts (full history: Render logs).
        </p>
        <div className="table-wrap">
          <table>
            <thead><tr><th>When</th><th>Request</th><th>Status</th><th>Message</th></tr></thead>
            <tbody>
              {data.recent_errors.length === 0 ? <tr><td colSpan={4} className="empty">No errors since the server started. 🎉</td></tr> : null}
              {data.recent_errors.map((e, i) => (
                <tr key={i}>
                  <td style={{ whiteSpace: 'nowrap' }}>{formatDateTime(e.time)}</td>
                  <td><code>{e.method} {e.path}</code></td>
                  <td><Badge color="red">{e.status}</Badge></td>
                  <td>{e.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  )
}
