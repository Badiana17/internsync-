import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider, useAuth } from '../src/auth';
import WakeBanner from '../src/components/WakeBanner';
import { usePushNotifications } from '../src/notifications';
import { colors } from '../src/theme';

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <StatusBar style="dark" />
        <RootStack />
        <WakeBanner />
      </AuthProvider>
    </SafeAreaProvider>
  );
}

// Which screens exist depends on the login state (Stack.Protected). When the
// state changes (log in, password changed, consent given, log out), screens
// that are no longer allowed disappear and the user is sent to "index",
// which redirects to the right place.
// (This is only for the app's navigation. The SERVER checks every permission.)
function RootStack() {
  const { status, signedIn, needsConsent, ready, user } = useAuth();
  // After login (and consent), register this phone for push notifications.
  usePushNotifications(ready);
  return (
    <Stack screenOptions={{ headerShown: false, headerTintColor: colors.primary }}>
      <Stack.Screen name="index" />

      <Stack.Protected guard={status === 'signedOut'}>
        <Stack.Screen name="login" />
      </Stack.Protected>

      <Stack.Protected guard={signedIn}>
        <Stack.Screen name="change-password" options={{ headerShown: true, title: 'Change password' }} />
      </Stack.Protected>

      <Stack.Protected guard={needsConsent}>
        <Stack.Screen name="consent" />
      </Stack.Protected>

      <Stack.Protected guard={ready && user?.role === 'student'}>
        <Stack.Screen name="student" />
      </Stack.Protected>

      <Stack.Protected guard={ready && user?.role === 'coordinator'}>
        <Stack.Screen name="coordinator" />
      </Stack.Protected>

      <Stack.Protected guard={ready && user?.role === 'admin'}>
        <Stack.Screen name="admin-notice" />
      </Stack.Protected>
    </Stack>
  );
}
