import { Stack } from 'expo-router';
import { colors } from '../../src/theme';

// The student's tabs, plus screens that open on top of them.
export default function StudentLayout() {
  return (
    <Stack screenOptions={{ headerTintColor: colors.primary }}>
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="correction" options={{ title: 'Request a correction' }} />
    </Stack>
  );
}
