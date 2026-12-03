// One attendance record: date, time in/out (Manila), hours, status and flags.
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Button, Card, Divider, Flags, InfoRow, Muted, StatusBadge } from './ui';
import { colors, radius, spacing } from '../theme';
import { formatDate, formatDateTime, formatFullDate, formatHours, formatTime } from '../time';

export default function RecordItem({ record, onPress, detailed = false }) {
  const replaced = record.status === 'superseded';
  const statusLabel = detailed && record.status === 'approved' ? 'Present' :
    record.status === 'pending' ? 'Needs review' : undefined;
  const hours = record.rendered_hours == null ? null : `${formatHours(record.rendered_hours)} h`;
  const details = (
    <>
      <Flags flags={record.flags} />
      {record.corrects_record_id ? <Muted>Corrected record</Muted> : null}
      {record.review_note ? <InfoRow label="Coordinator note" value={record.review_note} stacked /> : null}
      {record.reviewed_at ? <InfoRow label="Reviewed" value={formatDateTime(record.reviewed_at)} /> : null}
    </>
  );

  if (detailed) {
    return (
      <Card>
        <View style={styles.top}>
          <Text style={styles.date}>{formatFullDate(record.work_date)}</Text>
          <StatusBadge status={record.status} label={statusLabel} />
        </View>
        <Divider />
        <InfoRow label="Time In" value={formatTime(record.time_in)} />
        <InfoRow label="Time Out" value={record.time_out ? formatTime(record.time_out) : 'Not recorded'} />
        <InfoRow label="Rendered hours" value={hours ?? 'Unavailable'} />
        {details}
        {onPress ? <Button title="Request a correction" variant="secondary" onPress={onPress} /> : null}
      </Card>
    );
  }

  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      style={({ pressed }) => [styles.item, pressed && { opacity: 0.8 }]}
    >
      <View style={styles.top}>
        <Text style={styles.date}>{formatDate(record.work_date, { year: false })}</Text>
        <StatusBadge status={record.status} label={statusLabel} />
      </View>
      <View style={styles.top}>
        <Text style={[styles.times, replaced && styles.strike]}>
          {formatTime(record.time_in)} – {record.time_out ? formatTime(record.time_out) : 'no time-out'}
        </Text>
        {hours ? <Text style={styles.hours}>{hours}</Text> : null}
      </View>
      {details}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  item: {
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: spacing.xs,
  },
  top: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, justifyContent: 'space-between', alignItems: 'center' },
  date: { flexShrink: 1, fontSize: 15, fontWeight: '700', color: colors.text },
  times: { fontSize: 15, color: colors.text },
  strike: { textDecorationLine: 'line-through' },
  hours: { fontSize: 15, fontWeight: '700', color: colors.text },
});
