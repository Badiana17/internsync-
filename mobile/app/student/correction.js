// File a correction request. Opened two ways:
// - from History, for one record (recordId + its times are passed in), or
// - "missing day": no record at all, so the date and both times are needed.
// The original record is never changed; the coordinator approves or rejects.
import { useRef, useState } from 'react';
import { Alert, StyleSheet, Switch, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { api, describeError } from '../../src/api';
import { confirm } from '../../src/confirm';
import { addDays, formatDate, formatTime, isoToPicker, manilaToday, pickerToHhmm, pickerToYmd, ymdToPicker } from '../../src/time';
import DateTimeField from '../../src/components/DateTimeField';
import { Button, Card, Field, Muted, Notice, Screen, Subtitle } from '../../src/components/ui';
import { colors, spacing } from '../../src/theme';

export default function CorrectionForm() {
  const params = useLocalSearchParams();
  const hasRecord = !!params.recordId;
  const missingTimeOut = hasRecord && !params.timeOut;
  const today = manilaToday();

  // A missing day can come pre-filled from the History calendar (workDate without recordId).
  const [date, setDate] = useState(ymdToPicker(params.workDate || addDays(today, -1)));
  const [fixIn, setFixIn] = useState(!hasRecord);
  const [fixOut, setFixOut] = useState(!hasRecord || missingTimeOut);
  const [timeIn, setTimeIn] = useState(hasRecord ? isoToPicker(params.timeIn) : ymdToPicker(today, '08:00'));
  const [timeOut, setTimeOut] = useState(params.timeOut ? isoToPicker(params.timeOut) : ymdToPicker(today, '17:00'));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const [error, setError] = useState(null);
  const [reasonError, setReasonError] = useState(null);

  async function submit() {
    if (submitting.current) return;
    if (!fixIn && !fixOut) return setError('Choose the time in, the time out, or both.');
    setError(null);
    if (reason.trim().length < 5) return setReasonError('Explain what happened in at least 5 characters.');
    setReasonError(null);
    submitting.current = true;
    const workDate = hasRecord ? params.workDate : pickerToYmd(date);
    let sent = false;
    try {
      const agreed = await confirm('Send correction request?', `Your coordinator will review the changes for ${formatDate(workDate)}.`, 'Send request');
      if (!agreed) return;
      setBusy(true);
      await api('/me/corrections', {
        method: 'POST',
        body: {
          ...(hasRecord ? { attendance_record_id: Number(params.recordId) } : { work_date: workDate }),
          ...(fixIn && { requested_time_in: pickerToHhmm(timeIn) }),
          ...(fixOut && { requested_time_out: pickerToHhmm(timeOut) }),
          reason: reason.trim(),
        },
      });
      sent = true;
      router.back();
      Alert.alert('Request sent', 'Your coordinator will review it. Check My Requests for updates.');
    } catch (err) {
      setError(describeError(err));
    } finally {
      if (!sent) {
        submitting.current = false;
        setBusy(false);
      }
    }
  }

  return (
    <Screen>
      {hasRecord ? (
        <Card>
          <Subtitle>{formatDate(params.workDate)}</Subtitle>
          <Muted>
            Recorded: {formatTime(params.timeIn)} – {params.timeOut ? formatTime(params.timeOut) : 'no time-out'}
          </Muted>
        </Card>
      ) : (
        <Card>
          <Subtitle>Missing day</Subtitle>
          <Muted>For a day you worked but have no time-in record.</Muted>
          <DateTimeField label="Attendance date" mode="date" value={date} onChange={setDate} maximumDate={ymdToPicker(today)} disabled={busy} />
        </Card>
      )}

      <Card>
        <Toggle
          label="Correct the time in"
          value={fixIn}
          onChange={setFixIn}
          locked={!hasRecord || busy}
        />
        {fixIn ? <DateTimeField label="Correct time in" mode="time" value={timeIn} onChange={setTimeIn} disabled={busy} /> : null}
        <Toggle
          label="Correct the time out"
          value={fixOut}
          onChange={setFixOut}
          locked={!hasRecord || missingTimeOut || busy}
        />
        {fixOut ? <DateTimeField label="Correct time out" mode="time" value={timeOut} onChange={setTimeOut} disabled={busy} /> : null}
        <Muted>Philippine time. A time out earlier than the time in means the next day (night shift).</Muted>
      </Card>

      <Card>
        <Field
          label="Reason"
          placeholder="e.g. My phone battery died so I couldn't time out."
          value={reason}
          onChangeText={(text) => {
            setReason(text);
            setReasonError(null);
          }}
          error={reasonError}
          editable={!busy}
          multiline
          maxLength={1000}
        />
      </Card>

      {error ? <Notice type="error">{error}</Notice> : null}
      <Button title={busy ? 'Sending request…' : 'Send request'} onPress={submit} loading={busy} />
    </Screen>
  );
}

// locked = always on (required for this kind of request)
function Toggle({ label, value, onChange, locked }) {
  return (
    <View style={styles.toggle}>
      <Text style={styles.toggleLabel}>{label}</Text>
      <Switch
        accessibilityLabel={label}
        value={value}
        onValueChange={onChange}
        disabled={locked}
        trackColor={{ true: colors.primary }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  toggle: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 44, gap: spacing.sm },
  toggleLabel: { flexShrink: 1, fontSize: 15, fontWeight: '600', color: colors.text },
});
