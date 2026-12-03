// The student's correction requests and their status.
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { api } from '../../../src/api';
import { useLoad } from '../../../src/useLoad';
import { formatDate, formatDateTime, formatTime } from '../../../src/time';
import { Button, Card, Divider, EmptyState, InfoRow, Loading, Muted, Notice, PageHeading, Screen, StatusBadge, Subtitle } from '../../../src/components/ui';
import { colors, spacing } from '../../../src/theme';

export default function Requests() {
  const { data, error, loading, refreshing, refresh, reload } = useLoad(() => api('/me/corrections'));

  if (loading) return <Loading label="Loading correction requests…" />;
  return (
    <Screen bottomInset={false} refreshing={refreshing} onRefresh={refresh}>
      <PageHeading title="My Requests" description="Track your attendance corrections." />
      <Button title="New correction request" onPress={() => router.push('/student/correction')} />
      {error ? (
        <>
          <Notice type="error">{error}</Notice>
          <Button title="Try again" variant="secondary" onPress={reload} />
        </>
      ) : null}
      {data?.corrections.length === 0 ? (
        <EmptyState title="No correction requests yet" text="Requests you send to your coordinator will appear here." />
      ) : null}
      {data?.corrections.map((request) => <RequestCard key={request.id} request={request} />)}
    </Screen>
  );
}

function RequestCard({ request }) {
  const [expanded, setExpanded] = useState(false);
  const date = formatDate(request.work_date);
  return (
    <Card>
      <Pressable
        style={styles.summary}
        onPress={() => setExpanded(!expanded)}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        accessibilityLabel={`Details for ${date}, ${request.status}`}
      >
        <View style={styles.summaryText}>
          <Subtitle>{date}</Subtitle>
          <Muted>{request.attendance_record_id ? 'Attendance correction' : 'Missing day'}</Muted>
        </View>
        <StatusBadge status={request.status} />
        <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={16} color={colors.muted} />
      </Pressable>
      {request.requested_time_in ? <InfoRow label="Requested time in" value={formatTime(request.requested_time_in)} /> : null}
      {request.requested_time_out ? <InfoRow label="Requested time out" value={formatTime(request.requested_time_out)} /> : null}
      {expanded ? (
        <>
          <Divider />
          <InfoRow label="Submitted" value={formatDateTime(request.created_at, { year: true })} />
          <InfoRow label="Reason" value={request.reason} stacked />
          <InfoRow label="Coordinator response" value={request.review_note || (request.status === 'pending' ? 'Awaiting review' : 'No note added')} stacked />
          {request.reviewed_at ? <InfoRow label="Reviewed" value={formatDateTime(request.reviewed_at, { year: true })} /> : null}
        </>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  summary: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, minHeight: 48 },
  summaryText: { flexGrow: 1, flexShrink: 1, gap: spacing.xs },
});
