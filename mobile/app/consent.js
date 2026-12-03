// Data privacy notice shown when the current consent version has not been accepted.
import { useRef, useState } from 'react';
import { router } from 'expo-router';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../src/auth';
import { api, describeError } from '../src/api';
import { useLoad } from '../src/useLoad';
import { Button, Loading, Notice, Title } from '../src/components/ui';
import { colors, radius, spacing, type as typography } from '../src/theme';

export default function Consent() {
  const { refreshUser, logout } = useAuth();
  const { data, error, loading, reload } = useLoad(() => api('/consent'));
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState(null);
  const submitting = useRef(false);

  async function agree() {
    if (submitting.current || !data) return;
    submitting.current = true;
    setBusy(true);
    setSubmitError(null);
    try {
      await api('/consent', { method: 'POST', body: { consent_version: data.consent_version, agree: true } });
      await refreshUser();
      router.replace('/');
    } catch (err) {
      submitting.current = false;
      setSubmitError(describeError(err));
      setBusy(false);
      if (err.status === 409) reload();
    }
  }

  if (loading) return <Loading />;
  const notice = data ? splitNotice(data.text) : null;

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom', 'left', 'right']}>
      <View style={styles.header}>
        <Text style={styles.eyebrow}>INTERNSYNC · PRIVACY</Text>
        <Title style={styles.title}>Your privacy matters</Title>
        <Text style={styles.intro}>Please review how attendance information is used before continuing.</Text>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator>
        {error ? <Notice type="error">{error}</Notice> : null}
        {notice ? (
          <View style={styles.noticeCard}>
            <View style={styles.noticeHeading}>
              <Text style={styles.noticeTitle}>{notice.title}</Text>
              <Text style={styles.version}>Version {data.consent_version}</Text>
            </View>
            {notice.paragraphs.map((paragraph, index) => (
              <NoticeParagraph key={`${index}-${paragraph.slice(0, 16)}`} paragraph={paragraph} />
            ))}
          </View>
        ) : null}
      </ScrollView>

      <View style={styles.footer}>
        {submitError ? <Notice type="error">{submitError}</Notice> : null}
        <Button title="I agree" onPress={agree} loading={busy} disabled={!data} big />
        <Button title="I don’t agree · Log out" variant="destructive" onPress={logout} disabled={busy} />
      </View>
    </SafeAreaView>
  );
}

function splitNotice(text) {
  const [title = 'Data Privacy Notice', ...rest] = text.split('\n');
  return { title, paragraphs: rest.join('\n').split(/\n\s*\n/).map((part) => part.trim()).filter(Boolean) };
}

function NoticeParagraph({ paragraph }) {
  const lines = paragraph.split('\n').map((line) => line.trim()).filter(Boolean);
  if (lines.some((line) => line.startsWith('- '))) {
    const intro = lines.filter((line) => !line.startsWith('- ')).join(' ');
    return (
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Information collected</Text>
        {intro ? <Text style={styles.body}>{intro}</Text> : null}
        {lines.filter((line) => line.startsWith('- ')).map((line) => <Text key={line} style={styles.bullet}>·  {line.slice(2)}</Text>)}
      </View>
    );
  }
  const divider = paragraph.indexOf(':');
  if (divider > 0 && divider < 32) {
    return (
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>{paragraph.slice(0, divider)}</Text>
        <Text style={styles.body}>{paragraph.slice(divider + 1).trim()}</Text>
      </View>
    );
  }
  return <Text style={styles.body}>{paragraph}</Text>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  header: { paddingHorizontal: spacing.xl, paddingTop: spacing.lg, paddingBottom: spacing.md },
  eyebrow: { color: colors.primary, fontSize: 12, fontWeight: '700', letterSpacing: 1.1, marginBottom: spacing.sm },
  title: { fontSize: 25, lineHeight: 31 },
  intro: { ...typography.muted, marginTop: spacing.xs },
  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: spacing.lg, paddingBottom: spacing.md, flexGrow: 1 },
  noticeCard: { backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, padding: spacing.lg, gap: spacing.md },
  noticeHeading: { gap: spacing.xs, paddingBottom: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.border },
  noticeTitle: { color: colors.text, fontSize: 17, lineHeight: 23, fontWeight: '700' },
  version: { ...typography.muted, fontSize: 12 },
  section: { gap: spacing.xs },
  sectionTitle: { color: colors.text, fontSize: 14, lineHeight: 20, fontWeight: '700' },
  body: { ...typography.body },
  bullet: { ...typography.body, paddingLeft: spacing.md, marginLeft: spacing.xs },
  footer: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.sm, gap: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.card },
});
