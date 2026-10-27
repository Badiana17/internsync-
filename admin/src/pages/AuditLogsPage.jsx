// Audit logs: READ-ONLY. Filter by user, module, action and date range.
// Filters are kept in the URL so a filtered view can be shared or bookmarked.
import { Fragment, useState } from 'react'
import { useSearchParams } from 'react-router'
import { api } from '../api'
import { useLoad } from '../useLoad'
import { formatDateTime, humanize } from '../time'
import { Alert, Badge, Button, Card, Field, Loading, PageHeader, Pagination } from '../components/ui'

const FILTERS = ['user_id', 'module', 'action', 'from', 'to']

export default function AuditLogsPage() {
  const [params, setParams] = useSearchParams()
  const query = params.toString()
  const { data, error, loading } = useLoad(() => api(`/admin/audit-logs?${query}`), [query])
  const { data: options } = useLoad(async () => {
    const [filters, { users }] = await Promise.all([api('/admin/audit-logs/filters'), api('/admin/users')])
    return { ...filters, users }
  })
  const [open, setOpen] = useState(null) // id of the row whose details are shown

  function setFilter(name, value) {
    const next = new URLSearchParams(params)
    if (value) next.set(name, value)
    else next.delete(name)
    if (name !== 'page') next.delete('page') // new filter -> back to page 1
    setParams(next, { replace: true })
  }

  return (
    <>
      <PageHeader title="Audit logs" subtitle="Every important action: who, what, when, and from where. Logs cannot be edited or deleted." />
      <Card>
        <div className="filters">
          <Field label="User" as="select" value={params.get('user_id') ?? ''} onChange={(e) => setFilter('user_id', e.target.value)}>
            <option value="">All users</option>
            {options?.users.map((u) => <option key={u.id} value={u.id}>{u.full_name} ({u.username})</option>)}
          </Field>
          <Field label="Module" as="select" value={params.get('module') ?? ''} onChange={(e) => setFilter('module', e.target.value)}>
            <option value="">All modules</option>
            {options?.modules.map((m) => <option key={m} value={m}>{humanize(m)}</option>)}
          </Field>
          <Field label="Action" as="select" value={params.get('action') ?? ''} onChange={(e) => setFilter('action', e.target.value)}>
            <option value="">All actions</option>
            {options?.actions.map((a) => <option key={a} value={a}>{humanize(a)}</option>)}
          </Field>
          <Field label="From" type="date" value={params.get('from') ?? ''} onChange={(e) => setFilter('from', e.target.value)} />
          <Field label="To" type="date" value={params.get('to') ?? ''} onChange={(e) => setFilter('to', e.target.value)} />
          {FILTERS.some((f) => params.get(f)) ? (
            <Button variant="secondary" onClick={() => setParams(new URLSearchParams(), { replace: true })}>Clear filters</Button>
          ) : null}
        </div>
      </Card>

      <Alert type="error">{error}</Alert>
      <Card>
        {loading && !data ? <Loading /> : null}
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>When</th><th>User</th><th>Module</th><th>Action</th><th>IP address</th></tr>
            </thead>
            <tbody>
              {data?.logs.length === 0 ? <tr><td colSpan={5} className="empty">No matching logs.</td></tr> : null}
              {data?.logs.map((log) => (
                <Fragment key={log.id}>
                  <tr className="clickable" onClick={() => setOpen(open === log.id ? null : log.id)} title="Click to show details">
                    <td style={{ whiteSpace: 'nowrap' }}>{formatDateTime(log.created_at)}</td>
                    <td>{log.user_name ? <>{log.user_name}<div className="muted">{log.username}</div></> : <span className="muted">{log.user_id ? `Deleted user #${log.user_id}` : 'System'}</span>}</td>
                    <td><Badge color="blue">{humanize(log.module)}</Badge></td>
                    <td>{humanize(log.action)}</td>
                    <td className="muted">{log.ip_address ?? '—'}</td>
                  </tr>
                  {open === log.id ? (
                    <tr>
                      <td colSpan={5}>
                        <div className="muted" style={{ fontSize: 12 }}>Device: {log.user_agent ?? '—'}</div>
                        <pre className="details">{JSON.stringify(log.details, null, 2)}</pre>
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
        {data ? <Pagination page={data.page} pages={data.pages} total={data.total} onChange={(p) => setFilter('page', String(p))} /> : null}
      </Card>
    </>
  )
}
