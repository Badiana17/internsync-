// Push notifications through the Expo Push Service.
// https://docs.expo.dev/push-notifications/sending-notifications/
//
// Notifications are "best effort": if Expo is down, the action that caused
// the notification (e.g. approving a correction) still succeeds.
const { recordError } = require('./errorLog');

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const MAX_PER_REQUEST = 100; // Expo's limit

// Expo push tokens look like ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]
const PUSH_TOKEN_PATTERN = /^Expo(nent)?PushToken\[[A-Za-z0-9_-]+\]$/;

// Sends up to 100 messages to Expo; returns one "ticket" per message.
async function sendToExpo(messages) {
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
  // Only needed if "enhanced push security" is turned on in the Expo dashboard.
  if (process.env.EXPO_ACCESS_TOKEN) headers.Authorization = `Bearer ${process.env.EXPO_ACCESS_TOKEN}`;
  const res = await fetch(EXPO_PUSH_URL, {
    method: 'POST',
    headers,
    body: JSON.stringify(messages),
    signal: AbortSignal.timeout(15_000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Expo push service answered ${res.status}: ${JSON.stringify(body.errors ?? body)}`);
  return body.data ?? [];
}

// Tests replace this so no real notifications are sent.
let transport = sendToExpo;
function setPushTransport(fn) {
  transport = fn ?? sendToExpo;
}

// Sends one notification to every phone registered by these users.
// message: { title, body, data } — data.url tells the app which screen to open.
// Returns { sent } (number of phones Expo accepted).
async function notifyUsers(db, userIds, { title, body, data = {} }) {
  if (!userIds.length) return { sent: 0 };
  try {
    await db.query(
      `INSERT INTO mobile_notifications (user_id, title, body, destination)
         SELECT DISTINCT recipient, $2, $3, $4 FROM unnest($1::integer[]) AS recipient`,
      [userIds, title, body, typeof data.url === 'string' ? data.url : null],
    );
  } catch (err) {
    recordError({ path: 'mobile notification inbox', message: err.message });
  }
  const { rows: tokens } = await db.query(
    'SELECT token FROM push_tokens WHERE user_id = ANY($1)',
    [userIds],
  );
  if (tokens.length === 0) return { sent: 0 };

  const messages = tokens.map(({ token }) => ({
    to: token,
    title,
    body,
    data,
    sound: 'default',
    channelId: 'default', // the Android channel the app creates
    priority: 'high',
  }));

  let sent = 0;
  const deadTokens = [];
  for (let i = 0; i < messages.length; i += MAX_PER_REQUEST) {
    const batch = messages.slice(i, i + MAX_PER_REQUEST);
    const tickets = await transport(batch);
    tickets.forEach((ticket, j) => {
      if (ticket.status === 'ok') sent++;
      // The app was uninstalled or notifications were reset: stop sending to it.
      else if (ticket.details?.error === 'DeviceNotRegistered') deadTokens.push(batch[j].to);
      else console.error('Push ticket error:', ticket.message);
    });
  }
  if (deadTokens.length) await db.query('DELETE FROM push_tokens WHERE token = ANY($1)', [deadTokens]);
  return { sent };
}

// Like notifyUsers, but never throws: a failed notification is logged and ignored.
async function notifySafely(db, userIds, message) {
  try {
    return await notifyUsers(db, userIds, message);
  } catch (err) {
    console.error('Push notification failed:', err.message);
    recordError({ path: 'push notifications', message: err.message });
    return { sent: 0 };
  }
}

module.exports = { PUSH_TOKEN_PATTERN, notifyUsers, notifySafely, setPushTransport };
