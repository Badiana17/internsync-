// Start screen: waits for the saved session to load, then sends the user
// to the right place for their login state and role.
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { Redirect } from 'expo-router';
import { useAuth } from '../src/auth';
import { Button, Muted } from '../src/components/ui';
import { colors, spacing } from '../src/theme';

export default function Index() {
  const { status, signedIn, needsPassword, needsConsent, user, restore, logout } = useAuth();

  if (status === 'loading') {
    return (
      <View style={styles.center}>
        <Text style={styles.brand}>InternSync</Text>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }
  if (status === 'offline') {
    return (
      <View style={styles.center}>
        <Text style={styles.brand}>InternSync</Text>
        <Muted style={{ textAlign: 'center' }}>Can’t reach the server. Check your internet connection.</Muted>
        <Button title="Try again" onPress={restore} />
        <Button title="Log out" variant="secondary" onPress={logout} />
      </View>
    );
  }
  if (!signedIn) return <Redirect href="/login" />;
  if (needsPassword) return <Redirect href="/change-password" />;
  if (needsConsent) return <Redirect href="/consent" />;
  if (user.role === 'student') return <Redirect href="/student" />;
  if (user.role === 'coordinator') return <Redirect href="/coordinator" />;
  return <Redirect href="/admin-notice" />;
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.lg,
    padding: spacing.xl,
    backgroundColor: colors.background,
  },
  brand: { fontSize: 32, fontWeight: '800', color: colors.primary },
});
