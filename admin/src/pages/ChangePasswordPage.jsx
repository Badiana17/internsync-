// forced = first login with a temporary password (full-page, no sidebar).
// Otherwise it's the "Change password" page inside the console.
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useAuth } from '../auth'
import { api, describeError } from '../api'
import { Alert, Button, Card, Field, PageHeader } from '../components/ui'

export default function ChangePasswordPage({ forced = false }) {
  const { user, saveSession, logout } = useAuth()
  const navigate = useNavigate()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [repeat, setRepeat] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [done, setDone] = useState(false)

  async function submit(e) {
    e.preventDefault()
    if (next.length < 8) return setError('The new password must be at least 8 characters.')
    if (next !== repeat) return setError('The new passwords do not match.')
    setBusy(true)
    setError(null)
    try {
      const data = await api('/auth/change-password', {
        method: 'POST',
        body: { current_password: current, new_password: next },
      })
      saveSession(data) // fresh token for this browser; other sessions are logged out
      if (forced) navigate('/', { replace: true })
      else setDone(true)
    } catch (err) {
      setError(describeError(err))
    } finally {
      setBusy(false)
    }
  }

  const form = (
    <form className="form" onSubmit={submit}>
      <Field label={forced ? 'Temporary password' : 'Current password'} type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" required />
      <Field label="New password" type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" hint="At least 8 characters." required />
      <Field label="Repeat new password" type="password" value={repeat} onChange={(e) => setRepeat(e.target.value)} autoComplete="new-password" required />
      <Alert type="error">{error}</Alert>
      {done ? <Alert type="success">Password changed. Your other sessions were logged out.</Alert> : null}
      <div className="form-actions">
        {forced ? <Button variant="secondary" onClick={() => logout()}>Log out</Button> : null}
        <Button type="submit" loading={busy}>Save new password</Button>
      </div>
    </form>
  )

  if (!forced) {
    return (
      <>
        <PageHeader title="Change password" />
        <Card>{form}</Card>
      </>
    )
  }
  return (
    <div className="auth-page">
      <div className="auth-card form">
        <h1>Set your password</h1>
        <Alert type="info">Welcome, {user.full_name}! Replace your temporary password before continuing.</Alert>
        {form}
      </div>
    </div>
  )
}
