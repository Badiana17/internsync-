// Coordinator report (DFD 7.0 "Generate Reports"): attendance and progress of
// my students for a date range, plus a CSV export to share (Gmail, Messenger,
// Drive...) that opens in Excel or Google Sheets.
import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { api, describeError } from '../../../src/api';
import { addDays, formatDate, formatHours, manilaToday, pickerToYmd, ymdToPicker } from '../../../src/time';
import DateTimeField from '../../../src/components/DateTimeField';
import { Button, Card, Divider, EmptyState, InfoRow, Muted, Notice, PageHeading, ProgressBar, Screen, Subtitle } from '../../../src/components/ui';
import { colors, radius, spacing } from '../../../src/theme';

// Quick date ranges. Weeks start on Monday.
function quickRanges(today) {
  const daysSinceMonday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7;
  return [
    { label: 'This week', from: addDays(today, -daysSinceMonday), to: today },
    { label: 'Last 2 weeks', from: addDays(today, -13), to: today },
    { label: 'This month', from: `${today.slice(0, 8)}01`, to: today },
  ];
}

export default function Reports() {
  const today = manilaToday();
  const [from, setFrom] = useState(ymdToPicker(quickRanges(today)[0].from));
  const [to, setTo] = useState(ymdToPicker(today));
  const [report, setReport] = useState(null);
  const [busy, setBusy] = useState(null); // null | 'report' | 'csv'
  const [error, setError] = useState(null);
  const processing = useRef(false);
  const range = `from=${pickerToYmd(from)}&to=${pickerToYmd(to)}`;

  function setRange(newFrom, newTo) {
    setFrom(newFrom);
    setTo(newTo);
    setReport(null); // the shown report no longer matches the dates
    setError(null);
  }

  async function generate() {
    if (processing.current) return;
    if (pickerToYmd(from) > pickerToYmd(to)) return setError('Choose an end date on or after the start date.');
    processing.current = true;
    setBusy('report');
    setError(null);
    try {
      setReport(await api(`/reports/attendance?${range}`));
    } catch (err) {
      setError(describeError(err));
    } finally {
      processing.current = false;
      setBusy(null);
    }
  }

  async function exportCsv() {
    if (processing.current) return;
    processing.current = true;
    setBusy('csv');
    setError(null);
    try {
      const csv = await api(`/reports/attendance?${range}&format=csv`, { raw: true });
      const file = new File(Paths.cache, `attendance-report_${pickerToYmd(from)}_to_${pickerToYmd(to)}.csv`);
      if (file.exists) file.delete();
      file.create();
      // Starts with a BOM so Excel reads names like "Peñaranda" correctly.
      await file.write(`﻿${csv.replace(/^﻿/, '')}`);
      if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this phone.');
      await Sharing.shareAsync(file.uri, { mimeType: 'text/csv', dialogTitle: 'Share attendance report' });
    } catch (err) {
      setError(describeError(err));
    } finally {
      processing.current = false;
      setBusy(null);
    }
  }

  return (
    <Screen bottomInset={false}>
      <PageHeading title="Reports" description="Review attendance for a date range or export it as CSV." />
      <Card>
        <Subtitle>Date range</Subtitle>
        <View style={styles.quick}>
          {quickRanges(today).map((r) => (
            <Pressable
              key={r.label}
              accessibilityRole="button"
              accessibilityState={{ disabled: !!busy }}
              style={styles.preset}
              disabled={!!busy}
              onPress={() => setRange(ymdToPicker(r.from), ymdToPicker(r.to))}
            >
              <Text style={styles.chipText}>{r.label}</Text>
            </Pressable>
          ))}
        </View>
        <View style={styles.row}>
          <DateTimeField label="From" mode="date" value={from} onChange={(d) => setRange(d, to)} maximumDate={ymdToPicker(today)} disabled={!!busy} />
          <DateTimeField label="To" mode="date" value={to} onChange={(d) => setRange(from, d)} maximumDate={ymdToPicker(today)} disabled={!!busy} />
        </View>
        <Button title={busy === 'report' ? 'Generating report…' : 'Generate report'} onPress={generate} loading={busy === 'report'} disabled={!!busy} />
      </Card>

      {error ? <Notice type="error">{error}</Notice> : null}

      {report ? (
        <>
          <Muted style={styles.center}>
            {formatDate(report.from, { year: false })} – {formatDate(report.to)} · {report.students.length} student
            {report.students.length === 1 ? '' : 's'}
          </Muted>
          <Button
            title="Export CSV"
            variant="secondary"
            onPress={exportCsv}
            loading={busy === 'csv'}
            disabled={!!busy || report.students.length === 0}
          />
          {report.students.length === 0 ? <EmptyState text="No students are assigned to you." /> : null}
          {report.students.map(({ student, summary, progress }) => (
            <Card key={student.id}>
              <Subtitle>{student.full_name}</Subtitle>
              <Muted>{student.student_no} · {student.company_name ?? 'No company'}</Muted>
              <Divider />
              <InfoRow label="Approved hours" value={`${formatHours(summary.approved_hours)} h`} />
              {summary.pending_review_hours > 0 ? (
                <InfoRow label="Waiting for review" value={`${formatHours(summary.pending_review_hours)} h`} />
              ) : null}
              <InfoRow label="Days present" value={summary.days_present} />
              <InfoRow label="Absent (scheduled days)" value={summary.absent_days} />
              <InfoRow label="Late / undertime days" value={`${summary.late_days} / ${summary.undertime_days}`} />
              {summary.incomplete_records > 0 ? <InfoRow label="Missing time-outs" value={summary.incomplete_records} /> : null}

              <Divider />
              <Text style={styles.progressTitle}>Overall OJT progress · {Math.round(progress.progress_percent)}%</Text>
              <ProgressBar percent={progress.progress_percent} />
              <Muted>
                {formatHours(progress.rendered_hours)} of {progress.required_hours} h
                {progress.projected_completion_date ? ` · done by ${formatDate(progress.projected_completion_date, { year: false })}` : ''}
              </Muted>
            </Card>
          ))}
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  quick: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  preset: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipText: { color: colors.primaryDark, fontWeight: '700', fontSize: 13 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  center: { textAlign: 'center' },
  progressTitle: { fontSize: 14, fontWeight: '700', color: colors.text, marginTop: spacing.sm },
});
