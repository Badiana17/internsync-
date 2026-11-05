// Live "time on the clock" while the student is timed in.
// Display only: the phone's clock just counts up from the SERVER's time-in.
// Hours that count are still computed by the server at time-out.
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { formatShiftTime, formatTime } from '../time';
import { colors, radius, spacing } from '../theme';

// 11565 seconds -> "3:12:45"
function formatElapsed(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const sec = String(s % 60).padStart(2, '0');
  return `${h}:${m}:${sec}`;
}

export default function ElapsedTimer({ timeIn, shiftEnd }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  return (
    <View style={styles.box}>
      <Text style={styles.label}>Time on the clock</Text>
      <Text style={styles.clock} accessibilityLabel={`Timed in for ${formatElapsed((now - new Date(timeIn)) / 1000)}`}>
        {formatElapsed((now - new Date(timeIn)) / 1000)}
      </Text>
      <Text style={styles.detail}>
        Since {formatTime(timeIn)}
        {shiftEnd ? ` · shift ends ${formatShiftTime(shiftEnd)}` : ''}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    backgroundColor: colors.primary,
    borderRadius: radius.lg,
    padding: spacing.lg,
    alignItems: 'center',
    gap: 2,
  },
  label: { color: colors.primarySoft, fontSize: 14, fontWeight: '600' },
  clock: { color: colors.white, fontSize: 48, fontWeight: '800', fontVariant: ['tabular-nums'], letterSpacing: 1 },
  detail: { color: colors.primarySoft, fontSize: 14 },
});
