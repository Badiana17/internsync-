// A field that opens the phone's date or time picker.
// value / onChange use a plain JS Date (the picked day or clock time).
import { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { colors, radius, spacing } from '../theme';
import { formatDate, formatShiftTime, pickerToHhmm, pickerToYmd } from '../time';

export default function DateTimeField({ label, mode = 'date', value, onChange, minimumDate, maximumDate, disabled = false }) {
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
      <Pressable
        onPress={open}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${text}`}
        accessibilityState={{ disabled, expanded: showIos }}
        style={[styles.box, disabled && styles.disabled]}
      >
        <Text style={styles.value}>{text}</Text>
      </Pressable>
      {showIos && !disabled && (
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
  field: { gap: spacing.xs, flex: 1, minWidth: 110 },
  label: { fontSize: 14, fontWeight: '600', color: colors.text },
  box: {
    justifyContent: 'center',
    minHeight: 46,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
  },
  value: { fontSize: 16, color: colors.text, fontWeight: '600' },
  disabled: { opacity: 0.55 },
});
