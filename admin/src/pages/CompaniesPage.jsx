// Companies and their geofence (a circle of `radius` meters around the
// company's location where time-ins count as on-site).
import { useState } from 'react'
import { api, describeError } from '../api'
import { useLoad } from '../useLoad'
import { Alert, Button, Card, Field, Loading, Modal, PageHeader } from '../components/ui'
import LocationPicker from '../components/LocationPicker'

const EMPTY = { name: '', address: '', latitude: null, longitude: null, geofence_radius_m: '150' }
const mapLink = (c) => `https://www.openstreetmap.org/?mlat=${c.latitude}&mlon=${c.longitude}#map=18/${c.latitude}/${c.longitude}`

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
                    <a href={mapLink(c)} target="_blank" rel="noreferrer">View on map</a>
                    <div className="muted">{c.latitude.toFixed(5)}, {c.longitude.toFixed(5)}</div>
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
    ? { ...company, address: company.address ?? '', geofence_radius_m: String(company.geofence_radius_m) }
    : EMPTY)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const set = (name) => (e) => setForm({ ...form, [name]: e.target.value })

  // From the map. A search result also fills in the address if it's still empty.
  function pick({ latitude, longitude, address }) {
    setForm((f) => ({ ...f, latitude, longitude, address: f.address.trim() || !address ? f.address : address }))
  }

  async function submit(e) {
    e.preventDefault()
    if (form.latitude == null) {
      setError('Pick the company location on the map.')
      return
    }
    setBusy(true)
    setError(null)
    const body = {
      name: form.name.trim(),
      address: form.address.trim() || null,
      // 6 decimals is about 10 cm: more is just noise.
      latitude: Number(form.latitude.toFixed(6)),
      longitude: Number(form.longitude.toFixed(6)),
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
      wide
      title={company ? `Edit ${company.name}` : 'New company'}
      onClose={onClose}
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button type="submit" form="company-form" loading={busy}>Save</Button>
      </>}
    >
      <form id="company-form" className="form" onSubmit={submit}>
        <div className="form-grid">
          <Field label="Name" value={form.name} onChange={set('name')} required />
          <Field label="Geofence radius (meters)" type="number" min="10" max="5000" value={form.geofence_radius_m}
            onChange={set('geofence_radius_m')} hint="Default 150 m. Bigger for large campuses or weak GPS indoors." required />
        </div>
        <div className="field">
          <span className="field-label">Location</span>
          <LocationPicker
            latitude={form.latitude}
            longitude={form.longitude}
            radius={form.geofence_radius_m}
            onPick={pick}
          />
        </div>
        <Field label="Address" value={form.address} onChange={set('address')} hint="Filled in from the search; you can edit it." />
        <Alert type="error">{error}</Alert>
      </form>
    </Modal>
  )
}
