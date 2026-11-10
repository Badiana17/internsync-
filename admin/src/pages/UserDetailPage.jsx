// Manage one account: details, student info, assignment, role, password, status.
import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { useAuth } from '../auth'
import { api, describeError } from '../api'
import { useLoad } from '../useLoad'
import { formatDateTime, humanize } from '../time'
import { Alert, Badge, Button, Card, Field, Loading, PageHeader, ROLE_COLORS, TempPassword } from '../components/ui'
import EvaluationCard from '../components/EvaluationCard'
import StudentFields, {
  CompanySelect, CoordinatorSelect, EMPTY_STUDENT, toStudentProfile, useAssignmentOptions,
} from '../components/StudentFields'

export default function UserDetailPage() {
  const { id } = useParams()
  const { user: me } = useAuth()
  const { data, error, loading, reload } = useLoad(() => api(`/admin/users/${id}`), [id])
  const [message, setMessage] = useState(null) // { type, text }
  const [tempPassword, setTempPassword] = useState(null)

  // Runs an API change, then shows the result and reloads the account.
  async function run(request, successText) {
    setMessage(null)
    try {
      const result = await request()
      setMessage({ type: 'success', text: successText })
      await reload()
      return result
    } catch (err) {
      setMessage({ type: 'error', text: describeError(err) })
      return null
    }
  }

  if (loading && !data) return <Loading />
  if (!data) return <Alert type="error">{error}</Alert>
  const u = data.user
  const isSelf = u.id === me.id

  return (
    <>
      <PageHeader
        title={u.full_name}
        subtitle={`${u.username} · ${u.email}`}
        actions={<Link to={`/audit-logs?user_id=${u.id}`} className="btn btn-secondary">View this user's activity</Link>}
      />
      <div>
        <Badge color={ROLE_COLORS[u.role]}>{humanize(u.role)}</Badge>
        {u.is_active ? <Badge color="green">Active</Badge> : <Badge>Deactivated</Badge>}
        {u.is_locked ? <Badge color="red">Locked (too many failed logins)</Badge> : null}
        {u.must_change_password ? <Badge color="amber">Must change temporary password</Badge> : null}
        <span className="muted"> Last login: {u.last_login_at ? formatDateTime(u.last_login_at) : 'never'}</span>
      </div>

      {message ? <Alert type={message.type}>{message.text}</Alert> : null}
      {tempPassword ? <TempPassword password={tempPassword} name={u.full_name} /> : null}

      {/* key: start the form fresh after every save (updated_at changes) */}
      <DetailsForm key={u.updated_at} user={u} onSave={(body) => run(() => api(`/admin/users/${u.id}`, { method: 'PATCH', body }), 'Details saved.')} />

      {u.role === 'student' && u.student_profile ? (
        <AssignmentForm
          profile={u.student_profile}
          onSave={(body) => run(() => api(`/admin/users/${u.id}/assignment`, { method: 'PUT', body }), 'Assignment saved.')}
        />
      ) : null}

      {u.role === 'student' && u.student_profile ? (
        <EvaluationCard studentId={u.id} studentNo={u.student_profile.student_no} />
      ) : null}

      {!isSelf ? (
        <RoleForm
          user={u}
          onSave={(body) => run(() => api(`/admin/users/${u.id}/role`, { method: 'PUT', body }), `Role changed to ${body.role}.`)}
        />
      ) : null}

      <Card title="Password and access">
        <div className="form-actions" style={{ justifyContent: 'flex-start' }}>
          <Button
            variant="secondary"
            onClick={async () => {
              if (!window.confirm(`Reset ${u.full_name}'s password? They will be logged out everywhere and must set a new password.`)) return
              const result = await run(() => api(`/admin/users/${u.id}/reset-password`, { method: 'POST' }), 'Password reset. The account is also unlocked.')
              if (result) setTempPassword(result.temporary_password)
            }}
          >
            Reset password / unlock
          </Button>
          {isSelf ? (
            <span className="muted">You can't deactivate or change the role of your own account.</span>
          ) : u.is_active ? (
            <Button
              variant="danger"
              onClick={() => window.confirm(`Deactivate ${u.full_name}? They will be logged out and can't log in. Their records are kept.`)
                && run(() => api(`/admin/users/${u.id}/deactivate`, { method: 'POST' }), 'Account deactivated.')}
            >
              Deactivate account
            </Button>
          ) : (
            <Button variant="success" onClick={() => run(() => api(`/admin/users/${u.id}/activate`, { method: 'POST' }), 'Account reactivated.')}>
              Reactivate account
            </Button>
          )}
        </div>
      </Card>
    </>
  )
}

function DetailsForm({ user, onSave }) {
  const p = user.student_profile
  const initial = {
    full_name: user.full_name, email: user.email, username: user.username,
    student_no: p?.student_no ?? '', program: p?.program ?? '', required_hours: String(p?.required_hours ?? ''),
  }
  const [form, setForm] = useState(initial)
  const [busy, setBusy] = useState(false)
  const set = (name) => (e) => setForm({ ...form, [name]: e.target.value })

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    await onSave({
      full_name: form.full_name.trim(),
      email: form.email.trim(),
      username: form.username.trim(),
      ...(p && {
        student_profile: { student_no: form.student_no.trim(), program: form.program.trim(), required_hours: Number(form.required_hours) },
      }),
    })
    setBusy(false)
  }

  return (
    <Card title="Details">
      <form className="form" onSubmit={submit}>
        <div className="form-grid">
          <Field label="Full name" value={form.full_name} onChange={set('full_name')} required />
          <Field label="Email" type="email" value={form.email} onChange={set('email')} required />
          <Field label="Username" value={form.username} onChange={set('username')} required />
        </div>
        {p ? (
          <div className="form-grid">
            <Field label="Student no." value={form.student_no} onChange={set('student_no')} required />
            <Field label="Program" value={form.program} onChange={set('program')} required />
            <Field label="Required OJT hours" type="number" min="1" max="5000" value={form.required_hours} onChange={set('required_hours')} required />
          </div>
        ) : null}
        <div className="form-actions"><Button type="submit" loading={busy}>Save details</Button></div>
      </form>
    </Card>
  )
}

function AssignmentForm({ profile, onSave }) {
  const { data: options } = useAssignmentOptions()
  const [companyId, setCompanyId] = useState(String(profile.company_id ?? ''))
  const [coordinatorId, setCoordinatorId] = useState(String(profile.coordinator_id ?? ''))
  const [busy, setBusy] = useState(false)

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    await onSave({ company_id: companyId ? Number(companyId) : null, coordinator_id: coordinatorId ? Number(coordinatorId) : null })
    setBusy(false)
  }

  return (
    <Card title="Company and coordinator">
      <form className="form" onSubmit={submit}>
        <div className="form-grid">
          <CompanySelect value={companyId} onChange={setCompanyId} companies={options?.companies} />
          <CoordinatorSelect value={coordinatorId} onChange={setCoordinatorId} coordinators={options?.coordinators} />
        </div>
        <div className="form-actions"><Button type="submit" loading={busy}>Save assignment</Button></div>
      </form>
    </Card>
  )
}

function RoleForm({ user, onSave }) {
  const [role, setRole] = useState(user.role)
  const [student, setStudent] = useState(EMPTY_STUDENT)
  const [busy, setBusy] = useState(false)
  // Making someone a student for the first time needs their student details.
  const needsProfile = role === 'student' && !user.student_profile

  async function submit(e) {
    e.preventDefault()
    if (!window.confirm(`Change ${user.full_name}'s role from ${user.role} to ${role}?`)) return
    setBusy(true)
    await onSave({ role, ...(needsProfile && { student_profile: toStudentProfile(student) }) })
    setBusy(false)
  }

  return (
    <Card title="Role">
      <form className="form" onSubmit={submit}>
        <div className="form-grid">
          <Field label="Role" as="select" value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="student">Student</option>
            <option value="coordinator">Coordinator</option>
            <option value="admin">Admin</option>
          </Field>
        </div>
        {needsProfile ? <StudentFields value={student} onChange={setStudent} /> : null}
        <div className="form-actions"><Button type="submit" disabled={role === user.role} loading={busy}>Change role</Button></div>
      </form>
    </Card>
  )
}
