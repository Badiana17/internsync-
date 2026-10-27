// Companies and their geofence (a circle of `radius` meters around the
// company's latitude/longitude where time-ins count as on-site).
import { useState } from 'react'
import { api, describeError } from '../api'
import { useLoad } from '../useLoad'
import { Alert, Button, Card, Field, Loading, Modal, PageHeader } from '../components/ui'

const EMPTY = { name: '', address: '', latitude: '', longitude: '', geofence_radius_m: '150' }
const mapsLink = (c) => `https://www.google.com/maps?q=${c.latitude},${c.longitude}`

export default function CompaniesPage() {
  const { data, error, loading, reload } = useLoad(() => api('/admin/companies'))
  const [editing, setEditing] = useState(null) // null | 'new' | company object

  return (
    <>
      <PageHeader
        title="Companies"
        subtitle="Each company has a geofence. Time-ins outside it are flagged for the coordinator."
        actions={<Button onClick={() => setEditing('new')}>+ New company</Button>}
      />
      <Alert type="error">{error}</Alert>
      <Card>
        {loading && !data ? <Loading /> : null}
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Company</th><th>Location</th><th>Geofence radius</th><th>Students</th><th /></tr>
            </thead>
            <tbody>
              {data?.companies.length === 0 ? <tr><td colSpan={5} className="empty">No companies yet.</td></tr> : null}
              {data?.companies.map((c) => (
                <tr key={c.id}>
                  <td><strong>{c.name}</strong><div className="muted">{c.address ?? '—'}</div></td>
                  <td>
                    <a href={mapsLink(c)} target="_blank" rel="noreferrer">{c.latitude.toFixed(5)}, {c.longitude.toFixed(5)}</a>
                  </td>
                  <td>{c.geofence_radius_m} m</td>
                  <td>{c.student_count}</td>
                  <td className="actions"><Button variant="secondary" small onClick={() => setEditing(c)}>Edit</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {editing ? (
        <CompanyModal
          company={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); reload() }}
        />
      ) : null}
    </>
  )
}

function CompanyModal({ company, onClose, onSaved }) {
  const [form, setForm] = useState(company
    ? { ...company, address: company.address ?? '', latitude: String(company.latitude), longitude: String(company.longitude), geofence_radius_m: String(company.geofence_radius_m) }
    : EMPTY)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const set = (name) => (e) => setForm({ ...form, [name]: e.target.value })

  // Lets you paste "10.3304, 123.9057" (as copied from Google Maps) into the latitude box.
  function pasteCoordinates(e) {
    const match = e.clipboardData.getData('text').match(/(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/)
    if (match) {
      e.preventDefault()
      setForm({ ...form, latitude: match[1], longitude: match[2] })
    }
  }

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const body = {
      name: form.name.trim(),
      address: form.address.trim() || null,
      latitude: Number(form.latitude),
      longitude: Number(form.longitude),
      geofence_radius_m: Number(form.geofence_radius_m),
    }
    try {
      if (company) await api(`/admin/companies/${company.id}`, { method: 'PATCH', body })
      else await api('/admin/companies', { method: 'POST', body })
      onSaved()
    } catch (err) {
      setError(describeError(err))
      setBusy(false)
    }
  }

  return (
    <Modal
      title={company ? `Edit ${company.name}` : 'New company'}
      onClose={onClose}
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button type="submit" form="company-form" loading={busy}>Save</Button>
      </>}
    >
      <form id="company-form" className="form" onSubmit={submit}>
        <Field label="Name" value={form.name} onChange={set('name')} required />
        <Field label="Address" value={form.address} onChange={set('address')} />
        <div className="form-grid">
          <Field label="Latitude" type="number" step="any" min="-90" max="90" value={form.latitude} onChange={set('latitude')} onPaste={pasteCoordinates} required />
          <Field label="Longitude" type="number" step="any" min="-180" max="180" value={form.longitude} onChange={set('longitude')} required />
        </div>
        <p className="field-hint">
          Tip: in Google Maps, right-click the building, click the coordinates to copy them, then paste into Latitude.
        </p>
        <Field label="Geofence radius (meters)" type="number" min="10" max="5000" value={form.geofence_radius_m} onChange={set('geofence_radius_m')}
          hint="Default 150 m. Make it bigger for large campuses or weak GPS indoors." required />
        <Alert type="error">{error}</Alert>
      </form>
    </Modal>
  )
}
