// One place for colors and spacing so every screen looks the same.
export const colors = {
  primary: '#2457C5',
  primaryDark: '#1C489F',
  primarySoft: '#E9F0FD',
  success: '#16845B',
  successText: '#146947',
  successSoft: '#E8F5EE',
  warning: '#D97706',
  warningText: '#8A4C08',
  warningSoft: '#FFF2DD',
  danger: '#C43D4D',
  dangerText: '#A32E40',
  dangerSoft: '#FCECEE',
  text: '#172B4D',
  muted: '#596B83',
  border: '#E2E8F0',
  background: '#F3F6FB',
  card: '#FFFFFF',
  white: '#FFFFFF',
};

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 };
export const radius = { sm: 6, md: 8, lg: 12 };
export const type = {
  title: { fontSize: 26, lineHeight: 32, fontWeight: '700', color: colors.text },
  section: { fontSize: 16, lineHeight: 22, fontWeight: '700', color: colors.text },
  body: { fontSize: 14, lineHeight: 20, color: colors.text },
  muted: { fontSize: 14, lineHeight: 20, color: colors.muted },
};

export const stackHeader = {
  headerTintColor: colors.primary,
  headerStyle: { backgroundColor: colors.card },
  headerTitleStyle: { color: colors.text, fontWeight: '700', fontSize: 17 },
  contentStyle: { backgroundColor: colors.background },
};

// Colors for attendance / request statuses.
export const statusColors = {
  approved: { fg: colors.successText, bg: colors.successSoft, label: 'Approved' },
  pending: { fg: colors.warningText, bg: colors.warningSoft, label: 'Pending' },
  rejected: { fg: colors.dangerText, bg: colors.dangerSoft, label: 'Rejected' },
  incomplete: { fg: colors.warningText, bg: colors.warningSoft, label: 'No time-out' },
  superseded: { fg: colors.muted, bg: colors.border, label: 'Replaced by correction' },
};

// History calendar: one icon + color per day (shape AND color, so it still
// reads for color-blind users). Days with no icon are rest days or future days.
export const calendarStatus = {
  approved: { icon: 'checkmark-circle-outline', color: colors.successText, label: 'Present' },
  pending: { icon: 'alert-circle-outline', color: colors.warningText, label: 'Needs review' },
  incomplete: { icon: 'alert-circle-outline', color: colors.warningText, label: 'No time-out' },
  rejected: { icon: 'close-circle-outline', color: colors.dangerText, label: 'Rejected' },
  absent: { icon: 'close-circle-outline', color: colors.dangerText, label: 'Absent' },
  holiday: { icon: 'star-outline', color: colors.primary, label: 'Holiday' },
  today: { icon: null, label: 'Today' },
  scheduled: { icon: null, label: 'Scheduled workday' },
  off: { icon: null, label: 'No work scheduled' },
};

// The legend under the calendar (pending and incomplete share one look).
export const calendarLegend = [
  [calendarStatus.approved, 'Present'],
  [calendarStatus.pending, 'Needs review / no time-out'],
  [calendarStatus.absent, 'Absent / rejected'],
  [calendarStatus.holiday, 'Holiday'],
];

export const flagLabels = {
  late: 'Late',
  undertime: 'Undertime',
  unscheduled: 'Not scheduled',
  outside_geofence: 'Outside company area',
  no_location: 'No location',
};
