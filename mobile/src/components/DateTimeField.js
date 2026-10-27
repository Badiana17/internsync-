// A field that opens the phone's date or time picker.
// value / onChange use a plain JS Date (the picked day or clock time).
import { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { colors, radius, spacing } from '../theme';
import { formatDate, formatShiftTime, pickerToHhmm, pickerToYmd } from '../time';

export default function DateTimeField({ label, mode = 'date', value, onChange, minimumDate, maximumDate }) {
  const [showIos, setShowIos] = useState(false);
  const text = mode === 'date' ? formatDate(pickerToYmd(value)) : formatShiftTime(pickerToHhmm(value));

  function open() {
    if (Platform.OS === 'android') {
      // Android shows the picker as a dialog.
      DateTimePickerAndroid.open({
        value,
        mode,
        is24Hour: false,
        minimumDate,
        maximumDate,
        onValueChange: (_event, date) => date && onChange(date),
      });
    } else {
      setShowIos((shown) => !shown);
    }
  }

  return (
    <View style={styles.field}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <Pressable onPress={open} style={styles.box}>
        <Text style={styles.value}>{text}</Text>
        <Text style={styles.change}>Change</Text>
      </Pressable>
      {showIos && (
        <DateTimePicker
          value={value}
          mode={mode}
          display="spinner"
          minimumDate={minimumDate}
          maximumDate={maximumDate}
          onChange={(_event, date) => date && onChange(date)}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: spacing.xs, flex: 1 },
  label: { fontSize: 14, fontWeight: '600', color: colors.text },
  box: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
  },
  value: { fontSize: 16, color: colors.text, fontWeight: '600' },
  change: { fontSize: 13, color: colors.primary, fontWeight: '700' },
});
