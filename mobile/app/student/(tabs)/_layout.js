import { useEffect } from 'react';
import { AppState } from 'react-native';
import { Tabs } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { colors } from '../../../src/theme';
import { syncShiftReminders } from '../../../src/shiftReminders';

const icon = (name) => ({ color, size }) => <Ionicons name={name} color={color} size={size} />;

export default function StudentTabs() {
  // Refresh the "your shift starts soon" reminders now and whenever the app is reopened.
  useEffect(() => {
    syncShiftReminders();
    const sub = AppState.addEventListener('change', (state) => state === 'active' && syncShiftReminders());
    return () => sub.remove();
  }, []);

  return (
    <Tabs screenOptions={{ tabBarActiveTintColor: colors.primary, headerTitleStyle: { fontWeight: '700' } }}>
      <Tabs.Screen name="index" options={{ title: 'Today', tabBarIcon: icon('home-outline') }} />
      <Tabs.Screen name="history" options={{ title: 'History', tabBarIcon: icon('time-outline') }} />
      <Tabs.Screen name="requests" options={{ title: 'My requests', tabBarIcon: icon('document-text-outline') }} />
      <Tabs.Screen name="profile" options={{ title: 'Profile', tabBarIcon: icon('person-outline') }} />
    </Tabs>
  );
}
