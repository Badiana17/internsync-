import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useAuth } from '../src/auth';
import { describeError } from '../src/api';
import { Button, Card, Field, Muted, Notice, Screen } from '../src/components/ui';
import { colors, spacing } from '../src/theme';

export default function Login() {
  const { login, notice } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function submit() {
    if (!username.trim() || !password) {
      setError('Please enter your username and password.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await login(username.trim(), password);
      router.replace('/'); // index decides: change password, consent, or home
    } catch (err) {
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
        {notice ? <Notice type="warning">{notice}</Notice> : null}
        <Field
          label="Username or email"
          value={username}
          onChangeText={setUsername}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="username"
          returnKeyType="next"
        />
        <Field
          label="Password"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoComplete="password"
          returnKeyType="go"
          onSubmitEditing={submit}
        />
        {error ? <Notice type="error">{error}</Notice> : null}
        <Button title="Log in" onPress={submit} loading={busy} />
      </Card>

      <Muted style={styles.help}>Forgot your password? Ask your system administrator to reset it.</Muted>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { flexGrow: 1, justifyContent: 'center' },
  brandBox: { alignItems: 'center', gap: spacing.xs, marginBottom: spacing.lg },
  brand: { fontSize: 34, fontWeight: '800', color: colors.primary },
  help: { textAlign: 'center' },
});
