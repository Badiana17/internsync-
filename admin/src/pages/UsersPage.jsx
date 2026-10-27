// All user accounts, with search and filters. Click a name to manage the account.
import { Link, useSearchParams } from 'react-router'
import { api } from '../api'
import { useLoad } from '../useLoad'
import { formatDateTime, humanize } from '../time'
import { Alert, Badge, Card, Field, Loading, PageHeader, ROLE_COLORS } from '../components/ui'

export default function UsersPage() {
  // Filters live in the URL, so the page can be bookmarked or linked to.
  const [params, setParams] = useSearchParams()
  const query = params.toString()
  const { data, error, loading } = useLoad(() => api(`/admin/users?${query}`), [query])

  function setFilter(name, value) {
    const next = new URLSearchParams(params)
    if (value) next.set(name, value)
    else next.delete(name)
    setParams(next, { replace: true })
  }

  return (
    <>
      <PageHeader
        title="Users"
        subtitle="Accounts are deactivated, never deleted, so their records stay intact."
        actions={<Link to="/users/new" className="btn btn-primary">+ New user</Link>}
      />
      <Card>
        <div className="filters">
          <Field label="Search" placeholder="Name, email, username, student no." defaultValue={params.get('q') ?? ''}
            onKeyDown={(e) => e.key === 'Enter' && setFilter('q', e.target.value.trim())}
            onBlur={(e) => setFilter('q', e.target.value.trim())} />
          <Field label="Role" as="select" value={params.get('role') ?? ''} onChange={(e) => setFilter('role', e.target.value)}>
            <option value="">All roles</option>
            <option value="student">Students</option>
            <option value="coordinator">Coordinators</option>
            <option value="admin">Admins</option>
          </Field>
          <Field label="Status" as="select" value={params.get('is_active') ?? ''} onChange={(e) => setFilter('is_active', e.target.value)}>
            <option value="">Active and deactivated</option>
            <option value="true">Active only</option>
            <option value="false">Deactivated only</option>
          </Field>
        </div>
      </Card>

      <Alert type="error">{error}</Alert>
      <Card>
        {loading && !data ? <Loading /> : null}
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Name</th><th>Username</th><th>Role</th><th>Status</th><th>Company / Coordinator</th><th>Last login</th></tr>
            </thead>
            <tbody>
              {data?.users.length === 0 ? <tr><td colSpan={6} className="empty">No users found.</td></tr> : null}
              {data?.users.map((u) => (
                <tr key={u.id}>
                  <td><Link to={`/users/${u.id}`}><strong>{u.full_name}</strong></Link><div className="muted">{u.email}</div></td>
                  <td>{u.username}</td>
                  <td><Badge color={ROLE_COLORS[u.role]}>{humanize(u.role)}</Badge></td>
                  <td>
                    {u.is_active ? <Badge color="green">Active</Badge> : <Badge>Deactivated</Badge>}
                    {u.is_locked ? <Badge color="red">Locked</Badge> : null}
                    {u.must_change_password ? <Badge color="amber">Temp password</Badge> : null}
                  </td>
                  <td>
                    {u.student_profile ? (
                      <>
                        <div>{u.student_profile.company_name ?? <Badge color="amber">No company</Badge>}</div>
                        <div className="muted">{u.student_profile.coordinator_name ?? 'No coordinator'}</div>
                      </>
                    ) : <span className="muted">—</span>}
                  </td>
                  <td className="muted">{u.last_login_at ? formatDateTime(u.last_login_at) : 'Never'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  )
}
