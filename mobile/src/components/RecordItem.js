// One attendance record: date, time in/out (Manila), hours, status and flags.
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Flags, StatusBadge } from './ui';
import { colors, radius, spacing } from '../theme';
import { formatDate, formatHours, formatTime } from '../time';

export default function RecordItem({ record, onPress }) {
  const replaced = record.status === 'superseded';
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      style={({ pressed }) => [styles.item, replaced && styles.replaced, pressed && { opacity: 0.8 }]}
    >
      <View style={styles.top}>
        <Text style={styles.date}>{formatDate(record.work_date, { year: false })}</Text>
        <StatusBadge status={record.status} />
      </View>
      <View style={styles.top}>
        <Text style={[styles.times, replaced && styles.strike]}>
          {formatTime(record.time_in)} – {record.time_out ? formatTime(record.time_out) : 'no time-out'}
        </Text>
        <Text style={styles.hours}>
          {record.rendered_hours == null ? '' : `${formatHours(record.rendered_hours)} h`}
        </Text>
      </View>
      <Flags flags={record.flags} />
      {record.corrects_record_id ? <Text style={styles.note}>Corrected record</Text> : null}
      {record.review_note ? <Text style={styles.note}>Coordinator: {record.review_note}</Text> : null}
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
  replaced: { opacity: 0.6 },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  date: { fontSize: 15, fontWeight: '700', color: colors.text },
  times: { fontSize: 15, color: colors.text },
  strike: { textDecorationLine: 'line-through' },
  hours: { fontSize: 15, fontWeight: '700', color: colors.text },
  note: { fontSize: 13, color: colors.muted, fontStyle: 'italic' },
});
