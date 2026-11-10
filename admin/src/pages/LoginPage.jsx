import { useState } from 'react'
import { useAuth } from '../auth'
import { describeError } from '../api'
import { Alert, Button, Field } from '../components/ui'

export default function LoginPage() {
  const { login, notice } = useAuth()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await login(username.trim(), password)
    } catch (err) {
      // Non-admins get "Access denied." from the server.
      setError(describeError(err))
      setBusy(false)
    }
  }

  return (
    <div className="auth-page">
      <form className="auth-card form" onSubmit={submit}>
        <div className="auth-brand">
          <img className="brand-logo" src="/logo.png" alt="" />
          <div>
            <h1>InternSync</h1>
            <p className="muted">Admin console</p>
          </div>
        </div>
        <Alert type="warning">{notice}</Alert>
        <Field label="Username or email" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required autoFocus />
        <Field label="Password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        <Alert type="error">{error}</Alert>
        <Button type="submit" loading={busy}>Log in</Button>
        <p className="muted" style={{ fontSize: 13 }}>For system administrators only.</p>
      </form>
    </div>
  )
}
