// Used two ways:
// - FORCED on first login (temporary password from the admin), and
// - voluntarily, from the Profile screen.
import { useRef, useState } from 'react';
import { Alert } from 'react-native';
import { router } from 'expo-router';
import { useAuth } from '../src/auth';
import { api, describeError } from '../src/api';
import { Button, Card, Field, Muted, Notice, Screen } from '../src/components/ui';

export default function ChangePassword() {
  const { user, saveSession, logout } = useAuth();
  const forced = !!user?.must_change_password;
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirmNext, setConfirmNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const saving = useRef(false);

  async function submit() {
    if (saving.current) return;
    if (!current) return setError('Enter your current password.');
    if (next.length < 8) return setError('The new password must be at least 8 characters.');
    if (next !== confirmNext) return setError('The new passwords do not match.');
    saving.current = true;
    setBusy(true);
    setError(null);
    try {
      const data = await api('/auth/change-password', {
        method: 'POST',
        body: { current_password: current, new_password: next },
      });
      await saveSession(data); // the server gives this phone a fresh token
      if (forced) {
        router.replace('/'); // continue to the privacy notice / home
      } else {
        Alert.alert('Password changed', 'Your other devices have been logged out.');
        router.back();
      }
    } catch (err) {
      saving.current = false;
      setError(describeError(err));
      setBusy(false);
    }
  }

  return (
    <Screen>
      {forced ? (
        <Notice type="info">
          Welcome, {user.full_name}! Please replace the temporary password from your administrator with your own.
        </Notice>
      ) : null}
      <Card>
        <Field
          label={forced ? 'Temporary password' : 'Current password'}
          value={current}
          onChangeText={setCurrent}
          secureTextEntry
          autoComplete="current-password"
          editable={!busy}
        />
        <Field label="New password" value={next} onChangeText={setNext} secureTextEntry autoComplete="new-password" editable={!busy} />
        <Field label="Repeat new password" value={confirmNext} onChangeText={setConfirmNext} secureTextEntry editable={!busy} />
        <Muted>At least 8 characters.</Muted>
        {error ? <Notice type="error">{error}</Notice> : null}
        <Button title={busy ? 'Saving password…' : 'Save new password'} onPress={submit} loading={busy} />
      </Card>
      {forced ? <Button title="Log out" variant="destructive" onPress={logout} disabled={busy} /> : null}
    </Screen>
  );
}
