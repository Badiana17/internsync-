// One place for colors and spacing so every screen looks the same.
export const colors = {
  primary: '#2563EB',
  primaryDark: '#1D4ED8',
  primarySoft: '#DBEAFE',
  success: '#16A34A',
  successSoft: '#DCFCE7',
  warning: '#D97706',
  warningSoft: '#FEF3C7',
  danger: '#DC2626',
  dangerSoft: '#FEE2E2',
  text: '#0F172A',
  muted: '#64748B',
  border: '#E2E8F0',
  background: '#F1F5F9',
  card: '#FFFFFF',
  white: '#FFFFFF',
};

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 };
export const radius = { sm: 8, md: 12, lg: 16, pill: 999 };

// Colors for attendance / request statuses.
export const statusColors = {
  approved: { fg: colors.success, bg: colors.successSoft, label: 'Approved' },
  pending: { fg: colors.warning, bg: colors.warningSoft, label: 'Pending review' },
  rejected: { fg: colors.danger, bg: colors.dangerSoft, label: 'Rejected' },
  incomplete: { fg: colors.danger, bg: colors.dangerSoft, label: 'No time-out' },
  superseded: { fg: colors.muted, bg: colors.border, label: 'Replaced by correction' },
};

// History calendar: one icon + color per day (shape AND color, so it still
// reads for color-blind users). Days with no icon are rest days or future days.
export const calendarStatus = {
  approved: { icon: 'checkmark-circle', color: '#0ca30c', label: 'Present' },
  pending: { icon: 'alert-circle', color: '#fab219', label: 'Waiting for review' },
  incomplete: { icon: 'alert-circle', color: '#fab219', label: 'No time-out (file a correction)' },
  rejected: { icon: 'close-circle', color: '#d03b3b', label: 'Rejected' },
  absent: { icon: 'close-circle', color: '#d03b3b', label: 'Absent' },
  holiday: { icon: 'star', color: colors.primary, label: 'Holiday' },
  today: { icon: null, label: 'Today' },
  scheduled: { icon: null, label: 'Scheduled workday' },
  off: { icon: null, label: 'No work scheduled' },
};

// The legend under the calendar (pending and incomplete share one look).
export const calendarLegend = [
  ['checkmark-circle', '#0ca30c', 'Present'],
  ['alert-circle', '#fab219', 'Needs review / no time-out'],
  ['close-circle', '#d03b3b', 'Absent / rejected'],
  ['star', colors.primary, 'Holiday'],
];

export const flagLabels = {
  late: 'Late',
  undertime: 'Undertime',
  unscheduled: 'Not scheduled',
  outside_geofence: 'Outside company area',
  no_location: 'No location',
};
