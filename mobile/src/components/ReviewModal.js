// Pop-up for a coordinator to approve or reject something, with an optional note.
import { useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Field, Muted, Notice, Subtitle } from './ui';
import { colors, radius, spacing } from '../theme';

// Only mounted while one item is being reviewed.
export default function ReviewModal({ action, title, kind, onSubmit, onClose, onSuccess }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const saving = useRef(false);

  async function submit() {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setError(null);
    try {
      await onSubmit(note.trim() || undefined);
      onSuccess();
    } catch (err) {
      setError(err.message);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  const approving = action === 'approve';
  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => { if (!saving.current) onClose(); }}>
      <SafeAreaView style={styles.backdrop}>
        <KeyboardAvoidingView style={styles.keyboard} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
            <View style={styles.sheet} accessibilityViewIsModal>
              <Subtitle>{approving ? 'Approve' : 'Reject'} {kind}</Subtitle>
              <Muted>{title}</Muted>
              <Field
                label="Note (optional)"
                placeholder={approving ? 'e.g. Confirmed with the supervisor' : 'e.g. No proof of attendance'}
                value={note}
                onChangeText={setNote}
                multiline
                maxLength={1000}
                editable={!busy}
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
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(23, 43, 77, 0.5)' },
  keyboard: { flex: 1 },
  container: { flexGrow: 1, justifyContent: 'center', padding: spacing.lg },
  sheet: { width: '100%', maxWidth: 460, alignSelf: 'center', backgroundColor: colors.card, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.md },
  row: { flexDirection: 'row', gap: spacing.md },
});
