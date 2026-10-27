// Create or change a student's schedule. A change is saved as a NEW version
// that starts on the chosen date; past days keep their old schedule.
import { useEffect, useState } from 'react';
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
  const { data, error, loading } = useLoad(() => api(`/students/${id}/schedules`));
  const today = manilaToday();

  const [days, setDays] = useState(['mon', 'tue', 'wed', 'thu', 'fri']);
  const [start, setStart] = useState(ymdToPicker(today, '08:00'));
  const [end, setEnd] = useState(ymdToPicker(today, '17:00'));
  const [from, setFrom] = useState(ymdToPicker(today));
  const [filled, setFilled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState(null);

  // Newest version first. A change must start today or later, and after the latest version.
  const latest = data?.schedules[0];
  const earliest = latest ? [today, addDays(latest.effective_from, 1)].sort()[1] : null;

  // Start the form from the current schedule, once it has loaded.
  useEffect(() => {
    if (!data || filled) return;
    const current = data.schedules.find((s) => s.id === data.current_schedule_id) ?? latest;
    if (current) {
      setDays(current.days);
      setStart(ymdToPicker(today, current.shift_start));
      setEnd(ymdToPicker(today, current.shift_end));
    }
    if (earliest) setFrom(ymdToPicker(earliest));
    setFilled(true);
  }, [data, filled, latest, earliest, today]);

  function toggleDay(day) {
    setDays((list) => (list.includes(day) ? list.filter((d) => d !== day) : WEEK.map(([d]) => d).filter((d) => d === day || list.includes(d))));
  }

  async function save() {
    if (days.length === 0) return setSubmitError('Pick at least one workday.');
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
      setSubmitError(describeError(err));
      setBusy(false);
    }
  }

  if (loading) return <Loading />;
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
              <Pressable key={key} onPress={() => toggleDay(key)} style={[styles.day, on && styles.dayOn]}>
                <Text style={[styles.dayText, on && styles.dayTextOn]}>{label}</Text>
              </Pressable>
            );
          })}
        </View>
        <View style={styles.row}>
          <DateTimeField label="Shift start" mode="time" value={start} onChange={setStart} />
          <DateTimeField label="Shift end" mode="time" value={end} onChange={setEnd} />
        </View>
        {nightShift ? <Notice type="info">Night shift: it ends the next day.</Notice> : null}
        <DateTimeField
          label="Starts on"
          mode="date"
          value={from}
          onChange={setFrom}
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
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  dayOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  dayText: { fontWeight: '700', color: colors.muted },
  dayTextOn: { color: colors.white },
  row: { flexDirection: 'row', gap: spacing.md },
  version: { gap: 2, paddingVertical: spacing.xs, borderTopWidth: 1, borderTopColor: colors.border },
  versionText: { fontSize: 14, fontWeight: '600', color: colors.text },
  current: { fontSize: 12, fontWeight: '700', color: colors.success },
});
