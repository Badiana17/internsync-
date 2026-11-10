// The coordinator's assigned students: today's attendance, progress bars and a
// "behind schedule / on track" badge.
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { api } from '../../../src/api';
import { useLoad } from '../../../src/useLoad';
import { formatHours, formatShiftTime, formatTime } from '../../../src/time';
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
      ? ['log-in-outline', colors.warning, `In since ${formatTime(today.time_in)} · late`]
      : ['log-in-outline', colors.success, `In since ${formatTime(today.time_in)}`],
    done: ['checkmark-done', colors.muted, `Done for today (in ${formatTime(today.time_in)}${today.arrived_late ? ', late' : ''})`],
    late: ['alert-circle', colors.danger, `Not in yet · shift started ${shift}`],
    not_yet: ['time-outline', colors.muted, `Shift starts ${shift}`],
    off: ['moon-outline', colors.muted, 'No shift today'],
  }[today.status];
  if (!look) return null;
  const [icon, color, text] = look;
  return (
    <View style={styles.today}>
      <Ionicons name={icon} size={16} color={color} />
      <Text style={[styles.todayText, today.status === 'late' && { color: colors.danger }]}>{text}</Text>
    </View>
  );
}

// "Behind schedule" (half a day short or more, compared with every scheduled
// shift up to yesterday) or "On track". Only approved hours count.
function Pace({ progress: p }) {
  if (p.completed || p.expected_hours === 0) return null;
  const behind = p.behind_schedule;
  return (
    <View style={[styles.pace, { backgroundColor: behind ? colors.warningSoft : colors.successSoft }]}>
      <Ionicons name={behind ? 'warning' : 'checkmark-circle'} size={16} color={behind ? colors.warning : colors.success} />
      <Text style={styles.paceText}>
        {behind ? `${formatHours(p.behind_hours)} h behind schedule` : 'On track'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pace: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  paceText: { fontSize: 13, fontWeight: '700', color: colors.text },
  today: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  todayText: { fontSize: 14, fontWeight: '600', color: colors.text },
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
