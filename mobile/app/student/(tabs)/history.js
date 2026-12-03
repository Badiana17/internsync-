// Attendance history: a month calendar (one icon per day) and that month's
// records. Tap a day to see only its records; tap a record to request a correction.
import { useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { router } from 'expo-router';
import { api } from '../../../src/api';
import { useLoad } from '../../../src/useLoad';
import { addDays, formatFullDate, manilaToday } from '../../../src/time';
import { calendarStatus, colors, spacing } from '../../../src/theme';
import Calendar from '../../../src/components/Calendar';
import RecordItem from '../../../src/components/RecordItem';
import { Button, Card, EmptyState, Muted, Notice, PageHeading, Screen, Subtitle } from '../../../src/components/ui';

// Records that can be corrected: not already replaced, and not currently open.
function canCorrect(r) {
  if (r.status === 'superseded') return false;
  return !(r.time_out == null && ['approved', 'pending'].includes(r.status));
}

// '2026-11' + 1 -> '2026-12'
const shiftMonth = (month, by) => {
  const d = new Date(`${month}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + by);
  return d.toISOString().slice(0, 7);
};

export default function History() {
  const thisMonth = manilaToday().slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const [selected, setSelected] = useState(manilaToday); // null = whole month

  const { data, error, loading, refreshing, refresh, reload } = useLoad(async () => {
    const lastDay = addDays(`${shiftMonth(month, 1)}-01`, -1);
    const [calendar, { records }] = await Promise.all([
      api(`/me/calendar?month=${month}`),
      api(`/me/attendance?from=${month}-01&to=${lastDay}`),
    ]);
    return { ...calendar, records };
  }, month);

  function goToMonth(by) {
    setSelected(null);
    setMonth((m) => shiftMonth(m, by));
  }

  function requestCorrection(r) {
    router.push({
      pathname: '/student/correction',
      params: { recordId: r.id, workDate: r.work_date, timeIn: r.time_in, timeOut: r.time_out ?? '' },
    });
  }

  const shown = data?.month === month ? data : null;
  const records = (shown?.records ?? []).filter((r) => !selected || r.work_date === selected);
  const selectedDay = shown?.days.find((d) => d.date === selected);

  function reportMissingDay(date) {
    router.push({ pathname: '/student/correction', params: date ? { workDate: date } : {} });
  }

  return (
    <Screen bottomInset={false} refreshing={refreshing} onRefresh={refresh}>
      <PageHeading title="History" description="Attendance records in Philippine time." />
      <Calendar
        month={month}
        days={shown?.days}
        today={shown?.today}
        selected={selected}
        onSelect={setSelected}
        onPrev={() => goToMonth(-1)}
        onNext={() => goToMonth(1)}
        canGoNext={month < thisMonth}
      >
        {error ? (
          <>
            <Notice type="error">{error}</Notice>
            <Button title="Try again" variant="secondary" onPress={reload} />
          </>
        ) : !shown || loading ? (
          <View style={{ alignItems: 'center', padding: spacing.lg, gap: spacing.sm }}>
            <ActivityIndicator color={colors.primary} />
            <Muted>Loading attendance…</Muted>
          </View>
        ) : null}
      </Calendar>

      <Button
        title={selectedDay?.status === 'absent' ? 'Report this missing day' : 'Report a missing day'}
        onPress={() => reportMissingDay(selectedDay?.status === 'absent' ? selectedDay.date : null)}
      />

      {selectedDay && !records.length ? (
        <Card>
          <Subtitle>{formatFullDate(selectedDay.date)}</Subtitle>
          <Muted>{calendarStatus[selectedDay.status]?.label}{selectedDay.holiday ? ` · ${selectedDay.holiday}` : ''}</Muted>
          <Muted>No attendance recorded.</Muted>
        </Card>
      ) : null}
      {selectedDay?.holiday && records.length > 0 ? <Notice title="Holiday">{selectedDay.holiday}</Notice> : null}
      {!selectedDay && records.length > 0 ? <Subtitle>Monthly records</Subtitle> : null}

      {shown && records.length === 0 && !selectedDay ? <EmptyState text="No attendance this month." /> : null}
      {records.map((r) => (
        <RecordItem key={r.id} record={r} detailed onPress={canCorrect(r) ? () => requestCorrection(r) : undefined} />
      ))}
      {selectedDay ? <Button title="Show whole month" variant="secondary" onPress={() => setSelected(null)} /> : null}
    </Screen>
  );
}
