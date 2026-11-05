// File a correction request. Opened two ways:
// - from History, for one record (recordId + its times are passed in), or
// - "missing day": no record at all, so the date and both times are needed.
// The original record is never changed; the coordinator approves or rejects.
import { useState } from 'react';
import { Alert, StyleSheet, Switch, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { api, describeError } from '../../src/api';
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
  const [error, setError] = useState(null);

  async function submit() {
    if (!fixIn && !fixOut) return setError('Choose the time in, the time out, or both.');
    if (reason.trim().length < 5) return setError('Please explain what happened (at least 5 characters).');
    setBusy(true);
    setError(null);
    try {
      await api('/me/corrections', {
        method: 'POST',
        body: {
          ...(hasRecord ? { attendance_record_id: Number(params.recordId) } : { work_date: pickerToYmd(date) }),
          ...(fixIn && { requested_time_in: pickerToHhmm(timeIn) }),
          ...(fixOut && { requested_time_out: pickerToHhmm(timeOut) }),
          reason: reason.trim(),
        },
      });
      Alert.alert('Request sent', 'Your coordinator will review it. You can follow it in "My requests".');
      router.back();
    } catch (err) {
      setError(describeError(err));
      setBusy(false);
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
          <DateTimeField label="Date" mode="date" value={date} onChange={setDate} maximumDate={ymdToPicker(today)} />
        </Card>
      )}

      <Card>
        <Toggle
          label="Correct the time in"
          value={fixIn}
          onChange={setFixIn}
          locked={!hasRecord}
        />
        {fixIn ? <DateTimeField label="Correct time in" mode="time" value={timeIn} onChange={setTimeIn} /> : null}
        <Toggle
          label="Correct the time out"
          value={fixOut}
          onChange={setFixOut}
          locked={!hasRecord || missingTimeOut}
        />
        {fixOut ? <DateTimeField label="Correct time out" mode="time" value={timeOut} onChange={setTimeOut} /> : null}
        <Muted>Philippine time. A time out earlier than the time in means the next day (night shift).</Muted>
      </Card>

      <Card>
        <Field
          label="Reason"
          placeholder="e.g. My phone battery died so I couldn't time out."
          value={reason}
          onChangeText={setReason}
          multiline
          maxLength={1000}
        />
      </Card>

      {error ? <Notice type="error">{error}</Notice> : null}
      <Button title="Send request" onPress={submit} loading={busy} />
    </Screen>
  );
}

// locked = always on (required for this kind of request)
function Toggle({ label, value, onChange, locked }) {
  return (
    <View style={styles.toggle}>
      <Text style={styles.toggleLabel}>{label}</Text>
      <Switch
        value={value}
        onValueChange={onChange}
        disabled={locked}
        trackColor={{ true: colors.primary }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  toggle: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: spacing.xs },
  toggleLabel: { fontSize: 15, fontWeight: '600', color: colors.text },
});
