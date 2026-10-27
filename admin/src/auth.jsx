// Admin login session (React context).
//
// - Only admins can log in (the login sends portal: 'admin'; the server refuses others).
// - The token is kept in sessionStorage: it disappears when the browser tab closes.
// - Auto-logout after 30 minutes without mouse/keyboard activity (CLAUDE.md),
//   with a warning 2 minutes before. Logging out also invalidates the token on the server.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { api, ApiError, setAuthToken, setUnauthorizedHandler } from './api'

const TOKEN_KEY = 'internsync.admin.token'
const EXPIRES_KEY = 'internsync.admin.expires_at'
const ACTIVITY_KEY = 'internsync.admin.last_activity'

export const IDLE_LIMIT_MS = 30 * 60 * 1000
const WARN_BEFORE_MS = 2 * 60 * 1000
const ACTIVITY_EVENTS = ['mousemove', 'mousedown', 'keydown', 'wheel', 'scroll', 'touchstart']

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  // 'loading' | 'offline' | 'signedOut' | 'signedIn'
  const [status, setStatus] = useState('loading')
  const [user, setUser] = useState(null)
  const [notice, setNotice] = useState(null) // shown on the login page
  const [idleWarning, setIdleWarning] = useState(false)
  const lastActivity = useRef(0) // set at login / restore

  const clearSession = useCallback((message = null) => {
    setAuthToken(null)
    sessionStorage.removeItem(TOKEN_KEY)
    sessionStorage.removeItem(EXPIRES_KEY)
    sessionStorage.removeItem(ACTIVITY_KEY)
    setUser(null)
    setIdleWarning(false)
    setNotice(message)
    setStatus('signedOut')
  }, [])

  const markActive = useCallback(() => {
    const now = Date.now()
    // Saving on every mouse move is wasteful; every 5 seconds is plenty.
    if (now - lastActivity.current > 5000) sessionStorage.setItem(ACTIVITY_KEY, String(now))
    lastActivity.current = now
  }, [])

  const saveSession = useCallback(({ token, expires_in, user: newUser }) => {
    sessionStorage.setItem(TOKEN_KEY, token)
    sessionStorage.setItem(EXPIRES_KEY, String(Date.now() + expires_in * 1000))
    sessionStorage.setItem(ACTIVITY_KEY, String(Date.now()))
    lastActivity.current = Date.now()
    setAuthToken(token)
    setUser(newUser)
    setNotice(null)
    setStatus('signedIn')
  }, [])

  // On page load: continue the session if it is still valid.
  const restore = useCallback(async () => {
    setStatus('loading')
    const token = sessionStorage.getItem(TOKEN_KEY)
    const expires = Number(sessionStorage.getItem(EXPIRES_KEY))
    const last = Number(sessionStorage.getItem(ACTIVITY_KEY))
    if (!token || expires <= Date.now()) return clearSession()
    if (Date.now() - last >= IDLE_LIMIT_MS) {
      return clearSession('You were logged out after 30 minutes of inactivity.')
    }
    setAuthToken(token)
    lastActivity.current = last
    try {
      const { user: me } = await api('/auth/me')
      if (me.role !== 'admin') return clearSession('Access denied.')
      setUser(me)
      setStatus('signedIn')
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) clearSession()
      else setStatus('offline')
    }
  }, [clearSession])

  useEffect(() => {
    setUnauthorizedHandler((message) => clearSession(message || 'Your session has ended. Please log in again.'))
    restore()
  }, [clearSession, restore])

  const logout = useCallback(async (message = null) => {
    try {
      await api('/auth/logout', { method: 'POST' })
    } catch {
      // still forget the session in this browser
    }
    clearSession(message)
  }, [clearSession])

  // Inactivity watcher (only while logged in).
  useEffect(() => {
    if (status !== 'signedIn') return undefined
    ACTIVITY_EVENTS.forEach((e) => window.addEventListener(e, markActive, { passive: true }))
    const timer = setInterval(() => {
      const idle = Date.now() - lastActivity.current
      if (idle >= IDLE_LIMIT_MS) {
        logout('You were logged out after 30 minutes of inactivity.')
      } else if (Number(sessionStorage.getItem(EXPIRES_KEY)) <= Date.now()) {
        clearSession('Your session has expired. Please log in again.')
      } else {
        setIdleWarning(idle >= IDLE_LIMIT_MS - WARN_BEFORE_MS)
      }
    }, 10_000)
    return () => {
      ACTIVITY_EVENTS.forEach((e) => window.removeEventListener(e, markActive))
      clearInterval(timer)
    }
  }, [status, markActive, logout, clearSession])

  const login = useCallback(async (username, password) => {
    const data = await api('/auth/login', { method: 'POST', body: { username, password, portal: 'admin' } })
    saveSession(data)
  }, [saveSession])

  const refreshUser = useCallback(async () => {
    const { user: me } = await api('/auth/me')
    setUser(me)
  }, [])

  const value = useMemo(() => {
    const signedIn = status === 'signedIn' && !!user
    const needsPassword = signedIn && user.must_change_password
    return {
      status,
      user,
      notice,
      idleWarning,
      signedIn,
      needsPassword,
      needsConsent: signedIn && !needsPassword && user.needs_consent,
      login,
      logout,
      restore,
      saveSession,
      refreshUser,
      stayActive: () => {
        markActive()
        setIdleWarning(false)
      },
    }
  }, [status, user, notice, idleWarning, login, logout, restore, saveSession, refreshUser, markActive])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

// eslint-disable-next-line react/only-export-components -- the hook belongs with its provider
export function useAuth() {
  return useContext(AuthContext)
}
