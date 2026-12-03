// Profile tab, shared by students and coordinators.
import { useCallback, useRef, useState } from 'react';
import { AppState, Image, Linking, StyleSheet, Text, View } from 'react-native';
import { launchImageLibraryAsync } from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { File } from 'expo-file-system';
import { router, useFocusEffect } from 'expo-router';
import { useAuth } from '../auth';
import { api } from '../api';
import { useLoad } from '../useLoad';
import { confirm } from '../confirm';
import { getNotificationPermission, getPushStatus, onPushStatusChange, registerForPushNotifications } from '../notifications';
import { Button, Card, Divider, InfoRow, Muted, Notice, PageHeading, Screen, StatusBadge, Subtitle } from '../components/ui';
import { colors, radius, spacing } from '../theme';

const ROLE_NAMES = { student: 'OJT Student', coordinator: 'Coordinator', admin: 'Administrator' };

export default function ProfileScreen() {
  const { user, logout } = useAuth();
  const isStudent = user.role === 'student';
  const { data, error, loading, refreshing, refresh, reload } = useLoad(() => (isStudent ? api('/me/profile') : Promise.resolve(null)));
  const p = data?.profile;
  const photoLoad = useLoad(() => api('/mobile-account/profile-photo'));
  const [photoOverride, setPhotoOverride] = useState(undefined);
  const [photoNotice, setPhotoNotice] = useState(null);
  const photo = photoOverride === undefined ? photoLoad.data?.photo : photoOverride;
  const [push, setPush] = useState(getPushStatus);
  const [permission, setPermission] = useState(null);
  const [busy, setBusy] = useState(null);
  const [notice, setNotice] = useState(null);
  const [logoutError, setLogoutError] = useState(null);
  const working = useRef(false);
  const initials = user.full_name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((part) => Array.from(part)[0]).join('').toUpperCase();

  useFocusEffect(useCallback(() => {
    let active = true;
    async function readPermission() {
      const allowed = await getNotificationPermission();
      if (active) setPermission(allowed);
    }
    setPush(getPushStatus());
    const unsubscribe = onPushStatusChange((next) => {
      setPush(next);
      readPermission();
    });
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') readPermission();
    });
    readPermission();
    return () => {
      active = false;
      subscription.remove();
      unsubscribe();
    };
  }, []));

  async function askLogout() {
    if (working.current) return;
    working.current = true;
    setLogoutError(null);
    try {
      if (await confirm('Log out?', 'You will need your password to log in again.', 'Log out', { destructive: true })) {
        setBusy('logout');
        await logout();
      }
    } catch (err) {
      setLogoutError(err.message);
    } finally {
      working.current = false;
      setBusy(null);
    }
  }

  async function sendTest() {
    if (working.current) return;
    working.current = true;
    setBusy('test');
    setNotice(null);
    try {
      const now = await registerForPushNotifications();
      if (!now.enabled) {
        setNotice({ type: 'warning', text: 'Test notification wasn’t sent.' });
        return;
      }
      const { sent } = await api('/push-tokens/test', { method: 'POST' });
      setNotice(sent
        ? { type: 'success', text: 'Test sent. Look for a notification in a few seconds.' }
        : { type: 'error', text: 'The test could not be sent. Please try again.' });
    } catch (err) {
      setNotice({ type: 'error', text: err.message });
    } finally {
      working.current = false;
      setBusy(null);
    }
  }

  async function openSettings() {
    try {
      await Linking.openSettings();
    } catch {
      setNotice({ type: 'warning', text: 'Open your device settings and choose InternSync to manage notifications.' });
    }
  }

  async function changePhoto(remove = false) {
    if (working.current) return;
    working.current = true;
    setPhotoNotice(null);
    try {
      const endpoint = '/mobile-account/profile-photo';
      if (remove) {
        if (!await confirm('Remove profile photo?', 'Your initials will appear on your profile.', 'Remove', { destructive: true })) return;
        setBusy('photo');
        await api(endpoint, { method: 'DELETE' });
        setPhotoOverride(null);
        setPhotoNotice({ type: 'success', text: 'Profile photo removed.' });
        return;
      }
      const selected = await launchImageLibraryAsync({ mediaTypes: ['images'] });
      if (selected.canceled) return;
      setBusy('photo');
      const asset = selected.assets[0];
      const image = await ImageManipulator.manipulate(asset.uri)
        .resize(asset.width >= asset.height ? { width: 320 } : { height: 320 })
        .renderAsync();
      const jpeg = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.75, base64: true });
      try {
        const response = await api(endpoint, { method: 'PUT', body: { photo: jpeg.base64 } });
        setPhotoOverride(response.photo);
        setPhotoNotice({ type: 'success', text: 'Profile photo updated.' });
      } finally {
        try { new File(jpeg.uri).delete(); } catch { /* The cache can clean up the temporary file. */ }
      }
    } catch (err) {
      setPhotoNotice({ type: 'error', text: err.status === 404 ? 'Photo uploads aren’t available on this server yet.' : err.message });
    } finally {
      working.current = false;
      setBusy(null);
    }
  }

  const notificationsEnabled = push.enabled && permission !== false;

  return (
    <Screen bottomInset={false} refreshing={refreshing} onRefresh={refresh}>
      <PageHeading title="Profile" />
      <Card>
        <View style={styles.identity}>
          {photo ? (
            <Image source={{ uri: `data:image/jpeg;base64,${photo}` }} style={styles.photo} accessibilityLabel="Profile photo" />
          ) : (
            <View style={styles.avatar} accessible={false}><Text style={styles.initials}>{initials}</Text></View>
          )}
          <View style={styles.name}>
            <Subtitle>{user.full_name}</Subtitle>
            <Muted>{ROLE_NAMES[user.role]}</Muted>
          </View>
        </View>
        <View style={styles.photoActions}>
          <Button
            title={busy === 'photo' ? 'Saving photo…' : photo ? 'Change photo' : 'Upload photo'}
            onPress={() => changePhoto()}
            variant="secondary"
            loading={busy === 'photo'}
            disabled={!!busy || photoLoad.loading}
          />
          {photo ? <Button title="Remove photo" onPress={() => changePhoto(true)} variant="destructive" disabled={!!busy} /> : null}
        </View>
        {photoNotice ? <Notice type={photoNotice.type}>{photoNotice.text}</Notice> : null}
        {photoLoad.error && !photoNotice && !photo ? <Muted>Profile photo is temporarily unavailable.</Muted> : null}
      </Card>
      <Card>
        <Subtitle>Personal information</Subtitle>
        <Divider />
        <InfoRow label="Username" value={user.username} />
        <InfoRow label="Email" value={user.email} />
      </Card>

      {isStudent ? (
        <Card>
          <Subtitle>OJT details</Subtitle>
          <Divider />
          {error ? (
            <>
              <Notice type="error">{error}</Notice>
              <Button title="Reload OJT details" variant="secondary" onPress={reload} />
            </>
          ) : null}
          {loading ? <Muted>Loading OJT details…</Muted> : null}
          {p ? (
            <>
              <InfoRow label="Student number" value={p.student_no} />
              <InfoRow label="Program" value={p.program} />
              <InfoRow label="Required hours" value={`${p.required_hours} h`} />
              <InfoRow label="Company" value={p.company_name ?? 'Not assigned yet'} />
              {p.company_address ? <InfoRow label="Company address" value={p.company_address} /> : null}
              <InfoRow label="Coordinator" value={p.coordinator_name ?? 'Not assigned yet'} />
              <InfoRow label="Coordinator email" value={p.coordinator_email ?? 'Unavailable'} />
            </>
          ) : !loading && !error ? <Muted>OJT details are unavailable.</Muted> : null}
        </Card>
      ) : null}

      <Card>
        <View style={styles.sectionHead}>
          <Subtitle>Notifications</Subtitle>
          {notificationsEnabled ? <StatusBadge status="approved" label="On" /> : null}
        </View>
        <Muted>{permission === false ? 'Notifications are off in your device settings.' : push.message}</Muted>
        <Button title="Notification settings" variant="secondary" onPress={openSettings} disabled={!!busy} />
        <Button
          title={busy === 'test' ? 'Sending test…' : 'Send test notification'}
          variant="secondary"
          onPress={sendTest}
          loading={busy === 'test'}
          disabled={!!busy}
        />
        {notice ? <Notice type={notice.type}>{notice.text}</Notice> : null}
      </Card>

      <Card>
        <Subtitle>Account settings</Subtitle>
        <Divider />
        {logoutError ? <Notice type="error">{logoutError}</Notice> : null}
        <Button title="Change password" variant="secondary" onPress={() => router.push('/change-password')} disabled={!!busy} />
        <Button
          title={busy === 'logout' ? 'Logging out…' : 'Log out'}
          variant="destructive"
          onPress={askLogout}
          loading={busy === 'logout'}
          disabled={!!busy}
        />
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  identity: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  avatar: { width: 56, height: 56, borderRadius: radius.lg, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  photo: { width: 56, height: 56, borderRadius: radius.lg, backgroundColor: colors.primarySoft },
  photoActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  initials: { fontSize: 17, fontWeight: '700', color: colors.primaryDark },
  name: { flex: 1, gap: spacing.xs },
  sectionHead: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: spacing.xs },
});
