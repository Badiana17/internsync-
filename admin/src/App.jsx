// Which pages exist depends on the login state:
// logged out -> login; temporary password -> change it; no consent yet -> consent;
// otherwise the admin console. (The server also checks every request.)
import { useEffect, useState } from 'react'
import { Navigate, Route, Routes } from 'react-router'
import { useAuth } from './auth'
import { onSlowChange } from './api'
import Layout from './components/Layout'
import { Button } from './components/ui'
import LoginPage from './pages/LoginPage'
import ChangePasswordPage from './pages/ChangePasswordPage'
import ConsentPage from './pages/ConsentPage'
import DashboardPage from './pages/DashboardPage'
import UsersPage from './pages/UsersPage'
import UserNewPage from './pages/UserNewPage'
import UserDetailPage from './pages/UserDetailPage'
import CompaniesPage from './pages/CompaniesPage'
import HolidaysPage from './pages/HolidaysPage'
import AuditLogsPage from './pages/AuditLogsPage'
import SystemStatusPage from './pages/SystemStatusPage'
import BackupsPage from './pages/BackupsPage'

export default function App() {
  return (
    <>
      <WakeBanner />
      <AppRoutes />
    </>
  )
}

function AppRoutes() {
  const { status, signedIn, needsPassword, needsConsent, restore } = useAuth()

  if (status === 'loading') return <div className="auth-page"><p className="muted">Loading…</p></div>
  if (status === 'offline') {
    return (
      <div className="auth-page">
        <div className="auth-card">
          <p>Can&apos;t reach the server. Check that the backend is running.</p>
          <Button onClick={restore}>Try again</Button>
        </div>
      </div>
    )
  }
  if (!signedIn) {
    return (
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    )
  }
  if (needsPassword) {
    return (
      <Routes>
        <Route path="/change-password" element={<ChangePasswordPage forced />} />
        <Route path="*" element={<Navigate to="/change-password" replace />} />
      </Routes>
    )
  }
  if (needsConsent) {
    return (
      <Routes>
        <Route path="/consent" element={<ConsentPage />} />
        <Route path="*" element={<Navigate to="/consent" replace />} />
      </Routes>
    )
  }
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<DashboardPage />} />
        <Route path="users" element={<UsersPage />} />
        <Route path="users/new" element={<UserNewPage />} />
        <Route path="users/:id" element={<UserDetailPage />} />
        <Route path="companies" element={<CompaniesPage />} />
        <Route path="holidays" element={<HolidaysPage />} />
        <Route path="audit-logs" element={<AuditLogsPage />} />
        <Route path="system" element={<SystemStatusPage />} />
        <Route path="backups" element={<BackupsPage />} />
        <Route path="account" element={<ChangePasswordPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}

// "Waking up the server…" while a request takes long (free Render plan sleeps).
function WakeBanner() {
  const [slow, setSlow] = useState(false)
  useEffect(() => onSlowChange(setSlow), [])
  return slow ? (
    <div className="wake-banner">Waking up the server… the first request can take up to a minute.</div>
  ) : null
}
