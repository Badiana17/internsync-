import { Stack } from 'expo-router';
import { stackHeader } from '../../src/theme';

// The coordinator's tabs, plus screens that open on top of them.
export default function CoordinatorLayout() {
  return (
    <Stack screenOptions={stackHeader}>
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="students/[id]" options={{ title: 'Student' }} />
      <Stack.Screen name="schedule/[id]" options={{ title: 'Schedule' }} />
      <Stack.Screen name="evaluation/[id]" options={{ title: 'OJT Evaluation' }} />
      <Stack.Screen name="notifications" options={{ title: 'Notifications' }} />
    </Stack>
  );
}
