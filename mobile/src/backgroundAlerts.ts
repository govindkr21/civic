import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';
import { api } from './api';
import { supabase } from './supabase';

/**
 * Optional "nearby problem" alerts that work while the app is closed. OFF by default; the user turns it on from
 * Profile after reading a plain-language disclosure, and can turn it off at any time.
 *
 * Privacy by design: the phone's operating system wakes this task only after the user has moved a few hundred metres.
 * The position goes to the server once, only to ask "is there an open problem within 250 m?", and is not stored there.
 */
const TASK = 'cv-nearby-alerts';
const ON_KEY = 'cv_bg_alerts_on';
const LAST_KEY = 'cv_bg_last_check';
const NOTIFIED_KEY = 'cv_bg_notified_v1';
const MIN_GAP_MS = 5 * 60_000;     // never ask the server more than once every 5 minutes
const CHANNEL = 'nearby';

// Must be defined at the top level of a module that loads when the app starts.
TaskManager.defineTask(TASK, async ({ data, error }: any) => {
  if (error || !data?.locations?.length) return;
  try {
    if ((await AsyncStorage.getItem(ON_KEY)) !== '1') return;
    const last = Number((await AsyncStorage.getItem(LAST_KEY)) || 0);
    if (Date.now() - last < MIN_GAP_MS) return;
    await AsyncStorage.setItem(LAST_KEY, String(Date.now()));

    const { data: sess } = await supabase.auth.getSession();
    if (!sess.session) return;                                   // logged out: do nothing
    const loc = data.locations[data.locations.length - 1].coords;
    const list: any[] = await api('/reports/alerts', {
      method: 'POST',
      body: JSON.stringify({ lat: Number(loc.latitude.toFixed(5)), lon: Number(loc.longitude.toFixed(5)), radius_m: 250 }),
    });
    const done: string[] = JSON.parse((await AsyncStorage.getItem(NOTIFIED_KEY)) || '[]');
    const next = list.find((r) => !done.includes(r.id));
    if (!next) return;
    await AsyncStorage.setItem(NOTIFIED_KEY, JSON.stringify([next.id, ...done].slice(0, 300)));
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync(CHANNEL, { name: 'Problems near you', importance: Notifications.AndroidImportance.DEFAULT });
    }
    await Notifications.scheduleNotificationAsync({
      content: {
        title: 'A problem was reported near you',
        body: (next.caption || 'Tap to see it and tell us if it is still a problem.').slice(0, 120),
        data: { report_number: next.report_number },
      },
      trigger: Platform.OS === 'android' ? ({ channelId: CHANNEL } as any) : null,
    });
  } catch { /* offline or no session: try again at the next movement */ }
});

export async function isAlertsOn(): Promise<boolean> {
  try {
    if ((await AsyncStorage.getItem(ON_KEY)) !== '1') return false;
    return await Location.hasStartedLocationUpdatesAsync(TASK);
  } catch { return false; }
}

/** Call only after the user has agreed on the disclosure screen. Returns a short reason when it could not be turned on. */
export async function turnAlertsOn(): Promise<string | null> {
  try { return await turnOn(); }
  catch { return 'Background alerts work only in the installed Civic Vigilance app, not in Expo Go. Install the APK to use them.'; }
}

async function turnOn(): Promise<string | null> {
  const fg = await Location.requestForegroundPermissionsAsync();
  if (fg.status !== 'granted') return 'Location permission was not allowed.';
  const bg = await Location.requestBackgroundPermissionsAsync();
  if (bg.status !== 'granted') return 'Choose "Allow all the time" for Location in your phone settings to get alerts while the app is closed.';
  const notif = await Notifications.requestPermissionsAsync();
  if (!notif.granted) return 'Please allow notifications so we can show the alert.';
  await AsyncStorage.setItem(ON_KEY, '1');
  await Location.startLocationUpdatesAsync(TASK, {
    accuracy: Location.Accuracy.Balanced,
    distanceInterval: 300,          // metres moved before the phone wakes us
    timeInterval: 5 * 60_000,
    pausesUpdatesAutomatically: true,
    showsBackgroundLocationIndicator: true,   // iOS shows its own "using location" bar
  });
  return null;
}

export async function turnAlertsOff() {
  try { await AsyncStorage.setItem(ON_KEY, '0'); } catch {}
  try { if (await Location.hasStartedLocationUpdatesAsync(TASK)) await Location.stopLocationUpdatesAsync(TASK); } catch {}
}

// Logging out always stops it, so nothing runs for a signed-out person.
supabase.auth.onAuthStateChange((e) => { if (e === 'SIGNED_OUT') turnAlertsOff(); });
