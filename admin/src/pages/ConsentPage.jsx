// Data Privacy Act (RA 10173) notice. Admins must agree too, like everyone else.
import { useState } from 'react'
import { useAuth } from '../auth'
import { api, describeError } from '../api'
import { useLoad } from '../useLoad'
import { Alert, Button, Loading } from '../components/ui'

export default function ConsentPage() {
  const { refreshUser, logout } = useAuth()
  const { data, error, loading, reload } = useLoad(() => api('/consent'))
  const [busy, setBusy] = useState(false)
  const [submitError, setSubmitError] = useState(null)

  async function agree() {
    setBusy(true)
    setSubmitError(null)
    try {
      await api('/consent', { method: 'POST', body: { consent_version: data.consent_version, agree: true } })
      await refreshUser()
    } catch (err) {
      setSubmitError(describeError(err))
      setBusy(false)
      if (err.status === 409) reload()
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-card wide form">
        <h1>Data Privacy Notice</h1>
        {loading ? <Loading /> : null}
        <Alert type="error">{error}</Alert>
        {data ? <div className="consent-text">{data.text}</div> : null}
        <Alert type="error">{submitError}</Alert>
        <div className="form-actions">
          <Button variant="secondary" onClick={() => logout()}>I don&apos;t agree (log out)</Button>
          <Button onClick={agree} loading={busy} disabled={!data}>I agree</Button>
        </div>
      </div>
    </div>
  )
}
