// Gets the phone's GPS position for time-in / time-out.
// Returns { location: { latitude, longitude } } or { location: null, problem }
// so the screen can ask "continue without location?" (the record is then
// flagged for the coordinator, as CLAUDE.md requires).
import * as Location from 'expo-location';

const GPS_TIMEOUT_MS = 15000;

function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms)),
  ]);
}

export async function getCurrentLocation() {
  const { status } = await Location.requestForegroundPermissionsAsync();
  if (status !== 'granted') {
    return { location: null, problem: 'Location permission is not allowed for InternSync.' };
  }
  if (!(await Location.hasServicesEnabledAsync())) {
    return { location: null, problem: 'Location (GPS) is turned off on this phone.' };
  }

  try {
    const position = await withTimeout(
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
      GPS_TIMEOUT_MS,
    );
    return { location: { latitude: position.coords.latitude, longitude: position.coords.longitude } };
  } catch {
    // Indoors the GPS can be slow; a position from the last minute is good enough.
    const last = await Location.getLastKnownPositionAsync({ maxAge: 60000 });
    if (last) return { location: { latitude: last.coords.latitude, longitude: last.coords.longitude } };
    return { location: null, problem: "Couldn't get your location in time." };
  }
}
