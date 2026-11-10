// A student's OJT Evaluation Form (filled in by their coordinator in the
// mobile app). Admins can only view it and download the PDF.
import { useState } from 'react'
import { api, describeError } from '../api'
import { useLoad } from '../useLoad'
import { formatDate, formatDateTime } from '../time'
import { Alert, Badge, Button, Card } from './ui'

// Saves a downloaded file (Blob) to the computer.
function saveBlob(fileName, blob) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.click()
  URL.revokeObjectURL(url)
}

export default function EvaluationCard({ studentId, studentNo }) {
  const { data, error, loading } = useLoad(() => api(`/students/${studentId}/evaluation`), [studentId])
  const [busy, setBusy] = useState(false)
  const [downloadError, setDownloadError] = useState(null)

  async function download() {
    setBusy(true)
    setDownloadError(null)
    try {
      saveBlob(`OJT-Evaluation_${studentNo}.pdf`, await api(`/students/${studentId}/evaluation/pdf`, { blob: true }))
    } catch (err) {
      setDownloadError(describeError(err))
    } finally {
      setBusy(false)
    }
  }

  const e = data?.evaluation
  return (
    <Card
      title="OJT Evaluation Form"
      actions={e?.exists ? <Button variant="secondary" small loading={busy} onClick={download}>Download PDF</Button> : null}
    >
      {loading && !data ? <p className="muted">Loading…</p> : null}
      <Alert type="error">{error || downloadError}</Alert>
      {e && !e.exists ? <p className="muted">The coordinator hasn't started this student's evaluation yet.</p> : null}
      {e?.exists ? (
        <ul className="list">
          <li>
            <span>Status</span>
            {e.status === 'submitted'
              ? <Badge color="green">Submitted {formatDateTime(e.submitted_at)}</Badge>
              : <Badge color="amber">Draft ({e.summary.rated} of 20 rated)</Badge>}
          </li>
          <li><span>Rated by</span><span>{e.evaluator_name}{e.rater_position ? `, ${e.rater_position}` : ''}</span></li>
          <li><span>Inclusive dates</span><span>{formatDate(e.period_from)} – {formatDate(e.period_to)}</span></li>
          {e.summary.areas.map((a) => (
            <li key={a.title}><span>{a.title}</span><span>{a.score} / {a.max}</span></li>
          ))}
          <li><strong>Total</strong><strong>{e.summary.total} / 100</strong></li>
          <li><strong>Grade equivalent</strong><strong>{e.summary.grade_equivalent ?? '—'}</strong></li>
          {e.comments ? <li><span>Comments</span><span>{e.comments}</span></li> : null}
        </ul>
      ) : null}
    </Card>
  )
}
