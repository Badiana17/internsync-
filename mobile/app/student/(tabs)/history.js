// Attendance history. Tapping a record opens a correction request for it.
import { router } from 'expo-router';
import { api } from '../../../src/api';
import { useLoad } from '../../../src/useLoad';
import RecordItem from '../../../src/components/RecordItem';
import { Button, EmptyState, Loading, Muted, Notice, Screen } from '../../../src/components/ui';

// Records that can be corrected: not already replaced, and not currently open.
function canCorrect(r) {
  if (r.status === 'superseded') return false;
  return !(r.time_out == null && ['approved', 'pending'].includes(r.status));
}

export default function History() {
  const { data, error, loading, refreshing, refresh } = useLoad(() => api('/me/attendance'));

  function requestCorrection(r) {
    router.push({
      pathname: '/student/correction',
      params: { recordId: r.id, workDate: r.work_date, timeIn: r.time_in, timeOut: r.time_out ?? '' },
    });
  }

  if (loading) return <Loading />;
  return (
    <Screen refreshing={refreshing} onRefresh={refresh}>
      {error ? <Notice type="error">{error}</Notice> : null}
      <Button title="Report a missing day" variant="secondary" onPress={() => router.push('/student/correction')} />
      <Muted>Tap a record to request a correction. Times are in Philippine time.</Muted>
      {data?.records.length === 0 ? <EmptyState text="No attendance yet." /> : null}
      {data?.records.map((r) => (
        <RecordItem key={r.id} record={r} onPress={canCorrect(r) ? () => requestCorrection(r) : undefined} />
      ))}
    </Screen>
  );
}
