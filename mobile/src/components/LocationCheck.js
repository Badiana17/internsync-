// "Am I at my company?" preview on the Today screen, before time-in/out.
// The distance is worked out ON THE PHONE and nothing is sent or saved, so the
// privacy notice ("GPS only at time in / time out") stays true.
// The server still makes the real check when the student taps Time In.
import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { getCurrentLocation } from '../location';
import { distanceMeters, formatDistance } from '../geo';
import { colors, radius, spacing } from '../theme';

// company: { name, latitude, longitude, radius_m }. Change refreshKey to check again.
export default function LocationCheck({ company, refreshKey }) {
  const [state, setState] = useState({ checking: true }); // { checking } | { distance } | { problem }

  // On open: a recent position is fine (fast, no pop-up). The refresh button
  // always asks for a fresh GPS fix, in case the recent one was stale.
  const check = useCallback(async ({ fresh = false } = {}) => {
    setState({ checking: true });
    const { location, problem } = await getCurrentLocation({ preferRecent: !fresh });
    if (!location) return setState({ problem });
    setState({ distance: distanceMeters(location.latitude, location.longitude, company.latitude, company.longitude) });
  }, [company.latitude, company.longitude]);

  useEffect(() => {
    check();
  }, [check, refreshKey]);

  let look;
  if (state.checking) {
    look = { icon: 'locate-outline', fg: colors.muted, bg: colors.card, title: 'Checking your location…', detail: null };
  } else if (state.problem) {
    look = {
      icon: 'location-outline', fg: colors.muted, bg: colors.card,
      title: 'Location not available',
      detail: `${state.problem} You can still time in, but your coordinator will review it.`,
    };
  } else if (state.distance <= company.radius_m) {
    look = {
      icon: 'checkmark-circle', fg: colors.success, bg: colors.successSoft,
      title: `You're inside the ${company.name} area`,
      detail: `${formatDistance(state.distance)} from the company · area is ${company.radius_m} m`,
    };
  } else {
    look = {
      icon: 'warning', fg: colors.warning, bg: colors.warningSoft,
      title: `You're ${formatDistance(state.distance)} from ${company.name}`,
      detail: `Outside the ${company.radius_m} m area. You can still time in, but your coordinator will review it.`,
    };
  }

  return (
    <View style={[styles.box, { backgroundColor: look.bg }]}>
      <Ionicons name={look.icon} size={26} color={look.fg} />
      <View style={styles.text}>
        <Text style={styles.title}>{look.title}</Text>
        {look.detail ? <Text style={styles.detail}>{look.detail}</Text> : null}
      </View>
      {state.checking ? null : (
        <Pressable onPress={() => check({ fresh: true })} hitSlop={10} accessibilityRole="button" accessibilityLabel="Check my location again">
          <Ionicons name="refresh" size={22} color={colors.primary} />
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
  },
  text: { flex: 1, gap: 2 },
  title: { fontSize: 15, fontWeight: '700', color: colors.text },
  detail: { fontSize: 13, color: colors.muted },
});
