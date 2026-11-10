// Small wrapper around fetch for talking to the InternSync backend.
//
// - Adds the login token to every request.
// - The free Render server sleeps after ~15 min idle and needs up to a minute
//   to wake up. If a request takes more than a few seconds we tell the app
//   (onSlowChange) so it can show "Waking up the server…", and we wait up to
//   75 seconds before giving up. GET requests are retried once.
// - A 401 on a logged-in request means the session expired: we call the
//   unauthorized handler, which logs the user out.
import { File, Paths } from 'expo-file-system';

const BASE_URL = (process.env.EXPO_PUBLIC_API_URL || '').replace(/\/+$/, '');
const SLOW_AFTER_MS = 3000;
const TIMEOUT_MS = 75000;

let authToken = null;
let onUnauthorized = () => {};
const slowListeners = new Set();
let slowCount = 0;

export class ApiError extends Error {
  constructor(message, status = 0, body = {}) {
    super(message);
    this.status = status; // 0 = no response (network problem)
    this.code = body.code;
    this.body = body;
  }
}

// Readable text for an error, including the server's per-field messages
// (e.g. "Password must be at least 8 characters.").
export function describeError(err) {
  const fields = err?.body?.fields;
  if (fields?.length) return fields.map((f) => f.message).join('\n');
  return err?.message || 'Something went wrong. Please try again.';
}

export function setAuthToken(token) {
  authToken = token;
}

export function setUnauthorizedHandler(handler) {
  onUnauthorized = handler;
}

// Subscribe to "a request is taking long" changes. Returns an unsubscribe function.
export function onSlowChange(listener) {
  slowListeners.add(listener);
  return () => slowListeners.delete(listener);
}

function changeSlowCount(delta) {
  slowCount += delta;
  slowListeners.forEach((listener) => listener(slowCount > 0));
}

async function fetchWithTimeout(url, options) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

// raw: true returns the response as plain text (e.g. a CSV file) instead of JSON.
export async function api(path, { method = 'GET', body, raw = false } = {}) {
  if (!BASE_URL) {
    throw new ApiError('EXPO_PUBLIC_API_URL is not set. Add it to mobile/.env and restart Expo.');
  }
  const token = authToken;
  const options = {
    method,
    headers: {
      Accept: 'application/json',
      ...(body !== undefined && { 'Content-Type': 'application/json' }),
      ...(token && { Authorization: `Bearer ${token}` }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  };

  let markedSlow = false;
  const slowTimer = setTimeout(() => {
    markedSlow = true;
    changeSlowCount(+1);
  }, SLOW_AFTER_MS);

  let response;
  try {
    // Only GET is retried: retrying a POST like "time in" could do it twice.
    const attempts = method === 'GET' ? 2 : 1;
    for (let i = 1; i <= attempts; i++) {
      try {
        response = await fetchWithTimeout(BASE_URL + path, options);
        break;
      } catch (err) {
        if (i === attempts) {
          throw new ApiError(
            `Can't reach the server. Check your internet connection and try again.${__DEV__ ? ` (${BASE_URL})` : ''}`,
          );
        }
      }
    }
  } finally {
    clearTimeout(slowTimer);
    if (markedSlow) changeSlowCount(-1);
  }

  if (raw && response.ok) return response.text();

  let data = {};
  try {
    data = await response.json();
  } catch {
    // empty or non-JSON body
  }

  if (!response.ok) {
    if (response.status === 401 && token) onUnauthorized(data.error);
    throw new ApiError(data.error || 'Something went wrong. Please try again.', response.status, data);
  }
  return data;
}

// Downloads a file from the backend (e.g. a PDF) into the app's cache, with
// the login token. Returns the file's uri, ready for Sharing.shareAsync.
export async function downloadFile(path, fileName) {
  if (!BASE_URL) throw new ApiError('EXPO_PUBLIC_API_URL is not set.');
  const file = new File(Paths.cache, fileName);
  if (file.exists) file.delete();
  try {
    await File.downloadFileAsync(BASE_URL + path, file, {
      headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
    });
  } catch {
    throw new ApiError("Couldn't download the file. Check your internet connection and try again.");
  }
  return file.uri;
}
