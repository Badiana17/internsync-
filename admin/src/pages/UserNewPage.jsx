// Create an account. The server makes a random temporary password, shown
// here ONCE; the user must change it on first login.
import { useState } from 'react'
import { Link } from 'react-router'
import { api, describeError } from '../api'
import { Alert, Button, Card, Field, PageHeader, TempPassword } from '../components/ui'
import StudentFields, { EMPTY_STUDENT, toStudentProfile } from '../components/StudentFields'

const EMPTY = { full_name: '', email: '', username: '', role: 'student' }

export default function UserNewPage() {
  const [form, setForm] = useState(EMPTY)
  const [student, setStudent] = useState(EMPTY_STUDENT)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [created, setCreated] = useState(null) // { user, temporary_password }

  const set = (name) => (e) => setForm({ ...form, [name]: e.target.value })

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const body = {
        full_name: form.full_name.trim(),
        email: form.email.trim(),
        username: form.username.trim(),
        role: form.role,
        ...(form.role === 'student' && { student_profile: toStudentProfile(student) }),
      }
      setCreated(await api('/admin/users', { method: 'POST', body }))
    } catch (err) {
      setError(describeError(err))
    } finally {
      setBusy(false)
    }
  }

  if (created) {
    return (
      <>
        <PageHeader title="User created" />
        <Card>
          <div className="form">
            <p><strong>{created.user.full_name}</strong> ({created.user.username}) can now log in.</p>
            <TempPassword password={created.temporary_password} name={created.user.full_name} />
            <div className="form-actions">
              <Button variant="secondary" onClick={() => { setCreated(null); setForm(EMPTY); setStudent(EMPTY_STUDENT) }}>
                Create another
              </Button>
              <Link to={`/users/${created.user.id}`} className="btn btn-primary">View account</Link>
            </div>
          </div>
        </Card>
      </>
    )
  }

  return (
    <>
      <PageHeader title="New user" subtitle="A temporary password will be generated." />
      <Card>
        <form className="form" onSubmit={submit}>
          <div className="form-grid">
            <Field label="Full name" value={form.full_name} onChange={set('full_name')} required />
            <Field label="Email" type="email" value={form.email} onChange={set('email')} required />
            <Field label="Username" value={form.username} onChange={set('username')} required
              hint="Letters, numbers, dot, dash, underscore. No @." pattern="[A-Za-z0-9._\-]{3,50}" />
            <Field label="Role" as="select" value={form.role} onChange={set('role')}>
              <option value="student">Student</option>
              <option value="coordinator">Coordinator</option>
              <option value="admin">Admin</option>
            </Field>
          </div>
          {form.role === 'student' ? <StudentFields value={student} onChange={setStudent} /> : null}
          <Alert type="error">{error}</Alert>
          <div className="form-actions">
            <Link to="/users" className="btn btn-secondary">Cancel</Link>
            <Button type="submit" loading={busy}>Create user</Button>
          </div>
        </form>
      </Card>
    </>
  )
}
