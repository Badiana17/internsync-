// Login session for the whole app (React context).
//
// The token is kept in expo-secure-store (encrypted), never in AsyncStorage.
// The app logs out automatically when the token expires (8 hours), and when
// the server answers 401 (logged out elsewhere, password changed, deactivated).
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { api, ApiError, setAuthToken, setUnauthorizedHandler } from './api';
import { cancelShiftReminders } from './shiftReminders';

const TOKEN_KEY = 'internsync.token';
const EXPIRES_KEY = 'internsync.expires_at';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  // status: 'loading' | 'offline' (can't reach server on startup) | 'signedOut' | 'signedIn'
  const [status, setStatus] = useState('loading');
  const [user, setUser] = useState(null);
  const [notice, setNotice] = useState(null); // message shown on the login screen
  const expiresAt = useRef(null);

  const clearSession = useCallback(async (message = null) => {
    setAuthToken(null);
    expiresAt.current = null;
    await SecureStore.deleteItemAsync(TOKEN_KEY);
    await SecureStore.deleteItemAsync(EXPIRES_KEY);
    setUser(null);
    setNotice(message);
    setStatus('signedOut');
  }, []);

  const saveSession = useCallback(async ({ token, expires_in, user: newUser }) => {
    const expires = Date.now() + expires_in * 1000;
    await SecureStore.setItemAsync(TOKEN_KEY, token);
    await SecureStore.setItemAsync(EXPIRES_KEY, String(expires));
    setAuthToken(token);
    expiresAt.current = expires;
    setUser(newUser);
    setNotice(null);
    setStatus('signedIn');
  }, []);

  // On app start: restore the saved session if it hasn't expired.
  const restore = useCallback(() => {
    return SecureStore.getItemAsync(TOKEN_KEY).then(async (token) => {
      const expires = Number(await SecureStore.getItemAsync(EXPIRES_KEY));
      if (!token || !expires || expires <= Date.now()) {
        await clearSession();
        return;
      }
      setAuthToken(token);
      expiresAt.current = expires;
      const { user: me } = await api('/auth/me');
      setUser(me);
      setStatus('signedIn');
    }).catch(async (err) => {
      if (err instanceof ApiError && err.status === 401) await clearSession();
      else setStatus('offline'); // keep the token; the user can retry
    });
  }, [clearSession]);

  const retryRestore = useCallback(() => {
    setStatus('loading');
    return restore();
  }, [restore]);

  useEffect(() => {
    setUnauthorizedHandler((message) => clearSession(message || 'Your session has expired. Please log in again.'));
    restore();
  }, [clearSession, restore]);

  // Auto-logout when the 8-hour token expires (checked by a timer, and again
  // whenever the app comes back to the foreground, since timers pause in the background).
  useEffect(() => {
    if (status !== 'signedIn' || !expiresAt.current) return undefined;
    const expire = () => clearSession('Your session has expired. Please log in again.');
    const timer = setTimeout(expire, Math.max(0, expiresAt.current - Date.now()));
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && expiresAt.current && expiresAt.current <= Date.now()) expire();
    });
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, [status, clearSession]);

  const login = useCallback(async (username, password) => {
    const data = await api('/auth/login', { method: 'POST', body: { username, password, portal: 'mobile' } });
    await saveSession(data);
  }, [saveSession]);

  const logout = useCallback(async () => {
    try {
      await api('/auth/logout', { method: 'POST' });
    } catch {
      // Even if the server can't be reached, forget the session on this phone.
    }
    // A real logout (not an expired session) also stops the shift reminders.
    await cancelShiftReminders();
    await clearSession();
  }, [clearSession]);

  // Reload the user (e.g. after agreeing to the privacy notice).
  const refreshUser = useCallback(async () => {
    const { user: me } = await api('/auth/me');
    setUser(me);
  }, []);

  const value = useMemo(() => {
    const signedIn = status === 'signedIn' && !!user;
    const needsPassword = signedIn && user.must_change_password;
    const needsConsent = signedIn && !needsPassword && user.needs_consent;
    return {
      status,
      user,
      notice,
      signedIn,
      needsPassword,
      needsConsent,
      ready: signedIn && !needsPassword && !needsConsent, // fully set up: show the role's home
      login,
      logout,
      restore: retryRestore,
      saveSession, // used after a password change (the server returns a new token)
      refreshUser,
    };
  }, [status, user, notice, login, logout, retryRestore, saveSession, refreshUser]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
