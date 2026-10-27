// Admins use the web admin console, not the mobile app.
import { useAuth } from '../src/auth';
import { Button, Card, Muted, Screen, Title } from '../src/components/ui';

export default function AdminNotice() {
  const { user, logout } = useAuth();
  return (
    <Screen safeTop contentStyle={{ flexGrow: 1, justifyContent: 'center' }}>
      <Card>
        <Title>Hi, {user?.full_name}</Title>
        <Muted>
          Administrator accounts are managed in the InternSync admin console on a computer. The mobile app is
          for students and coordinators.
        </Muted>
        <Button title="Log out" onPress={logout} />
      </Card>
    </Screen>
  );
}
