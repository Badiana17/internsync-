// Holidays: time-ins on these days are flagged, and the projected completion
// date skips them.
import { useState } from 'react'
import { api, describeError } from '../api'
import { useLoad } from '../useLoad'
import { formatDate, manilaToday } from '../time'
import { Alert, Button, Card, Field, Loading, Modal, PageHeader } from '../components/ui'

export default function HolidaysPage() {
  const thisYear = Number(manilaToday().slice(0, 4))
  const [year, setYear] = useState(thisYear)
  const { data, error, loading, reload } = useLoad(() => api(`/holidays?year=${year}`), [year])
  const [editing, setEditing] = useState(null) // null | 'new' | holiday
  const [message, setMessage] = useState(null)

  async function remove(h) {
    if (!window.confirm(`Remove "${h.name}" (${formatDate(h.date)})?`)) return
    try {
      await api(`/admin/holidays/${h.id}`, { method: 'DELETE' })
      setMessage({ type: 'success', text: `Removed ${h.name}.` })
      reload()
    } catch (err) {
      setMessage({ type: 'error', text: describeError(err) })
    }
  }

  return (
    <>
      <PageHeader
        title="Holidays"
        subtitle="Time-ins on a holiday need coordinator review. Removing a holiday doesn't change past records."
        actions={<Button onClick={() => setEditing('new')}>+ Add holiday</Button>}
      />
      <Card>
        <div className="filters">
          <Field label="Year" as="select" value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {[thisYear - 1, thisYear, thisYear + 1].map((y) => <option key={y} value={y}>{y}</option>)}
          </Field>
        </div>
      </Card>
      {message ? <Alert type={message.type}>{message.text}</Alert> : null}
      <Alert type="error">{error}</Alert>
      <Card>
        {loading && !data ? <Loading /> : null}
        <table>
          <thead><tr><th>Date</th><th>Holiday</th><th /></tr></thead>
          <tbody>
            {data?.holidays.length === 0 ? <tr><td colSpan={3} className="empty">No holidays for {year}.</td></tr> : null}
            {data?.holidays.map((h) => (
              <tr key={h.id}>
                <td>{formatDate(h.date)}</td>
                <td>{h.name}</td>
                <td className="actions">
                  <Button variant="secondary" small onClick={() => setEditing(h)}>Edit</Button>{' '}
                  <Button variant="secondary" small onClick={() => remove(h)}>Remove</Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      {editing ? (
        <HolidayModal
          holiday={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(text) => { setEditing(null); setMessage({ type: 'success', text }); reload() }}
        />
      ) : null}
    </>
  )
}

function HolidayModal({ holiday, onClose, onSaved }) {
  const [date, setDate] = useState(holiday?.date ?? '')
  const [name, setName] = useState(holiday?.name ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const body = { date, name: name.trim() }
      if (holiday) await api(`/admin/holidays/${holiday.id}`, { method: 'PATCH', body })
      else await api('/admin/holidays', { method: 'POST', body })
      onSaved(`Saved ${body.name}.`)
    } catch (err) {
      setError(describeError(err))
      setBusy(false)
    }
  }

  return (
    <Modal
      title={holiday ? 'Edit holiday' : 'Add holiday'}
      onClose={onClose}
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button type="submit" form="holiday-form" loading={busy}>Save</Button>
      </>}
    >
      <form id="holiday-form" className="form" onSubmit={submit}>
        <Field label="Date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        <Field label="Name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Bonifacio Day" required />
        <Alert type="error">{error}</Alert>
      </form>
    </Modal>
  )
}
