// Create or change a student's schedule. A change is saved as a NEW version
// that starts on the chosen date; past days keep their old schedule.
import { useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { api, describeError } from '../../../src/api';
import { useLoad } from '../../../src/useLoad';
import { addDays, formatDate, formatDays, formatShiftTime, manilaToday, pickerToHhmm, pickerToYmd, ymdToPicker } from '../../../src/time';
import DateTimeField from '../../../src/components/DateTimeField';
import { Button, Card, Loading, Muted, Notice, Screen, Subtitle } from '../../../src/components/ui';
import { colors, radius, spacing } from '../../../src/theme';

const WEEK = [
  ['mon', 'Mon'], ['tue', 'Tue'], ['wed', 'Wed'], ['thu', 'Thu'], ['fri', 'Fri'], ['sat', 'Sat'], ['sun', 'Sun'],
];

export default function ScheduleForm() {
  const { id } = useLocalSearchParams();
  const { data, error, loading, reload } = useLoad(() => api(`/students/${id}/schedules`));

  if (loading) return <Loading />;
  if (!data) {
    return (
      <Screen>
        <Notice type="error">{error}</Notice>
        <Button title="Try again" onPress={reload} />
      </Screen>
    );
  }
  return <ScheduleEditor key={String(id)} id={id} data={data} error={error} />;
}

function ScheduleEditor({ id, data, error }) {
  const today = manilaToday();
  // Newest version first. A change must start today or later, and after the latest version.
  const latest = data.schedules[0];
  const earliest = latest ? [today, addDays(latest.effective_from, 1)].sort()[1] : null;
  const current = data.schedules.find((s) => s.id === data.current_schedule_id) ?? latest;
  const [days, setDays] = useState(current?.days ?? ['mon', 'tue', 'wed', 'thu', 'fri']);
  const [start, setStart] = useState(() => ymdToPicker(today, current?.shift_start ?? '08:00'));
  const [end, setEnd] = useState(() => ymdToPicker(today, current?.shift_end ?? '17:00'));
  const [from, setFrom] = useState(() => ymdToPicker(earliest ?? today));
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const [submitError, setSubmitError] = useState(null);

  function toggleDay(day) {
    setDays((list) => (list.includes(day) ? list.filter((d) => d !== day) : WEEK.map(([d]) => d).filter((d) => d === day || list.includes(d))));
  }

  async function save() {
    if (saving.current) return;
    if (days.length === 0) return setSubmitError('Pick at least one workday.');
    saving.current = true;
    setBusy(true);
    setSubmitError(null);
    try {
      await api(`/students/${id}/schedules`, {
        method: 'POST',
        body: {
          days,
          shift_start: pickerToHhmm(start),
          shift_end: pickerToHhmm(end),
          effective_from: pickerToYmd(from),
        },
      });
      Alert.alert('Schedule saved', `The new schedule starts on ${formatDate(pickerToYmd(from))}.`);
      router.back();
    } catch (err) {
      saving.current = false;
      setSubmitError(describeError(err));
      setBusy(false);
    }
  }

  const nightShift = pickerToHhmm(end) <= pickerToHhmm(start);

  return (
    <Screen>
      {error ? <Notice type="error">{error}</Notice> : null}

      <Card>
        <Subtitle>Workdays</Subtitle>
        <View style={styles.days}>
          {WEEK.map(([key, label]) => {
            const on = days.includes(key);
            return (
              <Pressable
                key={key}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on, disabled: busy }}
                disabled={busy}
                onPress={() => toggleDay(key)}
                style={[styles.day, on && styles.dayOn]}
              >
                <Text style={[styles.dayText, on && styles.dayTextOn]}>{label}</Text>
              </Pressable>
            );
          })}
        </View>
        <View style={styles.row}>
          <DateTimeField label="Shift start" mode="time" value={start} onChange={setStart} disabled={busy} />
          <DateTimeField label="Shift end" mode="time" value={end} onChange={setEnd} disabled={busy} />
        </View>
        {nightShift ? <Notice type="info">Night shift: it ends the next day.</Notice> : null}
        <DateTimeField
          label="Starts on"
          mode="date"
          value={from}
          onChange={setFrom}
          disabled={busy}
          minimumDate={earliest ? ymdToPicker(earliest) : undefined}
        />
        <Muted>
          {latest
            ? 'Past days keep their old schedule, so earlier attendance is not affected.'
            : 'This is the first schedule, so it can start on an earlier date (when the OJT began).'}
        </Muted>
      </Card>

      {submitError ? <Notice type="error">{submitError}</Notice> : null}
      <Button title="Save schedule" onPress={save} loading={busy} />

      {data?.schedules.length ? (
        <Card>
          <Subtitle>Schedule history</Subtitle>
          {data.schedules.map((s) => (
            <View key={s.id} style={styles.version}>
              <Text style={styles.versionText}>
                {formatDays(s.days)}, {formatShiftTime(s.shift_start)} – {formatShiftTime(s.shift_end)}
              </Text>
              <Muted>
                {formatDate(s.effective_from, { year: false })} → {s.effective_to ? formatDate(s.effective_to, { year: false }) : 'onwards'}
              </Muted>
              {s.id === data.current_schedule_id ? <Text style={styles.current}>Current</Text> : null}
            </View>
          ))}
        </Card>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  days: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  day: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  dayOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  dayText: { fontWeight: '700', color: colors.muted },
  dayTextOn: { color: colors.white },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  version: { gap: 2, paddingVertical: spacing.xs, borderTopWidth: 1, borderTopColor: colors.border },
  versionText: { fontSize: 14, fontWeight: '600', color: colors.text },
  current: { fontSize: 12, fontWeight: '700', color: colors.successText },
});
