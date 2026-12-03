// Push notifications (expo-notifications + Expo Push Service).
//
// IMPORTANT: on Android, Expo Go cannot receive push notifications (since
// Expo SDK 53). They work in a development build or the real APK. In Expo Go
// the app simply reports "not available" and keeps working normally.
import { useEffect } from 'react';
import { Platform } from 'react-native';
import { router } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import * as Device from 'expo-device';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { api } from './api';

// Show notifications even while the app is open.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

const inExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

// Last registration result, shown on the Profile screen.
let status = { enabled: false, message: 'Not set up yet.' };
const statusListeners = new Set();

export function getPushStatus() {
  return status;
}

export function onPushStatusChange(listener) {
  statusListeners.add(listener);
  return () => statusListeners.delete(listener);
}

export async function getNotificationPermission() {
  try {
    const permission = await Notifications.getPermissionsAsync();
    return permission.granted;
  } catch {
    return null;
  }
}

function updatePushStatus(next) {
  status = next;
  statusListeners.forEach((listener) => listener(next));
  return next;
}

// Asks for permission and returns this phone's Expo push token,
// or { token: null, message } explaining why notifications are off.
async function getPushToken() {
  if (Platform.OS === 'android') {
    // Android needs a channel BEFORE asking for permission (Android 13+).
    // The id must match the channelId the backend sends ('default').
    await Notifications.setNotificationChannelAsync('default', {
      name: 'InternSync',
      importance: AndroidImportance.HIGH,
    });
  }
  if (inExpoGo && Platform.OS === 'android') {
    return { token: null, message: 'Not available in Expo Go. Use the InternSync app build (development build or APK).' };
  }
  if (!Device.isDevice) return { token: null, message: 'Push notifications need a real phone, not an emulator.' };

  let { status: permission } = await Notifications.getPermissionsAsync();
  if (permission !== 'granted') ({ status: permission } = await Notifications.requestPermissionsAsync());
  if (permission !== 'granted') {
    return { token: null, message: 'Notifications are turned off for InternSync in your phone settings.' };
  }

  const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  if (!projectId) return { token: null, message: 'The app has no EAS project ID yet (run "eas init").' };
  const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
  return { token: data };
}

// Gets the token and sends it to the backend. Never throws.
export async function registerForPushNotifications() {
  try {
    const { token, message } = await getPushToken();
    if (!token) {
      return updatePushStatus({ enabled: false, message });
    }
    await api('/push-tokens', { method: 'POST', body: { token } });
    return updatePushStatus({ enabled: true, message: 'Reminders and updates are enabled on this device.' });
  } catch (err) {
    // An APK built without Firebase (google-services.json) can't get a push token.
    const notSetUp = /firebase|googleServicesFile/i.test(err.message);
    return updatePushStatus({
      enabled: false,
      message: notSetUp
        ? 'Push notifications are not set up in this version of the app yet. Everything else works normally.'
        : `Could not turn on notifications: ${err.message}`,
    });
  }
}

// Used in the root layout: registers after login, and opens the right screen
// when a notification is tapped (data.url from the backend, e.g. '/student/requests').
export function usePushNotifications(ready) {
  const response = Notifications.useLastNotificationResponse();

  useEffect(() => {
    if (ready) registerForPushNotifications();
  }, [ready]);

  useEffect(() => {
    const url = response?.notification.request.content.data?.url;
    if (ready && typeof url === 'string') {
      router.push(url);
      Notifications.clearLastNotificationResponseAsync();
    }
  }, [ready, response]);
}
