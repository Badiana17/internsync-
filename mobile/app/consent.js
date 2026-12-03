// Data Privacy Act (RA 10173) notice, shown once before using the app.
// The text comes from the server, so every app shows the same version.
import { useRef, useState } from 'react';
import { router } from 'expo-router';
import { Text } from 'react-native';
import { useAuth } from '../src/auth';
import { api, describeError } from '../src/api';
import { useLoad } from '../src/useLoad';
import { Button, Card, Loading, Notice, Screen, Title } from '../src/components/ui';
import { colors } from '../src/theme';

export default function Consent() {
  const { refreshUser, logout } = useAuth();
  const { data, error, loading, reload } = useLoad(() => api('/consent'));
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState(null);
  const submitting = useRef(false);

  async function agree() {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setSubmitError(null);
    try {
      await api('/consent', { method: 'POST', body: { consent_version: data.consent_version, agree: true } });
      await refreshUser();
      router.replace('/');
    } catch (err) {
      submitting.current = false;
      setSubmitError(describeError(err));
      setBusy(false);
      if (err.status === 409) reload(); // the notice was updated: show the new one
    }
  }

  if (loading) return <Loading />;
  return (
    <Screen safeTop>
      <Title>Data Privacy Notice</Title>
      {error ? <Notice type="error">{error}</Notice> : null}
      {data ? (
        <Card>
          <Text style={{ fontSize: 15, lineHeight: 22, color: colors.text }}>{data.text}</Text>
        </Card>
      ) : null}
      {submitError ? <Notice type="error">{submitError}</Notice> : null}
      <Button title="I agree" onPress={agree} loading={busy} disabled={!data} />
      <Button title="I don't agree (log out)" variant="destructive" onPress={logout} disabled={busy} />
    </Screen>
  );
}
