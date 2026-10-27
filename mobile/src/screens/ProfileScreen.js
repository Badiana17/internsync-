// Profile tab, shared by students and coordinators.
import { useState } from 'react';
import { Alert } from 'react-native';
import { router } from 'expo-router';
import { useAuth } from '../auth';
import { api } from '../api';
import { useLoad } from '../useLoad';
import { confirm } from '../confirm';
import { getPushStatus, registerForPushNotifications } from '../notifications';
import { Button, Card, InfoRow, Muted, Notice, Screen, Subtitle, Title } from '../components/ui';

const ROLE_NAMES = { student: 'OJT Student', coordinator: 'Coordinator', admin: 'Administrator' };

export default function ProfileScreen() {
  const { user, logout } = useAuth();
  const isStudent = user.role === 'student';
  const { data, error, refreshing, refresh } = useLoad(() => (isStudent ? api('/me/profile') : Promise.resolve(null)));
  const p = data?.profile;
  const [push, setPush] = useState(getPushStatus());
  const [testing, setTesting] = useState(false);

  async function askLogout() {
    if (await confirm('Log out?', 'You will need your password to log in again.', 'Log out', { destructive: true })) {
      await logout();
    }
  }

  async function sendTest() {
    setTesting(true);
    const now = await registerForPushNotifications(); // also retries if it failed before
    setPush(now);
    try {
      if (!now.enabled) {
        Alert.alert('Notifications are off', now.message);
        return;
      }
      const { sent } = await api('/push-tokens/test', { method: 'POST' });
      Alert.alert(
        sent ? 'Test sent' : 'Not sent',
        sent ? 'You should see a notification in a few seconds.' : 'The server could not send it. Try again later.',
      );
    } catch (err) {
      Alert.alert('Error', err.message);
    } finally {
      setTesting(false);
    }
  }

  return (
    <Screen refreshing={refreshing} onRefresh={refresh}>
      <Card>
        <Title>{user.full_name}</Title>
        <InfoRow label="Role" value={ROLE_NAMES[user.role]} />
        <InfoRow label="Username" value={user.username} />
        <InfoRow label="Email" value={user.email} />
      </Card>

      {error ? <Notice type="error">{error}</Notice> : null}
      {p ? (
        <Card>
          <Subtitle>OJT details</Subtitle>
          <InfoRow label="Student no." value={p.student_no} />
          <InfoRow label="Program" value={p.program} />
          <InfoRow label="Required hours" value={`${p.required_hours} h`} />
          <InfoRow label="Company" value={p.company_name ?? 'Not assigned yet'} />
          {p.company_address ? <InfoRow label="Address" value={p.company_address} /> : null}
          <InfoRow label="Coordinator" value={p.coordinator_name ?? 'Not assigned yet'} />
          {p.coordinator_email ? <InfoRow label="Coordinator email" value={p.coordinator_email} /> : null}
        </Card>
      ) : null}

      <Card>
        <Subtitle>Notifications</Subtitle>
        <Muted>{push.message}</Muted>
        <Button title="Send test notification" variant="secondary" onPress={sendTest} loading={testing} />
      </Card>

      <Button title="Change password" variant="secondary" onPress={() => router.push('/change-password')} />
      <Button title="Log out" variant="danger" onPress={askLogout} />
    </Screen>
  );
}
