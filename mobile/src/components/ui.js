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
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg';
import { colors, flagLabels, radius, spacing, statusColors, type as typography } from '../theme';

// Scrollable page with pull-to-refresh (pass onRefresh) and consistent padding.
// safeTop: true for screens without a header (login, consent...).
export function Screen({ children, refreshing = false, onRefresh, safeTop = false, bottomInset = true, contentStyle }) {
  const edges = ['left', 'right'];
  if (safeTop) edges.push('top');
  if (bottomInset) edges.push('bottom');
  return (
    <SafeAreaView style={styles.screen} edges={edges}>
      {!bottomInset ? (
        <View pointerEvents="none" importantForAccessibility="no-hide-descendants" style={styles.background}>
          <Svg width="100%" height={236} viewBox="0 0 480 236" preserveAspectRatio="none">
            <Defs>
              <LinearGradient id="screenWash" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor="#DCE9FC" />
                <Stop offset="1" stopColor={colors.background} />
              </LinearGradient>
            </Defs>
            <Path d="M0 0H480V236H0Z" fill="url(#screenWash)" />
            <Path d="M0 0H480V12C408 34 354 6 278 11C185 17 133 38 0 13Z" fill={colors.card} />
          </Svg>
        </View>
      ) : null}
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        refreshControl={onRefresh ? (
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.primary]} tintColor={colors.primary} />
        ) : undefined}
      >
        <View style={[styles.screenContent, !bottomInset && styles.tabScreenContent, contentStyle]}>{children}</View>
      </ScrollView>
    </SafeAreaView>
  );
}

export function Card({ children, style }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Title({ children, style }) {
  return <Text accessibilityRole="header" style={[typography.title, style]}>{children}</Text>;
}

export function Subtitle({ children, style }) {
  return <Text accessibilityRole="header" style={[typography.section, style]}>{children}</Text>;
}

export function Muted({ children, style }) {
  return <Text style={[typography.muted, style]}>{children}</Text>;
}

export function PageHeading({ title, description }) {
  return (
    <View style={styles.heading}>
      <Title>{title}</Title>
      {description ? <Muted>{description}</Muted> : null}
    </View>
  );
}

export function Divider() {
  return <View style={styles.divider} />;
}

export function Button({ title, onPress, variant = 'primary', loading = false, disabled = false, big = false, style }) {
  const v = buttonVariants[variant];
  const isDisabled = disabled || loading;
  return (
    <Pressable
      onPress={onPress}
      disabled={isDisabled}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      style={({ pressed }) => [
        styles.button,
        big && styles.buttonBig,
        { backgroundColor: v.bg, borderColor: v.border },
        (pressed || isDisabled) && { opacity: isDisabled ? 0.5 : 0.85 },
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={v.fg} size="small" /> : null}
      <Text style={[styles.buttonText, big && styles.buttonTextBig, { color: v.fg }]}>{title}</Text>
    </Pressable>
  );
}

const buttonVariants = {
  primary: { bg: colors.primary, fg: colors.white, border: colors.primary },
  secondary: { bg: colors.white, fg: colors.primary, border: colors.border },
  success: { bg: colors.success, fg: colors.white, border: colors.success },
  danger: { bg: colors.danger, fg: colors.white, border: colors.danger },
  destructive: { bg: colors.dangerSoft, fg: colors.dangerText, border: '#ECC6CD' },
};

// Labeled text input with an optional error under it.
export function Field({ label, error, style, ...inputProps }) {
  return (
    <View style={[styles.field, style]}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <TextInput
        style={[styles.input, inputProps.multiline && styles.inputMultiline, error && { borderColor: colors.danger }]}
        placeholderTextColor={colors.muted}
        accessibilityLabel={label}
        {...inputProps}
      />
      {error ? <Text accessibilityRole="alert" style={styles.fieldError}>{error}</Text> : null}
    </View>
  );
}

export function StatusBadge({ status, label }) {
  const s = statusColors[status] ?? { fg: colors.muted, bg: colors.border, label: status };
  return (
    <View style={[styles.badge, { backgroundColor: s.bg }]}>
      <Text style={[styles.badgeText, { color: s.fg }]}>{label ?? s.label}</Text>
    </View>
  );
}

export function Flags({ flags }) {
  if (!flags?.length) return null;
  return (
    <Muted style={styles.flagText}>{flags.map((f) => flagLabels[f] ?? f).join(' · ')}</Muted>
  );
}

export function ProgressBar({ percent }) {
  const value = Math.min(100, Math.max(0, Number(percent) || 0));
  return (
    <View
      style={styles.progressTrack}
      accessibilityRole="progressbar"
      accessibilityLabel="OJT progress"
      accessibilityValue={{ min: 0, max: 100, now: value }}
    >
      <View style={[styles.progressFill, { width: `${value}%` }]} />
    </View>
  );
}

// Label on the left, value on the right.
export function InfoRow({ label, value, stacked = false }) {
  return (
    <View style={stacked ? styles.stackedRow : styles.infoRow}>
      <Text style={[typography.muted, !stacked && styles.infoLabel]}>{label}</Text>
      <Text style={[styles.infoValue, !stacked && styles.alignedValue]}>{value ?? '—'}</Text>
    </View>
  );
}

// type: 'info' | 'success' | 'warning' | 'error'
export function Notice({ type = 'info', title, children, style }) {
  const palette = {
    info: [colors.primarySoft, colors.primaryDark],
    success: [colors.successSoft, colors.successText],
    warning: [colors.warningSoft, colors.warningText],
    error: [colors.dangerSoft, colors.dangerText],
  }[type];
  return (
    <View accessibilityLiveRegion={type === 'error' ? 'assertive' : 'polite'} style={[styles.notice, { backgroundColor: palette[0] }, style]}>
      {title ? <Text style={[typography.body, styles.noticeTitle, { color: palette[1] }]}>{title}</Text> : null}
      {children ? <Text style={[typography.body, { color: palette[1] }]}>{children}</Text> : null}
    </View>
  );
}

export function Loading({ label = 'Loading…' }) {
  return (
    <View style={styles.center}>
      <ActivityIndicator size="large" color={colors.primary} />
      <Muted>{label}</Muted>
    </View>
  );
}

export function EmptyState({ title, text }) {
  return (
    <Card style={styles.empty}>
      {title ? <Subtitle>{title}</Subtitle> : null}
      {text ? <Muted>{text}</Muted> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  scroll: { flex: 1 },
  background: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  scrollContent: { flexGrow: 1 },
  screenContent: { flexGrow: 1, width: '100%', maxWidth: 600, alignSelf: 'center', padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xl },
  tabScreenContent: { paddingTop: spacing.xl },
  heading: { gap: spacing.xs, marginBottom: spacing.xs },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  button: {
    flexDirection: 'row',
    gap: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    paddingVertical: 12,
    paddingHorizontal: spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 46,
  },
  buttonBig: { minHeight: 54 },
  buttonText: { flexShrink: 1, fontSize: 15, fontWeight: '700', textAlign: 'center' },
  buttonTextBig: { fontSize: 17 },
  field: { gap: spacing.xs },
  label: { fontSize: 14, fontWeight: '600', color: colors.text },
  input: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    minHeight: 46,
    fontSize: 16,
    color: colors.text,
  },
  inputMultiline: { minHeight: 96, textAlignVertical: 'top' },
  fieldError: { color: colors.dangerText, fontSize: 13 },
  badge: { alignSelf: 'flex-start', flexShrink: 1, paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.sm },
  badgeText: { fontSize: 13, fontWeight: '700' },
  flagText: { fontSize: 13 },
  progressTrack: { height: 8, backgroundColor: colors.border, borderRadius: 4, overflow: 'hidden' },
  progressFill: { height: '100%', backgroundColor: colors.primary, borderRadius: 4 },
  infoRow: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md },
  stackedRow: { gap: spacing.xs },
  infoLabel: { maxWidth: '48%' },
  infoValue: { ...typography.body, fontWeight: '600', flexShrink: 1 },
  alignedValue: { textAlign: 'right', maxWidth: '62%' },
  notice: { borderRadius: radius.md, padding: spacing.md, gap: spacing.xs },
  noticeTitle: { fontWeight: '700' },
  center: { flex: 1, gap: spacing.sm, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background },
  empty: { gap: spacing.xs, paddingVertical: spacing.lg },
});
