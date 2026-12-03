// The coordinator's assigned students: today's attendance, progress bars and a
// "behind schedule / on track" badge.
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { api } from '../../../src/api';
import { useLoad } from '../../../src/useLoad';
import { formatHours, formatShiftTime, formatTime } from '../../../src/time';
import { Button, EmptyState, Loading, Muted, Notice, PageHeading, ProgressBar, Screen } from '../../../src/components/ui';
import { colors, radius, spacing } from '../../../src/theme';

export default function MyStudents() {
  const { data, error, loading, refreshing, refresh, reload } = useLoad(() => api('/students'));

  if (loading) return <Loading label="Loading assigned students…" />;
  return (
    <Screen bottomInset={false} refreshing={refreshing} onRefresh={refresh}>
      <PageHeading title="My Students" description="Attendance and OJT progress for your assigned students." />
      {error ? (
        <>
          <Notice type="error">{error}</Notice>
          <Button title="Try again" variant="secondary" onPress={reload} />
        </>
      ) : null}
      {data?.students.length === 0 ? <EmptyState text="No students are assigned to you yet." /> : null}
      {data?.students.map((s) => {
        const p = s.progress;
        const waiting = s.pending_corrections + s.flagged_records;
        return (
          <Pressable
            key={s.id}
            onPress={() => router.push(`/coordinator/students/${s.id}`)}
            accessibilityRole="button"
            accessibilityHint="Opens the student’s attendance and schedule"
            style={({ pressed }) => [styles.card, pressed && { opacity: 0.85 }]}
          >
            <View style={styles.top}>
              <Text style={styles.name}>{s.full_name}</Text>
              <Text style={styles.percent}>{Math.round(p.progress_percent)}%</Text>
            </View>
            <Muted>
              {s.student_no} · {s.company_name ?? 'No company yet'}
              {s.is_active ? '' : ' · Deactivated'}
            </Muted>
            <TodayStatus today={s.today} />
            <ProgressBar percent={p.progress_percent} />
            <Muted>
              {formatHours(p.rendered_hours)} of {p.required_hours} h · {formatHours(p.remaining_hours)} h left
            </Muted>
            <Pace progress={p} />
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

// Today at a glance: in (and whether late), done, not in yet, or no shift.
function TodayStatus({ today }) {
  if (!today) return null;
  const shift = today.shift_start ? formatShiftTime(today.shift_start) : null;
  const look = {
    timed_in: today.arrived_late
      ? [colors.warningText, `In since ${formatTime(today.time_in)} · late`]
      : [colors.successText, `In since ${formatTime(today.time_in)}`],
    done: [colors.muted, `Done for today (in ${formatTime(today.time_in)}${today.arrived_late ? ', late' : ''})`],
    late: [colors.warningText, `Not in yet · shift started ${shift}`],
    not_yet: [colors.muted, `Shift starts ${shift}`],
    off: [colors.muted, 'No shift today'],
  }[today.status];
  if (!look) return null;
  const [color, text] = look;
  return <Text style={[styles.todayText, { color }]}>{text}</Text>;
}

// "Behind schedule" (half a day short or more, compared with every scheduled
// shift up to yesterday) or "On track". Only approved hours count.
function Pace({ progress: p }) {
  if (p.completed || p.expected_hours === 0) return null;
  const behind = p.behind_schedule;
  return (
    <Text style={[styles.paceText, { color: behind ? colors.warningText : colors.successText }]}>
      {behind ? `${formatHours(p.behind_hours)} h behind schedule` : 'On track'}
    </Text>
  );
}

const styles = StyleSheet.create({
  paceText: { fontSize: 13, fontWeight: '600' },
  todayText: { fontSize: 14, fontWeight: '600', color: colors.text },
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  top: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, justifyContent: 'space-between', alignItems: 'center' },
  name: { flexShrink: 1, fontSize: 17, fontWeight: '700', color: colors.text },
  percent: { fontSize: 15, fontWeight: '700', color: colors.primary },
  waiting: { color: colors.warningText, fontWeight: '600' },
});
