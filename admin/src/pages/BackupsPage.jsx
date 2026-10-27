// Backup & restore.
// Backup now: the server exports all tables as JSON and this page saves it as a file.
// Restore: choose file -> server validates -> summary -> type RESTORE -> one transaction.
import { useState } from 'react'
import { api, describeError } from '../api'
import { useAuth } from '../auth'
import { useLoad } from '../useLoad'
import { formatDateTime, humanize } from '../time'
import { Alert, Badge, Button, Card, Field, Loading, PageHeader } from '../components/ui'
import { formatBytes } from './SystemStatusPage'

// Saves text as a file download in the browser (nothing is stored on the server).
function downloadFile(fileName, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.click()
  URL.revokeObjectURL(url)
}

export default function BackupsPage() {
  const { data, error, loading, reload } = useLoad(() => api('/admin/backups'))
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState(null)

  async function backupNow() {
    setBusy(true)
    setMessage(null)
    try {
      const result = await api('/admin/backups', { method: 'POST' })
      downloadFile(result.file_name, JSON.stringify(result.backup, null, 2))
      setMessage({ type: 'success', text: `Downloaded ${result.file_name} (${formatBytes(result.size_bytes)}). Keep it somewhere safe: it contains personal data.` })
      reload()
    } catch (err) {
      setMessage({ type: 'error', text: describeError(err) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <PageHeader
        title="Backup & restore"
        subtitle="Automated daily backups run on GitHub Actions. You can also download a backup at any time."
        actions={<Button onClick={backupNow} loading={busy}>Backup now</Button>}
      />
      {message ? <Alert type={message.type}>{message.text}</Alert> : null}

      <RestoreCard onRestored={reload} />

      <Card title="Backup history">
        <Alert type="error">{error}</Alert>
        {loading && !data ? <Loading /> : null}
        <div className="table-wrap">
          <table>
            <thead><tr><th>When</th><th>Type</th><th>Status</th><th>File</th><th>Size</th><th>By</th></tr></thead>
            <tbody>
              {data?.backups.length === 0 ? <tr><td colSpan={6} className="empty">No backups yet.</td></tr> : null}
              {data?.backups.map((b) => (
                <tr key={b.id}>
                  <td>{formatDateTime(b.created_at)}</td>
                  <td>{humanize(b.type)}</td>
                  <td>
                    <Badge color={b.status === 'success' ? 'green' : 'red'}>{b.status}</Badge>
                    {b.notes ? <div className="muted">{b.notes}</div> : null}
                  </td>
                  <td><code>{b.file_name ?? '—'}</code></td>
                  <td>{formatBytes(b.size_bytes)}</td>
                  <td>{b.triggered_by_name ?? (b.type === 'automated' ? 'GitHub Actions' : '—')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  )
}

function RestoreCard({ onRestored }) {
  const { refreshUser } = useAuth()
  const [backup, setBackup] = useState(null)
  const [check, setCheck] = useState(null) // validation result from the server
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState(null)

  function reset() {
    setBackup(null)
    setCheck(null)
    setTyped('')
  }

  // Step 1: read the file and let the server check it (nothing changes yet).
  async function chooseFile(e) {
    const file = e.target.files[0]
    e.target.value = '' // allow choosing the same file again
    reset()
    setMessage(null)
    if (!file) return
    let parsed
    try {
      parsed = JSON.parse(await file.text())
    } catch {
      setMessage({ type: 'error', text: `${file.name} is not a valid JSON file.` })
      return
    }
    setBusy(true)
    try {
      setCheck(await api('/admin/restore/validate', { method: 'POST', body: { backup: parsed } }))
      setBackup(parsed)
    } catch (err) {
      setMessage({ type: 'error', text: describeError(err) })
    } finally {
      setBusy(false)
    }
  }

  // Step 2: after the admin types the confirmation word.
  async function restore() {
    setBusy(true)
    setMessage(null)
    try {
      await api('/admin/restore', { method: 'POST', body: { backup, confirmation: typed } })
      setMessage({ type: 'success', text: `Restore complete. The data is back to how it was on ${formatDateTime(backup.created_at)}.` })
      reset()
      onRestored()
      await refreshUser().catch(() => {}) // your own account may have changed too
    } catch (err) {
      setMessage({ type: 'error', text: [describeError(err), ...(err.body?.problems ?? [])].join('\n') })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card title="Restore from a backup file">
      <div className="form">
        <Alert type="warning">
          Restoring REPLACES all current data (users, companies, schedules, attendance, corrections, holidays) with the
          data in the file. Audit logs and backup history are kept. Click &quot;Backup now&quot; first so you can undo it.
        </Alert>
        <Field label="1. Choose a backup file (.json)" type="file" accept=".json,application/json" onChange={chooseFile} disabled={busy} />
        {busy && !check ? <Loading text="Checking the file…" /> : null}
        {message ? <Alert type={message.type}>{message.text}</Alert> : null}

        {check && !check.valid ? (
          <Alert type="error">{['This file cannot be restored:', ...check.problems.map((p) => `• ${p}`)].join('\n')}</Alert>
        ) : null}

        {check?.valid ? (
          <>
            <p>
              <strong>2. Check the summary.</strong> Backup made {formatDateTime(check.summary.created_at)} by{' '}
              {check.summary.created_by?.username ?? 'unknown'} (database version <code>{check.summary.schema_version}</code>).
            </p>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Table</th><th style={{ textAlign: 'right' }}>Rows now</th><th style={{ textAlign: 'right' }}>Rows in backup</th><th>What happens</th></tr></thead>
                <tbody>
                  {check.summary.tables.map((row) => (
                    <tr key={row.table}>
                      <td><code>{row.table}</code></td>
                      <td style={{ textAlign: 'right' }}>{row.now}</td>
                      <td style={{ textAlign: 'right' }}>{row.in_backup}</td>
                      <td className="muted">{row.mode}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Field
              label={`3. Type ${check.confirmation_word} to confirm`}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder={check.confirmation_word}
              autoComplete="off"
            />
            <div className="form-actions">
              <Button variant="secondary" onClick={reset} disabled={busy}>Cancel</Button>
              <Button variant="danger" onClick={restore} loading={busy} disabled={typed !== check.confirmation_word}>
                Restore this backup
              </Button>
            </div>
          </>
        ) : null}
      </div>
    </Card>
  )
}
