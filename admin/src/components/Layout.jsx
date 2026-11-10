// Page frame for logged-in admins: sidebar navigation, top bar, and the
// inactivity warning.
import { NavLink, Outlet, Link } from 'react-router'
import { useAuth } from '../auth'
import { Button } from './ui'

const NAV = [
  { to: '/', label: 'Dashboard', end: true },
  { to: '/users', label: 'Users' },
  { to: '/companies', label: 'Companies' },
  { to: '/holidays', label: 'Holidays' },
  { to: '/audit-logs', label: 'Audit logs' },
  { to: '/system', label: 'System status' },
  { to: '/backups', label: 'Backup & restore' },
]

export default function Layout() {
  const { user, logout, idleWarning, stayActive } = useAuth()
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <img className="brand-logo" src="/logo.png" alt="" />
          <div>
            <div className="brand-name">InternSync</div>
            <div className="brand-sub">Admin console</div>
          </div>
        </div>
        <nav>
          {NAV.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end} className="nav-link">
              {item.label}
            </NavLink>
          ))}
        </nav>
      </aside>

      <div className="main">
        <header className="topbar">
          <span className="muted">Times shown in Philippine time (Asia/Manila)</span>
          <div className="topbar-user">
            <span>{user.full_name}</span>
            <Link to="/account" className="link">Change password</Link>
            <Button variant="secondary" small onClick={() => logout()}>Log out</Button>
          </div>
        </header>

        {idleWarning ? (
          <div className="idle-warning">
            You will be logged out in about 2 minutes because of inactivity.
            <Button small onClick={stayActive}>Stay logged in</Button>
          </div>
        ) : null}

        <main className="content">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
