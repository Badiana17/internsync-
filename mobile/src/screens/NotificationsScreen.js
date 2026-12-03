import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { addNotificationReceivedListener } from 'expo-notifications';
import { api } from '../api';
import { useLoad } from '../useLoad';
import { formatDateTime } from '../time';
import { Button, Card, EmptyState, Loading, Muted, Notice, Screen, StatusBadge, Subtitle } from '../components/ui';
import { spacing } from '../theme';

function canOpen(path) {
  return /^\/(student(?:\/(history|requests))?|coordinator(?:\/(approvals|students\/[1-9]\d*))?)$/.test(path ?? '');
}

export default function NotificationsScreen() {
  const { data, error, loading, refreshing, reload, refresh } = useLoad(() => api('/mobile-account/notifications'));
  const [read, setRead] = useState({});
  const [failure, setFailure] = useState(null);
  const reading = useRef(false);

  useEffect(() => {
    const subscription = addNotificationReceivedListener(reload);
    return () => subscription.remove();
  }, [reload]);

  async function open(item) {
    if (reading.current) return;
    reading.current = true;
    setFailure(null);
    try {
      if (!item.read_at && !read[item.id]) {
        await api(`/mobile-account/notifications/${item.id}/read`, { method: 'PUT' });
        setRead((current) => ({ ...current, [item.id]: true }));
      }
      if (canOpen(item.destination)) router.push(item.destination);
    } catch (err) {
      setFailure(err.message);
    } finally {
      reading.current = false;
    }
  }

  if (loading) return <Loading label="Loading notifications…" />;
  return (
    <Screen onRefresh={refresh} refreshing={refreshing}>
      {error ? <>
        <Notice type="error">{error}</Notice>
        <Button title="Try again" variant="secondary" onPress={reload} />
      </> : null}
      {failure ? <Notice type="error">{failure}</Notice> : null}
      {data?.notifications.length === 0 ? (
        <EmptyState title="No notifications yet" text="New attendance and coordinator updates will appear here." />
      ) : null}
      {data?.notifications.map((item) => {
        const unread = !item.read_at && !read[item.id];
        const interactive = unread || canOpen(item.destination);
        return (
          <Card key={item.id}>
            <Pressable
              disabled={!interactive}
              accessibilityRole={interactive ? 'button' : undefined}
              accessibilityHint={canOpen(item.destination) ? 'Opens the related screen' : unread ? 'Marks this notification as read' : undefined}
              onPress={() => open(item)}
              style={({ pressed }) => [styles.item, pressed && styles.pressed]}
            >
              <View style={styles.header}>
                <Subtitle style={styles.title}>{item.title}</Subtitle>
                {unread ? <StatusBadge status="pending" label="Unread" /> : null}
              </View>
              <Muted>{item.body}</Muted>
              <Muted>{formatDateTime(item.created_at, { year: true })}</Muted>
            </Pressable>
          </Card>
        );
      })}
    </Screen>
  );
}

const styles = StyleSheet.create({
  item: { gap: spacing.sm, minHeight: 44 },
  header: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, alignItems: 'center' },
  title: { flexShrink: 1 },
  pressed: { opacity: 0.75 },
});
