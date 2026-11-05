// Attendance history: a month calendar (one icon per day) and that month's
// records. Tap a day to see only its records; tap a record to request a correction.
import { useEffect, useRef, useState } from 'react';
import { router } from 'expo-router';
import { api } from '../../../src/api';
import { useLoad } from '../../../src/useLoad';
import { addDays, formatDate, manilaToday } from '../../../src/time';
import { calendarStatus } from '../../../src/theme';
import Calendar from '../../../src/components/Calendar';
import RecordItem from '../../../src/components/RecordItem';
import { Button, EmptyState, Loading, Muted, Notice, Screen, Subtitle } from '../../../src/components/ui';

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
  const [selected, setSelected] = useState(null); // 'YYYY-MM-DD' or null = whole month

  const { data, error, loading, refreshing, refresh, reload } = useLoad(async () => {
    const lastDay = addDays(`${shiftMonth(month, 1)}-01`, -1);
    const [calendar, { records }] = await Promise.all([
      api(`/me/calendar?month=${month}`),
      api(`/me/attendance?from=${month}-01&to=${lastDay}`),
    ]);
    return { ...calendar, records };
  });

  // Load again when the month changes (the first load happens on focus).
  const firstMonth = useRef(month);
  useEffect(() => {
    if (month !== firstMonth.current) reload();
  }, [month, reload]);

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

  if (loading) return <Loading />;
  // While the next month loads, keep showing the old one rather than mixing them.
  const shown = data?.month === month ? data : null;
  const records = (shown?.records ?? []).filter((r) => !selected || r.work_date === selected);
  const selectedDay = shown?.days.find((d) => d.date === selected);

  return (
    <Screen refreshing={refreshing} onRefresh={refresh}>
      {error ? <Notice type="error">{error}</Notice> : null}

      {shown ? (
        <Calendar
          month={month}
          days={shown.days}
          today={shown.today}
          selected={selected}
          onSelect={setSelected}
          onPrev={() => goToMonth(-1)}
          onNext={() => goToMonth(1)}
          canGoNext={month < thisMonth}
        />
      ) : (
        <Loading />
      )}

      {selectedDay ? (
        <>
          <Subtitle>{formatDate(selectedDay.date)}</Subtitle>
          <Muted>{selectedDay.holiday ?? calendarStatus[selectedDay.status]?.label}</Muted>
          {selectedDay.status === 'absent' ? (
            <Button
              title="I was there: report this day"
              variant="secondary"
              onPress={() => router.push({ pathname: '/student/correction', params: { workDate: selectedDay.date } })}
            />
          ) : null}
        </>
      ) : (
        <>
          <Button title="Report a missing day" variant="secondary" onPress={() => router.push('/student/correction')} />
          <Muted>Tap a day to see only that day. Tap a record to request a correction. Times are in Philippine time.</Muted>
        </>
      )}

      {shown && records.length === 0 && !selectedDay ? <EmptyState text="No attendance this month." /> : null}
      {records.map((r) => (
        <RecordItem key={r.id} record={r} onPress={canCorrect(r) ? () => requestCorrection(r) : undefined} />
      ))}
    </Screen>
  );
}
