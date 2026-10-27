// Student-only fields, shared by "New user" and "Change role to student".
// value = { student_no, program, required_hours, company_id, coordinator_id }
import { api } from '../api'
import { useLoad } from '../useLoad'
import { Field } from './ui'

export const EMPTY_STUDENT = {
  student_no: '', program: 'BS Information Technology', required_hours: '486', company_id: '', coordinator_id: '',
}

// Converts the form strings into what the API expects.
export function toStudentProfile(s) {
  return {
    student_no: s.student_no.trim(),
    program: s.program.trim(),
    required_hours: Number(s.required_hours),
    company_id: s.company_id ? Number(s.company_id) : null,
    coordinator_id: s.coordinator_id ? Number(s.coordinator_id) : null,
  }
}

export function useAssignmentOptions() {
  return useLoad(async () => {
    const [{ companies }, { users }] = await Promise.all([
      api('/admin/companies'),
      api('/admin/users?role=coordinator&is_active=true'),
    ])
    return { companies, coordinators: users }
  })
}

export function CompanySelect({ value, onChange, companies }) {
  return (
    <Field label="Company" as="select" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">— Not assigned —</option>
      {companies?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
    </Field>
  )
}

export function CoordinatorSelect({ value, onChange, coordinators }) {
  return (
    <Field label="Coordinator" as="select" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">— Not assigned —</option>
      {coordinators?.map((c) => <option key={c.id} value={c.id}>{c.full_name}</option>)}
    </Field>
  )
}

export default function StudentFields({ value, onChange, withAssignment = true }) {
  const { data: options } = useAssignmentOptions()
  const set = (name) => (v) => onChange({ ...value, [name]: v })
  return (
    <fieldset className="form">
      <legend>Student details</legend>
      <div className="form-grid">
        <Field label="Student no." value={value.student_no} onChange={(e) => set('student_no')(e.target.value)} required />
        <Field label="Program" value={value.program} onChange={(e) => set('program')(e.target.value)} required />
        <Field label="Required OJT hours" type="number" min="1" max="5000" value={value.required_hours}
          onChange={(e) => set('required_hours')(e.target.value)} hint="Per student, e.g. 486" required />
      </div>
      {withAssignment ? (
        <div className="form-grid">
          <CompanySelect value={value.company_id} onChange={set('company_id')} companies={options?.companies} />
          <CoordinatorSelect value={value.coordinator_id} onChange={set('coordinator_id')} coordinators={options?.coordinators} />
        </div>
      ) : null}
    </fieldset>
  )
}
