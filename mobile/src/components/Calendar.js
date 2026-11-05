// Month calendar for the student's History: one icon per day
// (present / needs review / absent / holiday). Tap a day to select it.
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { calendarLegend, calendarStatus, colors, radius, spacing } from '../theme';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// '2026-11' -> "November 2026"
export const monthLabel = (month) => `${MONTHS[Number(month.slice(5)) - 1]} ${month.slice(0, 4)}`;

// days: [{ date, status, holiday }] for one whole month (from GET /me/calendar)
export default function Calendar({ month, days, today, selected, onSelect, onPrev, onNext, canGoNext }) {
  // Blank cells before the 1st, so it lands under the right weekday.
  const firstWeekday = new Date(`${month}-01T00:00:00Z`).getUTCDay();
  const cells = [...Array(firstWeekday).fill(null), ...days];
  while (cells.length % 7) cells.push(null);

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <NavButton icon="chevron-back" label="Previous month" onPress={onPrev} />
        <Text style={styles.month}>{monthLabel(month)}</Text>
        <NavButton icon="chevron-forward" label="Next month" onPress={onNext} disabled={!canGoNext} />
      </View>

      <View style={styles.row}>
        {WEEKDAYS.map((w) => (
          <Text key={w} style={styles.weekday}>{w}</Text>
        ))}
      </View>

      {Array.from({ length: cells.length / 7 }, (_, week) => (
        <View key={week} style={styles.row}>
          {cells.slice(week * 7, week * 7 + 7).map((day, i) =>
            day ? (
              <DayCell
                key={day.date}
                day={day}
                isToday={day.date === today}
                isSelected={day.date === selected}
                onPress={() => onSelect(day.date === selected ? null : day.date)}
              />
            ) : (
              <View key={`blank-${i}`} style={styles.cell} />
            ),
          )}
        </View>
      ))}

      <View style={styles.legend}>
        {calendarLegend.map(([icon, color, label]) => (
          <View key={label} style={styles.legendItem}>
            <Ionicons name={icon} size={14} color={color} />
            <Text style={styles.legendText}>{label}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

function DayCell({ day, isToday, isSelected, onPress }) {
  const look = calendarStatus[day.status] ?? calendarStatus.off;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${day.date}: ${day.holiday ?? look.label}`}
      style={[styles.cell, isSelected && styles.selected, isToday && styles.today]}
    >
      <Text style={[styles.dayNumber, day.status === 'off' && styles.dayOff]}>{Number(day.date.slice(8))}</Text>
      {look.icon ? <Ionicons name={look.icon} size={14} color={look.color} /> : <View style={styles.iconSpace} />}
    </Pressable>
  );
}

function NavButton({ icon, label, onPress, disabled }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={10} accessibilityRole="button" accessibilityLabel={label}>
      <Ionicons name={icon} size={22} color={disabled ? colors.border : colors.primary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: spacing.xs,
  },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: spacing.xs, marginBottom: spacing.xs },
  month: { fontSize: 16, fontWeight: '700', color: colors.text },
  row: { flexDirection: 'row' },
  weekday: { flex: 1, textAlign: 'center', fontSize: 12, fontWeight: '600', color: colors.muted },
  cell: { flex: 1, aspectRatio: 1, alignItems: 'center', justifyContent: 'center', gap: 2, borderRadius: radius.sm },
  selected: { backgroundColor: colors.primarySoft },
  today: { borderWidth: 2, borderColor: colors.primary },
  dayNumber: { fontSize: 14, fontWeight: '600', color: colors.text },
  dayOff: { color: colors.muted, fontWeight: '400' },
  iconSpace: { height: 14 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, marginTop: spacing.sm, paddingHorizontal: spacing.xs },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  legendText: { fontSize: 12, color: colors.muted },
});
