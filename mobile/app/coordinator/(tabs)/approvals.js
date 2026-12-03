// Pending approvals: correction requests and flagged attendance records,
// for the coordinator's own students. Approve or reject, with a note.
import { useState } from 'react';
import { Image, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { api } from '../../../src/api';
import { useLoad } from '../../../src/useLoad';
import { formatDate, formatHours, formatTime } from '../../../src/time';
import ReviewModal from '../../../src/components/ReviewModal';
import { Button, Card, Divider, EmptyState, Flags, InfoRow, Loading, Muted, Notice, PageHeading, Screen, Subtitle } from '../../../src/components/ui';
import { colors, radius, spacing } from '../../../src/theme';

export default function Approvals() {
  const { data, error, loading, refreshing, refresh, reload } = useLoad(async () => {
    const [c, f] = await Promise.all([api('/review/corrections'), api('/review/flagged')]);
    return { corrections: c.corrections, flagged: f.records };
  });
  const [tab, setTab] = useState('corrections');
  const [review, setReview] = useState(null); // { path, action, title }
  const [result, setResult] = useState(null);

  if (loading) return <Loading label="Loading attendance reviews…" />;
  const corrections = data?.corrections ?? [];
  const flagged = data?.flagged ?? [];

  function ask(kind, item, action) {
    setResult(null);
    setReview({
      path: `/review/${kind}/${item.id}/${action}`,
      action,
      kind: kind === 'corrections' ? 'correction' : 'attendance',
      title: `${item.student_name}, ${formatDate(item.work_date, { year: false })}`,
    });
  }

  return (
    <>
      <Screen bottomInset={false} refreshing={refreshing} onRefresh={refresh}>
        <PageHeading title="Approvals" description="Review correction requests and flagged attendance." />
        {error ? (
          <>
            <Notice type="error">{error}</Notice>
            <Button title="Try again" variant="secondary" onPress={reload} />
          </>
        ) : null}
        {result ? <Notice type="success">{result}</Notice> : null}

        <View style={styles.segment}>
          <Segment label={`Corrections (${corrections.length})`} active={tab === 'corrections'} onPress={() => setTab('corrections')} />
          <Segment label={`Flagged (${flagged.length})`} active={tab === 'flagged'} onPress={() => setTab('flagged')} />
        </View>

        {tab === 'corrections' ? (
          <>
            {data && corrections.length === 0 ? <EmptyState text="No correction requests waiting." /> : null}
            {corrections.map((c) => (
              <Card key={c.id}>
                <Subtitle>{c.student_name}</Subtitle>
                <Muted>{formatDate(c.work_date)}</Muted>
                <Divider />
                <InfoRow
                  label="Recorded"
                  value={c.original ? `${formatTime(c.original.time_in)} – ${c.original.time_out ? formatTime(c.original.time_out) : 'no time-out'}` : 'No record that day'}
                />
                {c.requested_time_in ? <InfoRow label="Time in →" value={formatTime(c.requested_time_in)} /> : null}
                {c.requested_time_out ? <InfoRow label="Time out →" value={formatTime(c.requested_time_out)} /> : null}
                <InfoRow label="Reason" value={c.reason} stacked />
                <ReviewButtons onApprove={() => ask('corrections', c, 'approve')} onReject={() => ask('corrections', c, 'reject')} />
              </Card>
            ))}
          </>
        ) : (
          <>
            {data && flagged.length === 0 ? <EmptyState text="No flagged attendance waiting." /> : null}
            {flagged.map((r) => (
              <Card key={r.id}>
                <Subtitle>{r.student_name}</Subtitle>
                <Muted>{formatDate(r.work_date)}</Muted>
                <Divider />
                <InfoRow
                  label="Time"
                  value={`${formatTime(r.time_in)} – ${r.time_out ? formatTime(r.time_out) : 'still timed in'}`}
                />
                {r.rendered_hours != null ? <InfoRow label="Hours" value={`${formatHours(r.rendered_hours)} h`} /> : null}
                <Flags flags={r.flags} />
                <PunchLocations location={r.location} />
                {r.time_in_proof_photo ? (
                  <View style={styles.proof}>
                    <Muted>Time-in proof photo</Muted>
                    <Image source={{ uri: `data:image/jpeg;base64,${r.time_in_proof_photo}` }} style={styles.proofImage} resizeMode="cover" accessibilityLabel="Student time-in proof photo" />
                  </View>
                ) : <Muted>No time-in photo was attached to this record.</Muted>}
                {r.still_open ? (
                  <Muted>Waiting for the student to time out before it can be reviewed.</Muted>
                ) : (
                  <ReviewButtons onApprove={() => ask('attendance', r, 'approve')} onReject={() => ask('attendance', r, 'reject')} />
                )}
              </Card>
            ))}
          </>
        )}
      </Screen>

      {review ? (
        <ReviewModal
          action={review.action}
          title={review.title}
          kind={review.kind}
          onSubmit={(note) => api(review.path, { method: 'POST', body: note ? { note } : {} })}
          onClose={() => setReview(null)}
          onSuccess={() => {
            setResult(review.action === 'approve' ? 'Approved. Review saved.' : 'Rejected. Review saved.');
            setReview(null);
            reload();
          }}
        />
      ) : null}
    </>
  );
}

function ReviewButtons({ onApprove, onReject }) {
  return (
    <View style={styles.buttons}>
      <Button title="Reject" variant="destructive" onPress={onReject} style={{ flex: 1 }} />
      <Button title="Approve" variant="success" onPress={onApprove} style={{ flex: 1 }} />
    </View>
  );
}

// "640 m" or "1.2 km"
const formatDistance = (m) => (m < 1000 ? `${m} m` : `${(m / 1000).toFixed(1)} km`);

// How far from the company the student was at time-in/out, plus a map link
// (OpenStreetMap route from that spot to the company, so both pins show).
function PunchLocations({ location }) {
  const company = location?.company;
  if (!company) return null;
  const describe = (punch) =>
    punch ? `${formatDistance(punch.distance_m)} away (${punch.distance_m > company.radius_m ? 'outside' : 'inside'})` : 'No GPS';
  const spot = location.time_in ?? location.time_out;
  const mapUrl = spot
    ? `https://www.openstreetmap.org/directions?route=${spot.latitude},${spot.longitude};${company.latitude},${company.longitude}`
    : null;
  return (
    <>
      <Muted>{`${company.name} area: ${company.radius_m} m radius`}</Muted>
      <InfoRow label="Time-in spot" value={describe(location.time_in)} />
      <InfoRow label="Time-out spot" value={describe(location.time_out)} />
      {mapUrl ? (
        <Pressable style={styles.mapLink} onPress={() => Linking.openURL(mapUrl)} accessibilityRole="link">
          <Text style={styles.link}>View on map ›</Text>
        </Pressable>
      ) : null}
    </>
  );
}

function Segment({ label, active, onPress }) {
  return (
    <Pressable accessibilityRole="tab" accessibilityState={{ selected: active }} onPress={onPress} style={[styles.segmentItem, active && styles.segmentActive]}>
      <Text style={[styles.segmentText, active && styles.segmentTextActive]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  segment: { flexDirection: 'row', backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: 4 },
  segmentItem: { flex: 1, minHeight: 44, justifyContent: 'center', padding: spacing.sm, borderRadius: radius.sm, alignItems: 'center' },
  segmentActive: { backgroundColor: colors.primarySoft },
  segmentText: { fontWeight: '600', textAlign: 'center', color: colors.muted },
  segmentTextActive: { color: colors.primaryDark },
  mapLink: { minHeight: 44, justifyContent: 'center' },
  link: { fontSize: 14, fontWeight: '600', color: colors.primary },
  buttons: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.xs },
  proof: { gap: spacing.xs, marginVertical: spacing.sm },
  proofImage: { width: 192, height: 192, borderRadius: radius.md, backgroundColor: colors.border },
});
