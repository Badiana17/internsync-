// Month calendar for the student's History: one icon per day
// (present / needs review / absent / holiday). Tap a day to select it.
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { calendarLegend, calendarStatus, colors, radius, spacing, type } from '../theme';
import { formatFullDate } from '../time';
import { Card } from './ui';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// '2026-11' -> "November 2026"
export const monthLabel = (month) => `${MONTHS[Number(month.slice(5)) - 1]} ${month.slice(0, 4)}`;

// days: [{ date, status, holiday }] for one whole month (from GET /me/calendar)
export default function Calendar({ month, days, today, selected, onSelect, onPrev, onNext, canGoNext, children }) {
  const { width } = useWindowDimensions();
  // Blank cells before the 1st, so it lands under the right weekday.
  const firstWeekday = new Date(`${month}-01T00:00:00Z`).getUTCDay();
  const cells = days ? [...Array(firstWeekday).fill(null), ...days] : [];
  while (cells.length % 7) cells.push(null);

  return (
    <Card style={[styles.card, width < 360 && styles.compact]}>
      <View style={styles.header}>
        <NavButton icon="chevron-back" label="Previous month" onPress={onPrev} />
        <Text accessibilityRole="header" style={styles.month}>{monthLabel(month)}</Text>
        <NavButton icon="chevron-forward" label="Next month" onPress={onNext} disabled={!canGoNext} />
      </View>

      {days ? <View style={styles.row}>
        {WEEKDAYS.map((w) => (
          <Text key={w} style={styles.weekday}>{w}</Text>
        ))}
      </View> : null}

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

      {days ? <View style={styles.legend}>
        {calendarLegend.map(([{ icon, color }, label]) => (
          <View key={label} style={styles.legendItem}>
            <Ionicons name={icon} size={14} color={color} />
            <Text style={styles.legendText}>{label}</Text>
          </View>
        ))}
      </View> : null}
      {children}
    </Card>
  );
}

function DayCell({ day, isToday, isSelected, onPress }) {
  const look = calendarStatus[day.status] ?? calendarStatus.off;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={[formatFullDate(day.date), isToday && day.status !== 'today' && 'Today', look.label, day.holiday].filter(Boolean).join(', ')}
      accessibilityState={{ selected: isSelected }}
      style={[styles.cell, isToday && styles.today, isSelected && styles.selected]}
    >
      <Text style={[styles.dayNumber, day.status === 'off' && styles.dayOff]}>{Number(day.date.slice(8))}</Text>
      {look.icon ? <Ionicons name={look.icon} size={14} color={look.color} /> : <View style={styles.iconSpace} />}
    </Pressable>
  );
}

function NavButton({ icon, label, onPress, disabled }) {
  return (
    <Pressable style={styles.nav} onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }}>
      <Ionicons name={icon} size={20} color={disabled ? colors.border : colors.primary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { padding: spacing.sm, gap: spacing.xs },
  compact: { marginHorizontal: -spacing.md, paddingHorizontal: 2 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  month: { ...type.section, flex: 1, textAlign: 'center' },
  nav: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row' },
  weekday: { flex: 1, textAlign: 'center', fontSize: 12, fontWeight: '600', color: colors.muted },
  cell: { flex: 1, minHeight: 44, paddingVertical: 3, alignItems: 'center', justifyContent: 'center', gap: 2, borderRadius: radius.sm, borderWidth: 1, borderColor: 'transparent' },
  selected: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  today: { borderColor: colors.border },
  dayNumber: { fontSize: 14, fontWeight: '600', color: colors.text },
  dayOff: { color: colors.muted, fontWeight: '400' },
  iconSpace: { height: 14 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.xs, padding: spacing.sm, borderTopWidth: 1, borderColor: colors.border },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 4, maxWidth: '100%' },
  legendText: { fontSize: 12, color: colors.muted, flexShrink: 1 },
});
