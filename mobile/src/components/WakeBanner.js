// Shown at the top of the app while a request is slow, usually because the
// free Render server is waking up (it can take up to a minute).
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { onSlowChange } from '../api';
import { colors, spacing } from '../theme';

export default function WakeBanner() {
  const [slow, setSlow] = useState(false);
  const insets = useSafeAreaInsets();
  useEffect(() => onSlowChange(setSlow), []);

  if (!slow) return null;
  return (
    <View style={[styles.banner, { paddingTop: insets.top + spacing.sm }]}>
      <ActivityIndicator color={colors.white} size="small" />
      <View style={{ flex: 1 }}>
        <Text style={styles.title}>Waking up the server…</Text>
        <Text style={styles.text}>The first request after a while can take up to a minute. Please wait.</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 100,
    elevation: 100,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.primaryDark,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
  },
  title: { color: colors.white, fontWeight: '700', fontSize: 15 },
  text: { color: colors.white, fontSize: 13, opacity: 0.9 },
});
