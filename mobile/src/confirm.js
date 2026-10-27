// Alert.alert as a promise: `if (await confirm('Log out?')) ...`
import { Alert } from 'react-native';

export function confirm(title, message, okText = 'OK', { destructive = false } = {}) {
  return new Promise((resolve) => {
    Alert.alert(
      title,
      message,
      [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        { text: okText, style: destructive ? 'destructive' : 'default', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}
