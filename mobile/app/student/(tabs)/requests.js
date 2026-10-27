// The student's correction requests and their status.
import { router } from 'expo-router';
import { api } from '../../../src/api';
import { useLoad } from '../../../src/useLoad';
import { formatDate, formatDateTime, formatTime } from '../../../src/time';
import { Button, Card, EmptyState, InfoRow, Loading, Muted, Notice, Screen, StatusBadge, Subtitle } from '../../../src/components/ui';

export default function Requests() {
  const { data, error, loading, refreshing, refresh } = useLoad(() => api('/me/corrections'));

  if (loading) return <Loading />;
  return (
    <Screen refreshing={refreshing} onRefresh={refresh}>
      {error ? <Notice type="error">{error}</Notice> : null}
      <Button title="New correction request" onPress={() => router.push('/student/correction')} />
      {data?.corrections.length === 0 ? <EmptyState text="You have no correction requests." /> : null}
      {data?.corrections.map((c) => (
        <Card key={c.id}>
          <Subtitle>{formatDate(c.work_date)}</Subtitle>
          <StatusBadge status={c.status} />
          {c.requested_time_in ? <InfoRow label="Time in →" value={formatTime(c.requested_time_in)} /> : null}
          {c.requested_time_out ? <InfoRow label="Time out →" value={formatTime(c.requested_time_out)} /> : null}
          <Muted>Reason: {c.reason}</Muted>
          {c.review_note ? <Muted>Coordinator: {c.review_note}</Muted> : null}
          {c.reviewed_at ? <Muted>Reviewed {formatDateTime(c.reviewed_at)}</Muted> : null}
        </Card>
      ))}
    </Screen>
  );
}
