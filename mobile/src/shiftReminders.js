// "Your shift starts soon" reminders, scheduled ON THE PHONE (local
// notifications): they arrive at the exact time even if the server is asleep,
// there's no internet, or the 8-hour session has expired.
//
// Whenever the student opens the app, we replace them with fresh ones for the
// next 14 days from their schedule (workdays only, holidays skipped), so a
// schedule change is picked up the next time the app is opened.
// Logging out removes them (someone else may use the phone next).
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { api } from './api';
import { addDays, formatShiftTime, manilaToday } from './time';

const MINUTES_BEFORE = 15;
const DAYS_AHEAD = 14;
const ID_PREFIX = 'shift-reminder-';
const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

const dayKey = (ymd) => DAY_KEYS[new Date(`${ymd}T00:00:00Z`).getUTCDay()];

// The schedule version in effect on a date (same rule as the server).
const scheduleOn = (schedules, ymd) =>
  schedules.find((s) => s.effective_from <= ymd && (!s.effective_to || s.effective_to >= ymd));

export async function cancelShiftReminders() {
  try {
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    await Promise.all(
      scheduled
        .filter((n) => n.identifier.startsWith(ID_PREFIX))
        .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)),
    );
  } catch {
    // Nothing scheduled, or notifications unavailable: nothing to cancel.
  }
}

// Never throws: reminders are a convenience, the app works without them.
export async function syncShiftReminders() {
  try {
    let { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') ({ status } = await Notifications.requestPermissionsAsync());
    if (status !== 'granted') return;
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'InternSync',
        importance: AndroidImportance.HIGH,
      });
    }

    const today = manilaToday();
    const last = addDays(today, DAYS_AHEAD);
    const years = [...new Set([today.slice(0, 4), last.slice(0, 4)])];
    const [{ current, upcoming }, ...holidayLists] = await Promise.all([
      api('/me/schedule'),
      ...years.map((y) => api(`/holidays?year=${y}`)),
    ]);
    const schedules = [current, ...upcoming].filter(Boolean);
    const holidays = new Set(holidayLists.flatMap((h) => h.holidays.map((d) => d.date)));

    await cancelShiftReminders();
    for (let ymd = today; ymd <= last; ymd = addDays(ymd, 1)) {
      const schedule = scheduleOn(schedules, ymd);
      if (!schedule || !schedule.days.includes(dayKey(ymd)) || holidays.has(ymd)) continue;
      // The shift start in Manila time (UTC+8), minus the lead time.
      const at = new Date(Date.parse(`${ymd}T${schedule.shift_start}:00+08:00`) - MINUTES_BEFORE * 60_000);
      if (at <= new Date()) continue;
      await Notifications.scheduleNotificationAsync({
        identifier: `${ID_PREFIX}${ymd}`,
        content: {
          title: `Your shift starts at ${formatShiftTime(schedule.shift_start)} ⏰`,
          body: "Don't forget to time in when you arrive.",
          data: { url: '/student' },
        },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId: 'default' },
      });
    }
  } catch {
    // Offline or the server is waking up: keep the reminders we already have.
  }
}
