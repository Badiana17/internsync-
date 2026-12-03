import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router, Tabs } from 'expo-router';
import { addNotificationReceivedListener } from 'expo-notifications';
import Ionicons from '@expo/vector-icons/Ionicons';
import { api } from '../api';
import { useAuth } from '../auth';
import { useLoad } from '../useLoad';
import { colors, radius, spacing } from '../theme';

function Brand() {
  return (
    <View style={styles.brand} accessible accessibilityLabel="InternSync">
      <Ionicons name="calendar-outline" size={22} color={colors.primary} />
      <Text style={styles.wordmark}>InternSync</Text>
    </View>
  );
}

export default function AppTabs({ routes }) {
  const { user } = useAuth();
  const { data, reload } = useLoad(() => api('/mobile-account/notifications'));
  const unread = data?.notifications.some((item) => !item.read_at);

  useEffect(() => {
    const subscription = addNotificationReceivedListener(reload);
    return () => subscription.remove();
  }, [reload]);

  return (
    <Tabs screenOptions={{
      headerTitle: Brand,
      headerRight: () => (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={unread ? 'Notifications, unread updates' : 'Notifications'}
          onPress={() => router.push(`/${user.role}/notifications`)}
          style={({ pressed }) => [styles.bell, pressed && styles.bellPressed]}
        >
          <Ionicons name="notifications-outline" size={23} color={colors.text} />
          {unread ? <View style={styles.unread} /> : null}
        </Pressable>
      ),
      headerStyle: styles.bar,
      headerShadowVisible: false,
      tabBarStyle: styles.bar,
      tabBarActiveTintColor: colors.primary,
      tabBarInactiveTintColor: colors.muted,
      tabBarLabelPosition: 'below-icon',
      tabBarLabelStyle: styles.label,
      tabBarHideOnKeyboard: true,
      sceneStyle: { backgroundColor: colors.background },
    }}>
      {routes.map(([name, title, icon]) => (
        <Tabs.Screen
          key={name}
          name={name}
          options={{
            title,
            tabBarAccessibilityLabel: title,
            tabBarIcon: ({ color, focused }) => (
              <View style={[styles.tabIcon, focused && styles.tabActive]}>
                <Ionicons name={icon} size={21} color={color} />
              </View>
            ),
          }}
        />
      ))}
    </Tabs>
  );
}

const styles = StyleSheet.create({
  bar: { backgroundColor: colors.card, borderColor: colors.border, elevation: 0 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  wordmark: { color: colors.text, fontSize: 18, fontWeight: '700' },
  bell: { width: 48, height: 48, marginEnd: spacing.sm, justifyContent: 'center', alignItems: 'center' },
  bellPressed: { opacity: 0.65 },
  unread: { position: 'absolute', width: 9, height: 9, borderRadius: 5, top: 11, right: 12, borderWidth: 1, borderColor: colors.card, backgroundColor: colors.danger },
  label: { fontSize: 11, fontWeight: '600' },
  tabIcon: { width: 42, height: 26, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  tabActive: { backgroundColor: colors.primarySoft },
});
