// The coordinator's assigned students, with progress bars.
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { api } from '../../../src/api';
import { useLoad } from '../../../src/useLoad';
import { formatHours } from '../../../src/time';
import { EmptyState, Loading, Muted, Notice, ProgressBar, Screen } from '../../../src/components/ui';
import { colors, radius, spacing } from '../../../src/theme';

export default function MyStudents() {
  const { data, error, loading, refreshing, refresh } = useLoad(() => api('/students'));

  if (loading) return <Loading />;
  return (
    <Screen refreshing={refreshing} onRefresh={refresh}>
      {error ? <Notice type="error">{error}</Notice> : null}
      {data?.students.length === 0 ? <EmptyState text="No students are assigned to you yet." /> : null}
      {data?.students.map((s) => {
        const p = s.progress;
        const waiting = s.pending_corrections + s.flagged_records;
        return (
          <Pressable
            key={s.id}
            onPress={() => router.push(`/coordinator/students/${s.id}`)}
            style={({ pressed }) => [styles.card, pressed && { opacity: 0.85 }]}
          >
            <View style={styles.top}>
              <Text style={styles.name}>{s.full_name}</Text>
              <Text style={styles.percent}>{Math.round(p.progress_percent)}%</Text>
            </View>
            <Muted>
              {s.student_no} · {s.company_name ?? 'No company yet'}
              {s.is_active ? '' : ' · DEACTIVATED'}
            </Muted>
            <ProgressBar percent={p.progress_percent} />
            <Muted>
              {formatHours(p.rendered_hours)} of {p.required_hours} h · {formatHours(p.remaining_hours)} h left
            </Muted>
            {waiting > 0 ? (
              <Text style={styles.waiting}>
                {waiting} item{waiting > 1 ? 's' : ''} waiting for your review
              </Text>
            ) : null}
          </Pressable>
        );
      })}
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  name: { fontSize: 16, fontWeight: '700', color: colors.text },
  percent: { fontSize: 16, fontWeight: '800', color: colors.primary },
  waiting: { color: colors.warning, fontWeight: '700' },
});
