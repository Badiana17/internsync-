import { useEffect } from 'react';
import { AppState } from 'react-native';
import AppTabs from '../../../src/components/AppTabs';
import { syncShiftReminders } from '../../../src/shiftReminders';

const routes = [
  ['index', 'Today', 'home-outline'],
  ['history', 'History', 'calendar-outline'],
  ['requests', 'My Requests', 'document-text-outline'],
  ['profile', 'Profile', 'person-outline'],
];

export default function StudentTabs() {
  // Refresh the "your shift starts soon" reminders now and whenever the app is reopened.
  useEffect(() => {
    syncShiftReminders();
    const sub = AppState.addEventListener('change', (state) => state === 'active' && syncShiftReminders());
    return () => sub.remove();
  }, []);

  return <AppTabs routes={routes} />;
}
