// One student: details, progress, schedule, attendance history, and a link to
// their OJT Evaluation Form.
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { api } from '../../../src/api';
import { useLoad } from '../../../src/useLoad';
import { formatDate, formatDays, formatHours, formatShiftTime, manilaToday } from '../../../src/time';
import RecordItem from '../../../src/components/RecordItem';
import { Button, Card, Divider, EmptyState, InfoRow, Loading, Muted, Notice, PageHeading, ProgressBar, Screen, Subtitle } from '../../../src/components/ui';

export default function StudentDetail() {
  const { id } = useLocalSearchParams();
  const { data, error, loading, refreshing, refresh, reload } = useLoad(async () => {
    const [p, a, s] = await Promise.all([
      api(`/students/${id}/progress`),
      api(`/students/${id}/attendance`),
      api(`/students/${id}/schedules`),
    ]);
    return { student: p.student, progress: p.progress, records: a.records, ...s };
  });

  if (loading) return <Loading />;
  if (!data) return <Screen><Notice type="error">{error}</Notice><Button title="Try again" onPress={reload} /></Screen>;

  const { student, progress, records, schedules, current_schedule_id: currentId } = data;
  const current = schedules.find((s) => s.id === currentId);
  const upcoming = schedules.filter((s) => s.effective_from > manilaToday());
  const waiting = student.pending_corrections + student.flagged_records;

  return (
    <Screen refreshing={refreshing} onRefresh={refresh}>
      <Stack.Screen options={{ title: 'Student details' }} />
      <PageHeading title={student.full_name} />
      {error ? <Notice type="error">{error}</Notice> : null}

      <Card>
        <Subtitle>Placement</Subtitle>
        <Divider />
        <InfoRow label="Student no." value={student.student_no} />
        <InfoRow label="Program" value={student.program} />
        <InfoRow label="Company" value={student.company_name ?? 'Not assigned'} />
        {!student.is_active ? <Notice type="warning">This account is deactivated.</Notice> : null}
      </Card>

      <Button title="OJT Evaluation Form" variant="secondary" onPress={() => router.push(`/coordinator/evaluation/${id}`)} />

      {waiting > 0 ? (
        <Button title={`Review ${waiting} pending item${waiting > 1 ? 's' : ''}`} onPress={() => router.push('/coordinator/approvals')} />
      ) : null}

      <Card>
        <Subtitle>Progress · {Math.round(progress.progress_percent)}%</Subtitle>
        <ProgressBar percent={progress.progress_percent} />
        <InfoRow label="Approved rendered" value={`${formatHours(progress.rendered_hours)} of ${progress.required_hours} h`} />
        <InfoRow label="Remaining" value={`${formatHours(progress.remaining_hours)} h`} />
        {progress.pending_review_hours > 0 ? (
          <InfoRow label="Waiting for review" value={`${formatHours(progress.pending_review_hours)} h`} />
        ) : null}
        <InfoRow
          label="Projected finish"
          value={progress.completed ? 'Completed' : progress.projected_completion_date ? formatDate(progress.projected_completion_date) : '—'}
        />
      </Card>

      <Card>
        <Subtitle>Schedule</Subtitle>
        {current ? (
          <>
            <InfoRow label="Days" value={formatDays(current.days)} />
            <InfoRow label="Shift" value={`${formatShiftTime(current.shift_start)} – ${formatShiftTime(current.shift_end)}`} />
            <InfoRow label="Since" value={formatDate(current.effective_from)} />
          </>
        ) : (
          <Muted>No schedule in effect today.</Muted>
        )}
        {upcoming.map((s) => (
          <Muted key={s.id}>
            From {formatDate(s.effective_from, { year: false })}: {formatDays(s.days)}, {formatShiftTime(s.shift_start)} – {formatShiftTime(s.shift_end)}
          </Muted>
        ))}
        <Button
          title={schedules.length ? 'Change schedule' : 'Set schedule'}
          variant="secondary"
          onPress={() => router.push(`/coordinator/schedule/${id}`)}
        />
      </Card>

      <Subtitle>Attendance history</Subtitle>
      {records.length === 0 ? <EmptyState text="No attendance yet." /> : null}
      {records.map((r) => <RecordItem key={r.id} record={r} />)}
    </Screen>
  );
}
