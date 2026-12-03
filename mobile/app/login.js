import { useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useAuth } from '../src/auth';
import { describeError } from '../src/api';
import { Button, Card, Field, Muted, Notice, Screen, Subtitle } from '../src/components/ui';
import { colors, spacing } from '../src/theme';

export default function Login() {
  const { login, notice } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const signingIn = useRef(false);

  async function submit() {
    if (signingIn.current) return;
    if (!username.trim() || !password) {
      setError('Please enter your username and password.');
      return;
    }
    signingIn.current = true;
    setBusy(true);
    setError(null);
    try {
      await login(username.trim(), password);
      router.replace('/'); // index decides: change password, consent, or home
    } catch (err) {
      signingIn.current = false;
      setError(describeError(err)); // includes "account locked until ..." from the server
      setBusy(false);
    }
  }

  return (
    <Screen safeTop contentStyle={styles.content}>
      <View style={styles.brandBox}>
        <Text style={styles.brand}>InternSync</Text>
        <Muted>OJT scheduling and progress tracking</Muted>
      </View>

      <Card>
        <Subtitle>Log in to your account</Subtitle>
        {notice ? <Notice type="warning">{notice}</Notice> : null}
        <Field
          label="Username or email"
          value={username}
          onChangeText={setUsername}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="username"
          editable={!busy}
          returnKeyType="next"
        />
        <Field
          label="Password"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoComplete="password"
          editable={!busy}
          returnKeyType="go"
          onSubmitEditing={submit}
        />
        {error ? <Notice type="error">{error}</Notice> : null}
        <Button title={busy ? 'Logging in…' : 'Log in'} onPress={submit} loading={busy} />
      </Card>

      <Muted style={styles.help}>Forgot your password? Ask your system administrator to reset it.</Muted>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { flexGrow: 1, justifyContent: 'center' },
  brandBox: { alignItems: 'center', gap: spacing.xs, marginBottom: spacing.lg },
  brand: { fontSize: 30, fontWeight: '700', color: colors.primary },
  help: { textAlign: 'center' },
});
