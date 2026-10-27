// Small building blocks so every page looks the same.
import { useEffect, useState } from 'react'

export function Button({ variant = 'primary', small = false, loading = false, className = '', children, ...props }) {
  return (
    <button
      type="button"
      className={`btn btn-${variant}${small ? ' btn-small' : ''} ${className}`}
      disabled={loading || props.disabled}
      {...props}
    >
      {loading ? 'Please wait…' : children}
    </button>
  )
}

// Labeled input. Pass `as="select"` or `as="textarea"` for those; children are the <option>s.
export function Field({ label, hint, error, as = 'input', children, ...props }) {
  const Tag = as
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <Tag className="input" {...props}>{children}</Tag>
      {hint ? <span className="field-hint">{hint}</span> : null}
      {error ? <span className="field-error">{error}</span> : null}
    </label>
  )
}

// type: 'info' | 'success' | 'warning' | 'error'
export function Alert({ type = 'info', children }) {
  if (!children) return null
  return <div className={`alert alert-${type}`}>{children}</div>
}

// color: 'blue' | 'green' | 'amber' | 'red' | 'gray'
export function Badge({ color = 'gray', children }) {
  return <span className={`badge badge-${color}`}>{children}</span>
}

export const ROLE_COLORS = { admin: 'red', coordinator: 'blue', student: 'green' }

export function Card({ title, actions, children, className = '' }) {
  return (
    <section className={`card ${className}`}>
      {title || actions ? (
        <div className="card-header">
          {title ? <h2>{title}</h2> : <span />}
          {actions}
        </div>
      ) : null}
      {children}
    </section>
  )
}

export function PageHeader({ title, subtitle, actions }) {
  return (
    <div className="page-header">
      <div>
        <h1>{title}</h1>
        {subtitle ? <p className="muted">{subtitle}</p> : null}
      </div>
      {actions ? <div className="page-actions">{actions}</div> : null}
    </div>
  )
}

// wide: for content that needs room, e.g. a map.
export function Modal({ title, onClose, children, footer, wide = false }) {
  // Close with the Escape key.
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal${wide ? ' modal-wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-header">
          <h2>{title}</h2>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close">×</button>
        </div>
        <div className="modal-body">{children}</div>
        {footer ? <div className="modal-footer">{footer}</div> : null}
      </div>
    </div>
  )
}

export function Loading({ text = 'Loading…' }) {
  return <p className="muted loading">{text}</p>
}

// Shows a temporary password ONCE, with a copy button.
export function TempPassword({ password, name }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    await navigator.clipboard.writeText(password)
    setCopied(true)
  }
  return (
    <div className="temp-password">
      <p>
        Temporary password{name ? ` for ${name}` : ''}. Give it to the user privately. It will{' '}
        <strong>not be shown again</strong>, and they must change it when they first log in.
      </p>
      <div className="temp-password-row">
        <code>{password}</code>
        <Button variant="secondary" small onClick={copy}>{copied ? 'Copied ✓' : 'Copy'}</Button>
      </div>
    </div>
  )
}

export function Pagination({ page, pages, total, onChange }) {
  return (
    <div className="pagination">
      <span className="muted">{total} result{total === 1 ? '' : 's'}</span>
      <Button variant="secondary" small disabled={page <= 1} onClick={() => onChange(page - 1)}>← Newer</Button>
      <span>Page {page} of {pages}</span>
      <Button variant="secondary" small disabled={page >= pages} onClick={() => onChange(page + 1)}>Older →</Button>
    </div>
  )
}
