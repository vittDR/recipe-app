// Native push (push.web.ts, like the web app's lib/push.ts, does Web Push in
// the web build; both have the same functions). The phone's Expo push
// token is stored in public.push_devices; push-dispatch sends every queued
// push there as well as to Web Push, so a household can mix both apps.
// Needs a development or store build (not Expo Go) and an Expo project ID
// (`eas init` writes it to app.json).

import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { Platform } from 'react-native';
import { supabase } from '@platform/supabase';
import type { MessageKey } from '@platform/i18n';
import { APP_NAME } from '@web/brand.ts';

export type PushState = 'unsupported' | 'denied' | 'off' | 'on';
/** What stops notifications here, named with its fix: refused in the system settings, or (web) a tab that needs installing. */
export type PushProblem = 'blocked' | 'install' | null;

// Shown while the app is open too (the server already skips people looking at the list).
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldPlaySound: true, shouldSetBadge: false, shouldShowBanner: true, shouldShowList: true }),
});

function projectId(): string | undefined {
  return Constants.easConfig?.projectId ?? (Constants.expoConfig?.extra?.eas as { projectId?: string } | undefined)?.projectId;
}

export function pushSupported(): boolean {
  return Platform.OS !== 'web' && Device.isDevice && !!projectId();
}

export async function pushState(): Promise<PushState> {
  if (!pushSupported()) return 'unsupported';
  const { status } = await Notifications.getPermissionsAsync();
  if (status === 'denied') return 'denied';
  if (status !== 'granted') return 'off';
  const token = await currentToken().catch(() => null);
  if (!token) return 'off';
  const { data } = await supabase.from('push_devices').select('token').eq('token', token).maybeSingle();
  return data ? 'on' : 'off';
}

async function currentToken(): Promise<string> {
  if (Platform.OS === 'android') {
    // Android 13+ asks for permission only once a channel exists.
    await Notifications.setNotificationChannelAsync('default', {
      name: APP_NAME,
      importance: AndroidImportance.HIGH,
    });
  }
  return (await Notifications.getExpoPushTokenAsync({ projectId: projectId() })).data;
}

/** Asks for permission and registers this phone. Resolves to the new state. */
export async function enablePush(): Promise<PushState> {
  if (!pushSupported()) return 'unsupported';
  const { status } = await Notifications.requestPermissionsAsync();
  if (status !== 'granted') return status === 'denied' ? 'denied' : 'off';
  const token = await currentToken();
  await claim(token);
  return 'on';
}

/** Stops pushes to this phone (permission stays with the system settings). */
export async function disablePush(): Promise<PushState> {
  if (!pushSupported()) return 'unsupported';
  const token = await currentToken().catch(() => null);
  if (token) {
    const { error } = await supabase.from('push_devices').delete().eq('token', token);
    if (error) throw new Error(error.message);
  }
  return 'off';
}

/**
 * On each launch, when signed in and already allowed: re-registers the token
 * (it can change, and the phone may have changed hands). Never asks.
 */
export async function refreshPushToken(): Promise<void> {
  if (!pushSupported()) return;
  const { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted') return;
  const token = await currentToken();
  await claim(token);
}

async function claim(token: string): Promise<void> {
  const { error } = await supabase.rpc('claim_push_device', { p_token: token, p_platform: Platform.OS });
  if (error) throw new Error(error.message);
}

/**
 * Re-claims the token when the system rotates it (while signed in and
 * allowed). Returns a function that stops listening.
 */
export function watchPushToken(): () => void {
  if (!pushSupported()) return () => undefined;
  // The listener gets the device's native token; the Expo token is derived from it.
  const sub = Notifications.addPushTokenListener(() => {
    void Notifications.getPermissionsAsync()
      .then(async ({ status }) => {
        if (status === 'granted') await claim(await currentToken());
      })
      .catch(() => undefined);
  });
  return () => sub.remove();
}

/** Refused in the phone's settings: the Turn on button opens them. */
export function pushProblem(state: PushState | null): PushProblem {
  return state === 'denied' ? 'blocked' : null;
}

/** How a refused permission is named: the place to turn it back on. */
export const PUSH_BLOCKED: MessageKey = Platform.OS === 'ios' ? 'us.notificationsOffIos' : 'us.notificationsOffAndroid';
