// Student dashboard: today's schedule, the big Time In / Time Out button,
// and OJT progress.
import { useCallback, useRef, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { launchCameraAsync, requestCameraPermissionsAsync } from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { File } from 'expo-file-system';
import Svg, { Circle } from 'react-native-svg';
import { useFocusEffect } from 'expo-router';
import { api } from '../../../src/api';
import { useAuth } from '../../../src/auth';
import { useLoad } from '../../../src/useLoad';
import { getCurrentLocation } from '../../../src/location';
import { confirm } from '../../../src/confirm';
import { formatDate, formatFullDate, formatHours, formatShiftTime, formatTime, manilaGreeting } from '../../../src/time';
import RecordItem from '../../../src/components/RecordItem';
import LocationCheck from '../../../src/components/LocationCheck';
import ElapsedTimer from '../../../src/components/ElapsedTimer';
import {
  Button, Card, Divider, InfoRow, Loading, Muted, Notice, PageHeading, Screen, StatusBadge, Subtitle, Title,
} from '../../../src/components/ui';
import { spacing } from '../../../src/theme';

export default function StudentDashboard() {
  const { user } = useAuth();
  const { data, error, loading, refreshing, refresh, reload } = useLoad(async () => {
    const [today, { progress }] = await Promise.all([api('/me/today'), api('/me/progress')]);
    return { ...today, progress };
  });
  const [busy, setBusy] = useState(null); // null | 'location' | 'saving'
  const punching = useRef(false);
  const [result, setResult] = useState(null); // { type, text } after time in/out
  const [checkKey, setCheckKey] = useState(0); // bump to re-check "inside / outside"
  const [greeting, setGreeting] = useState(manilaGreeting);
  const [cameraNotice, setCameraNotice] = useState(null);

  useFocusEffect(useCallback(() => {
    setGreeting(manilaGreeting());
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        setGreeting(manilaGreeting());
        reload();
      }
    });
    return () => listener.remove();
  }, [reload]));

  function refreshAll() {
    setGreeting(manilaGreeting());
    setCheckKey((k) => k + 1);
    refresh();
  }

  async function punch() {
    if (punching.current) return;
    punching.current = true;
    const action = data.open_record ? 'time-out' : 'time-in';
    setResult(null);
    setCameraNotice(null);
    setBusy('location');
    try {
      const { location, problem } = await getCurrentLocation();
      let proofPhoto;
      if (action === 'time-in') {
        const permission = await requestCameraPermissionsAsync();
        if (!permission.granted) {
          setCameraNotice('Allow camera access to take the required time-in proof photo.');
          return;
        }
        const captured = await launchCameraAsync({ mediaTypes: ['images'], cameraType: 'back', quality: 0.7 });
        if (captured.canceled) return;
        setBusy('saving');
        const asset = captured.assets[0];
        const image = await ImageManipulator.manipulate(asset.uri).resize({ width: 320 }).renderAsync();
        const jpeg = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.5, base64: true });
        proofPhoto = jpeg.base64;
        try { new File(jpeg.uri).delete(); } catch { /* temporary camera image */ }
      }
      if (!location) {
        const goOn = await confirm(
          'Location unavailable',
          `${problem}\n\nYou can continue, but your coordinator will have to review this record before it counts.`,
          'Continue anyway',
        );
        if (!goOn) return;
      }

      setBusy('saving');
      // Only the location is sent. The SERVER records the time.
      try {
        const res = await api(`/attendance/${action}`, { method: 'POST', body: { ...(location ?? {}), ...(proofPhoto ? { proof_photo: proofPhoto } : {}) } });
        setResult({ type: res.record.status === 'approved' ? 'success' : 'warning', text: res.message });
      } finally {
        setCheckKey((k) => k + 1);
        await reload();
      }
    } catch (err) {
      setResult({ type: 'error', text: err.message });
    } finally {
      punching.current = false;
      setBusy(null);
    }
  }

  if (loading) return <Loading label="Loading today’s attendance…" />;
  if (!data) {
    return (
      <Screen bottomInset={false}>
        <Notice type="error">{error}</Notice>
        <Button title="Try again" onPress={reload} />
      </Screen>
    );
  }

  const { today, holiday, is_workday: isWorkday, schedule, company, open_record: open, records, progress } = data;
  const latest = records.filter((record) => record.status !== 'superseded').at(-1);
  const attendanceTitle = open ? 'Timed in' : latest?.time_out ? 'Timed out' : latest ? 'Missing time out' : 'Not timed in yet';
  const status = open ?? latest;
  const firstName = user.full_name?.trim().split(/\s+/)[0];

  return (
    <Screen bottomInset={false} refreshing={refreshing} onRefresh={refreshAll}>
      <PageHeading title={firstName ? `${greeting}, ${firstName}!` : greeting} description={formatFullDate(today)} />
      {error ? (
        <>
          <Notice type="error">{error}</Notice>
          <Button title="Refresh attendance" variant="secondary" onPress={refreshAll} />
        </>
      ) : null}

      <Card>
        <Subtitle>Today’s attendance</Subtitle>
        <View style={styles.attendanceHead}>
          <Title style={styles.attendanceTitle}>{attendanceTitle}</Title>
          {status && (!open || status.status === 'pending') ? (
            <StatusBadge status={status.status} label={status.status === 'pending' ? 'Needs review' : undefined} />
          ) : null}
        </View>
        <InfoRow
          label="Scheduled shift"
          value={isWorkday ? `${formatShiftTime(schedule.shift_start)} – ${formatShiftTime(schedule.shift_end)}` : holiday ?? 'No shift scheduled'}
        />
        {open ? (
          <ElapsedTimer timeIn={open.time_in} shiftEnd={open.work_date === today ? schedule?.shift_end : null} />
        ) : latest?.time_out ? <InfoRow label="Last time out" value={formatTime(latest.time_out)} /> : null}
        {open && open.work_date !== today ? <InfoRow label="Open shift date" value={formatDate(open.work_date)} /> : null}
        {company ? (
          <LocationCheck
            key={`${company.latitude},${company.longitude},${checkKey}`}
            company={company}
            action={open ? 'time out' : 'time in'}
          />
        ) : (
          <Notice type="warning" title="Company assignment needed">
            Contact your coordinator to record attendance.
          </Notice>
        )}
        {!isWorkday && !open && company ? (
          <Muted>Your coordinator will review attendance recorded on this unscheduled day.</Muted>
        ) : null}
        <Button
          big
          title={busy === 'location' ? 'Getting location…' : busy === 'saving' ? 'Saving attendance…' : open ? 'Time Out' : 'Time In'}
          onPress={punch}
          loading={!!busy}
          disabled={!company || !!error || refreshing || (!open && !data.can_time_in)}
        />
        {!open && !data.can_time_in && data.time_in_unavailable_reason ? (
          <Notice type="warning">{data.time_in_unavailable_reason}</Notice>
        ) : null}
        {cameraNotice ? <Notice type="warning">{cameraNotice}</Notice> : null}
        {result ? <Notice type={result.type}>{result.text}</Notice> : null}
      </Card>

      <Card>
        <Subtitle>OJT progress</Subtitle>
        <View style={styles.progressSummary}>
          <ProgressDonut percent={progress.progress_percent} />
          <View style={styles.progressHours}>
            <Muted>Approved rendered hours</Muted>
            <Subtitle>{formatHours(progress.rendered_hours)} / {progress.required_hours} h</Subtitle>
          </View>
        </View>
        <Divider />
        <InfoRow label="Remaining hours" value={`${formatHours(progress.remaining_hours)} h`} />
        <InfoRow label="Waiting for review" value={`${formatHours(progress.pending_review_hours)} h`} />
        <InfoRow
          label="Projected completion"
          value={
            progress.completed
              ? 'Completed'
              : progress.projected_completion_date
                ? formatDate(progress.projected_completion_date)
                : 'Unavailable'
          }
        />
      </Card>

      {records.length ? (
        <>
          <Subtitle>Today’s records</Subtitle>
          {records.map((r) => <RecordItem key={r.id} record={r} />)}
        </>
      ) : null}
    </Screen>
  );
}

function ProgressDonut({ percent }) {
  const value = Math.min(100, Math.max(0, Number(percent) || 0));
  const radius = 24;
  const circumference = 2 * Math.PI * radius;
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={`OJT progress ${value}%`} accessibilityValue={{ min: 0, max: 100, now: value }}>
      <Svg width={64} height={64} viewBox="0 0 64 64">
        <Circle cx="32" cy="32" r={radius} fill="none" stroke="#DCE6F5" strokeWidth="8" />
        <Circle cx="32" cy="32" r={radius} fill="none" stroke="#2457C5" strokeWidth="8" strokeDasharray={`${circumference * value / 100} ${circumference}`} strokeLinecap="round" rotation="-90" origin="32, 32" />
      </Svg>
      <View pointerEvents="none" style={styles.donutLabel}><Muted style={styles.donutText}>{Math.round(value)}%</Muted></View>
    </View>
  );
}

const styles = StyleSheet.create({
  attendanceHead: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  attendanceTitle: { fontSize: 23, lineHeight: 28 },
  progressSummary: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.lg, paddingVertical: spacing.xs },
  progressHours: { flexShrink: 1, gap: spacing.xs, alignItems: 'center', justifyContent: 'center' },
  donutLabel: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  donutText: { fontSize: 12, fontWeight: '700', color: '#172B4D' },
});
