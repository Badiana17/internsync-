// Student dashboard: today's schedule, the big Time In / Time Out button,
// and OJT progress.
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { api } from '../../../src/api';
import { useLoad } from '../../../src/useLoad';
import { getCurrentLocation } from '../../../src/location';
import { confirm } from '../../../src/confirm';
import { formatDate, formatHours, formatShiftTime, formatTime } from '../../../src/time';
import ProgressRing from '../../../src/components/ProgressRing';
import RecordItem from '../../../src/components/RecordItem';
import LocationCheck from '../../../src/components/LocationCheck';
import ElapsedTimer from '../../../src/components/ElapsedTimer';
import { Button, Card, InfoRow, Loading, Muted, Notice, Screen, Subtitle, Title } from '../../../src/components/ui';
import { spacing } from '../../../src/theme';

export default function StudentDashboard() {
  const { data, error, loading, refreshing, refresh, reload } = useLoad(async () => {
    const [today, { progress }] = await Promise.all([api('/me/today'), api('/me/progress')]);
    return { ...today, progress };
  });
  const [busy, setBusy] = useState(null); // null | 'location' | 'saving'
  const [result, setResult] = useState(null); // { type, text } after time in/out
  const [checkKey, setCheckKey] = useState(0); // bump to re-check "inside / outside"

  function refreshAll() {
    setCheckKey((k) => k + 1);
    refresh();
  }

  async function punch() {
    const action = data.open_record ? 'time-out' : 'time-in';
    setResult(null);
    setBusy('location');
    const { location, problem } = await getCurrentLocation();
    if (!location) {
      const goOn = await confirm(
        'No location',
        `${problem}\n\nYou can continue, but your coordinator will have to review this record before it counts.`,
        'Continue anyway',
      );
      if (!goOn) {
        setBusy(null);
        return;
      }
    }

    setBusy('saving');
    try {
      // Only the location is sent. The SERVER records the time.
      const res = await api(`/attendance/${action}`, { method: 'POST', body: location ?? {} });
      setResult({ type: res.record.status === 'approved' ? 'success' : 'warning', text: res.message });
    } catch (err) {
      setResult({ type: 'error', text: err.message });
    } finally {
      setBusy(null);
      setCheckKey((k) => k + 1);
      reload();
    }
  }

  if (loading) return <Loading />;
  if (!data) {
    return (
      <Screen>
        <Notice type="error">{error}</Notice>
        <Button title="Try again" onPress={reload} />
      </Screen>
    );
  }

  const { today, holiday, is_workday: isWorkday, schedule, company, open_record: open, records, progress } = data;
  const doneToday = records.filter((r) => r.time_out);

  return (
    <Screen refreshing={refreshing} onRefresh={refreshAll}>
      {error ? <Notice type="error">{error}</Notice> : null}

      <Card>
        <Muted>Today</Muted>
        <Title>{formatDate(today)}</Title>
        {holiday ? <Notice type="info">Holiday: {holiday}</Notice> : null}
        <InfoRow
          label="Schedule"
          value={isWorkday ? `${formatShiftTime(schedule.shift_start)} – ${formatShiftTime(schedule.shift_end)}` : 'No work scheduled'}
        />
        <InfoRow
          label="Status"
          value={
            open
              ? `Timed in at ${formatTime(open.time_in)}${open.work_date !== today ? ` (${formatDate(open.work_date, { year: false })})` : ''}`
              : doneToday.length
                ? 'Timed out'
                : 'Not timed in yet'
          }
        />
      </Card>

      {open ? <ElapsedTimer timeIn={open.time_in} shiftEnd={schedule?.shift_end} /> : null}
      {company ? <LocationCheck company={company} refreshKey={checkKey} /> : null}

      <Button
        big
        title={open ? 'TIME OUT' : 'TIME IN'}
        variant={open ? 'danger' : 'success'}
        onPress={punch}
        loading={!!busy}
      />
      {busy ? (
        <Muted style={styles.center}>{busy === 'location' ? 'Getting your location…' : 'Saving…'}</Muted>
      ) : null}
      {!isWorkday && !open ? (
        <Muted style={styles.center}>
          Today is not a scheduled workday. You can still time in, but your coordinator will review it.
        </Muted>
      ) : null}
      {result ? <Notice type={result.type}>{result.text}</Notice> : null}

      <Card>
        <Subtitle>My OJT progress</Subtitle>
        <View style={styles.progressRow}>
          <ProgressRing percent={progress.progress_percent} />
          <View style={styles.progressInfo}>
            <Muted>Rendered</Muted>
            <Title>{formatHours(progress.rendered_hours)} h</Title>
            <Muted>of {progress.required_hours} required hours</Muted>
          </View>
        </View>
        <InfoRow label="Remaining" value={`${formatHours(progress.remaining_hours)} h`} />
        {progress.pending_review_hours > 0 ? (
          <InfoRow label="Waiting for review" value={`${formatHours(progress.pending_review_hours)} h`} />
        ) : null}
        <InfoRow
          label="Projected finish"
          value={
            progress.completed
              ? 'Completed! 🎉'
              : progress.projected_completion_date
                ? formatDate(progress.projected_completion_date)
                : 'No schedule yet'
          }
        />
      </Card>

      {records.length ? (
        <>
          <Subtitle>Today's records</Subtitle>
          {records.map((r) => <RecordItem key={r.id} record={r} />)}
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { textAlign: 'center' },
  progressRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg, marginVertical: spacing.sm },
  progressInfo: { flex: 1, gap: 2 },
});
