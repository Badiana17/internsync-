// Small building blocks used by every screen, so the whole app looks consistent.
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, flagLabels, radius, spacing, statusColors } from '../theme';

// Scrollable page with pull-to-refresh (pass onRefresh) and consistent padding.
// safeTop: true for screens without a header (login, consent...).
export function Screen({ children, refreshing = false, onRefresh, safeTop = false, contentStyle }) {
  const content = (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[styles.screenContent, contentStyle]}
      keyboardShouldPersistTaps="handled"
      refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} /> : undefined}
    >
      {children}
    </ScrollView>
  );
  return safeTop ? (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>{content}</SafeAreaView>
  ) : content;
}

export function Card({ children, style }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Title({ children, style }) {
  return <Text style={[styles.title, style]}>{children}</Text>;
}

export function Subtitle({ children, style }) {
  return <Text style={[styles.subtitle, style]}>{children}</Text>;
}

export function Muted({ children, style }) {
  return <Text style={[styles.muted, style]}>{children}</Text>;
}

// variant: 'primary' | 'secondary' | 'success' | 'danger'
export function Button({ title, onPress, variant = 'primary', loading = false, disabled = false, big = false, style }) {
  const v = buttonVariants[variant];
  const isDisabled = disabled || loading;
  return (
    <Pressable
      onPress={onPress}
      disabled={isDisabled}
      style={({ pressed }) => [
        styles.button,
        big && styles.buttonBig,
        { backgroundColor: v.bg, borderColor: v.border },
        (pressed || isDisabled) && { opacity: isDisabled ? 0.5 : 0.85 },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={v.fg} />
      ) : (
        <Text style={[styles.buttonText, big && styles.buttonTextBig, { color: v.fg }]}>{title}</Text>
      )}
    </Pressable>
  );
}

const buttonVariants = {
  primary: { bg: colors.primary, fg: colors.white, border: colors.primary },
  secondary: { bg: colors.white, fg: colors.primary, border: colors.border },
  success: { bg: colors.success, fg: colors.white, border: colors.success },
  danger: { bg: colors.danger, fg: colors.white, border: colors.danger },
};

// Labeled text input with an optional error under it.
export function Field({ label, error, style, ...inputProps }) {
  return (
    <View style={[styles.field, style]}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <TextInput
        style={[styles.input, inputProps.multiline && styles.inputMultiline, error && { borderColor: colors.danger }]}
        placeholderTextColor={colors.muted}
        {...inputProps}
      />
      {error ? <Text style={styles.fieldError}>{error}</Text> : null}
    </View>
  );
}

// Colored pill for a status like 'approved' or 'pending'.
export function StatusBadge({ status }) {
  const s = statusColors[status] ?? { fg: colors.muted, bg: colors.border, label: status };
  return (
    <View style={[styles.badge, { backgroundColor: s.bg }]}>
      <Text style={[styles.badgeText, { color: s.fg }]}>{s.label}</Text>
    </View>
  );
}

export function Flags({ flags }) {
  if (!flags?.length) return null;
  return (
    <View style={styles.flags}>
      {flags.map((f) => (
        <View key={f} style={styles.flag}>
          <Text style={styles.flagText}>{flagLabels[f] ?? f}</Text>
        </View>
      ))}
    </View>
  );
}

export function ProgressBar({ percent }) {
  return (
    <View style={styles.progressTrack}>
      <View style={[styles.progressFill, { width: `${Math.min(100, Math.max(0, percent))}%` }]} />
    </View>
  );
}

// Label on the left, value on the right.
export function InfoRow({ label, value }) {
  return (
    <View style={styles.infoRow}>
      <Text style={styles.muted}>{label}</Text>
      <Text style={styles.infoValue}>{value ?? '—'}</Text>
    </View>
  );
}

// type: 'info' | 'success' | 'warning' | 'error'
export function Notice({ type = 'info', children, style }) {
  const palette = {
    info: [colors.primarySoft, colors.primaryDark],
    success: [colors.successSoft, colors.success],
    warning: [colors.warningSoft, colors.warning],
    error: [colors.dangerSoft, colors.danger],
  }[type];
  return (
    <View style={[styles.notice, { backgroundColor: palette[0] }, style]}>
      <Text style={{ color: palette[1], fontWeight: '600' }}>{children}</Text>
    </View>
  );
}

export function Loading() {
  return (
    <View style={styles.center}>
      <ActivityIndicator size="large" color={colors.primary} />
    </View>
  );
}

export function EmptyState({ text }) {
  return <Muted style={styles.empty}>{text}</Muted>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  screenContent: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xl * 2 },
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  title: { fontSize: 22, fontWeight: '700', color: colors.text },
  subtitle: { fontSize: 16, fontWeight: '700', color: colors.text },
  muted: { fontSize: 14, color: colors.muted },
  button: {
    borderRadius: radius.md,
    borderWidth: 1,
    paddingVertical: 12,
    paddingHorizontal: spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 46,
  },
  buttonBig: { paddingVertical: 20, borderRadius: radius.lg, minHeight: 72 },
  buttonText: { fontSize: 15, fontWeight: '700' },
  buttonTextBig: { fontSize: 22, letterSpacing: 0.5 },
  field: { gap: spacing.xs },
  label: { fontSize: 14, fontWeight: '600', color: colors.text },
  input: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    fontSize: 16,
    color: colors.text,
  },
  inputMultiline: { minHeight: 96, textAlignVertical: 'top' },
  fieldError: { color: colors.danger, fontSize: 13 },
  badge: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 3, borderRadius: radius.pill },
  badgeText: { fontSize: 12, fontWeight: '700' },
  flags: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  flag: { backgroundColor: colors.background, borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 2 },
  flagText: { fontSize: 12, color: colors.muted, fontWeight: '600' },
  progressTrack: { height: 8, backgroundColor: colors.border, borderRadius: radius.pill, overflow: 'hidden' },
  progressFill: { height: '100%', backgroundColor: colors.primary, borderRadius: radius.pill },
  infoRow: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md },
  infoValue: { fontSize: 14, color: colors.text, fontWeight: '600', flexShrink: 1, textAlign: 'right' },
  notice: { borderRadius: radius.md, padding: spacing.md },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background },
  empty: { textAlign: 'center', paddingVertical: spacing.xl },
});
