// "Am I at my company?" preview on the Today screen, before time-in/out.
// The distance is worked out ON THE PHONE and nothing is sent or saved, so the
// privacy notice ("GPS only at time in / time out") stays true.
// The server still makes the real check when the student taps Time In.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { getCurrentLocation } from '../location';
import { distanceMeters, formatDistance } from '../geo';
import { colors, radius, spacing } from '../theme';

// company: { name, latitude, longitude, radius_m }
export default function LocationCheck({ company, action }) {
  const [state, setState] = useState({ checking: true }); // { checking } | { distance } | { problem }
  const request = useRef(0);

  // On open: a recent position is fine (fast, no pop-up). The refresh button
  // always asks for a fresh GPS fix, in case the recent one was stale.
  const check = useCallback(({ fresh = false } = {}) => {
    const id = ++request.current;
    getCurrentLocation({ preferRecent: !fresh }).then(({ location, problem }) => {
      if (id !== request.current) return;
      setState(location
        ? { distance: distanceMeters(location.latitude, location.longitude, company.latitude, company.longitude) }
        : { problem });
    });
  }, [company.latitude, company.longitude]);

  useEffect(() => {
    check();
    return () => { request.current += 1; };
  }, [check]);

  const review = `You can still ${action}. Your coordinator will review the record before it counts.`;
  let look;
  if (state.checking) {
    look = { fg: colors.muted, bg: colors.background, title: 'Checking location…' };
  } else if (state.problem) {
    look = {
      fg: colors.warningText, bg: colors.warningSoft,
      title: 'Location not available',
      detail: `${state.problem} ${review}`,
    };
  } else if (state.distance <= company.radius_m) {
    look = {
      fg: colors.successText, bg: colors.background,
      title: 'Inside assigned location',
      detail: `${formatDistance(state.distance)} from ${company.name} · ${company.radius_m} m radius`,
    };
  } else {
    look = {
      fg: colors.warningText, bg: colors.warningSoft,
      title: 'Outside assigned location',
      detail: `You’re ${formatDistance(state.distance)} from ${company.name}. The allowed radius is ${company.radius_m} m. ${review}`,
    };
  }

  return (
    <View style={[styles.box, { backgroundColor: look.bg }]}>
      <View style={styles.text} accessibilityLiveRegion="polite">
        <Text style={[styles.title, { color: look.fg }]}>{look.title}</Text>
        {look.detail ? <Text style={styles.detail}>{look.detail}</Text> : null}
      </View>
      {state.checking ? <ActivityIndicator size="small" color={colors.primary} /> : (
        <Pressable
          style={styles.refresh}
          onPress={() => {
            setState({ checking: true });
            check({ fresh: true });
          }}
          accessibilityRole="button"
          accessibilityLabel="Check my location again"
        >
          <Ionicons name="refresh-outline" size={20} color={colors.primary} />
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  text: { flex: 1, gap: 2 },
  title: { fontSize: 14, fontWeight: '700' },
  detail: { fontSize: 13, lineHeight: 19, color: colors.text },
  refresh: { width: 44, height: 44, justifyContent: 'center', alignItems: 'center' },
});
