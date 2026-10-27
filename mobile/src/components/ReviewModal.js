// Pop-up for a coordinator to approve or reject something, with an optional note.
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, StyleSheet, Text, View } from 'react-native';
import { Button, Field, Notice } from './ui';
import { colors, radius, spacing } from '../theme';

// action: 'approve' | 'reject' | null (closed)
export default function ReviewModal({ action, title, onSubmit, onClose }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (action) {
      setNote('');
      setError(null);
    }
  }, [action]);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await onSubmit(note.trim() || undefined);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const approving = action === 'approve';
  return (
    <Modal visible={!!action} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.backdrop} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.sheet}>
          <Text style={styles.title}>{approving ? 'Approve' : 'Reject'}: {title}</Text>
          <Field
            label="Note (optional)"
            placeholder={approving ? 'e.g. Confirmed with the supervisor' : 'e.g. No proof of attendance'}
            value={note}
            onChangeText={setNote}
            multiline
            maxLength={1000}
          />
          {error ? <Notice type="error">{error}</Notice> : null}
          <View style={styles.row}>
            <Button title="Cancel" variant="secondary" onPress={onClose} style={{ flex: 1 }} disabled={busy} />
            <Button
              title={approving ? 'Approve' : 'Reject'}
              variant={approving ? 'success' : 'danger'}
              onPress={submit}
              loading={busy}
              style={{ flex: 1 }}
            />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.5)', justifyContent: 'center', padding: spacing.lg },
  sheet: { backgroundColor: colors.card, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.md },
  title: { fontSize: 17, fontWeight: '700', color: colors.text },
  row: { flexDirection: 'row', gap: spacing.md },
});
