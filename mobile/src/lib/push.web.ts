// Web Push for the web build (push.ts is the phones'), with the same functions
// as push.ts so the screens and onboarding work unchanged. The subscription is
// stored in public.push_subscriptions, which push-dispatch sends to; the
// service worker (web/sw.ts) shows the push and opens its screen when tapped.
// On iOS this works only once the app is added to the Home Screen.

import { supabase } from '@platform/supabase';
import type { MessageKey } from '@platform/i18n';
import type { PushProblem, PushState } from './push.ts';
import { isStandalone } from './install.ts';

export type { PushProblem, PushState } from './push.ts';

const VAPID_PUBLIC_KEY = process.env.EXPO_PUBLIC_VAPID_PUBLIC_KEY;

export function pushSupported(): boolean {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window &&
    'Notification' in window && !!VAPID_PUBLIC_KEY;
}

// getRegistration, not .ready: .ready never resolves without a service worker (`expo start --web`).
async function subscription(): Promise<PushSubscription | null> {
  const reg = await navigator.serviceWorker.getRegistration();
  return (await reg?.pushManager.getSubscription()) ?? null;
}

export async function pushState(): Promise<PushState> {
  if (!pushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  return Notification.permission === 'granted' && (await subscription()) ? 'on' : 'off';
}

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function claim(sub: PushSubscription): Promise<void> {
  const { data } = await supabase.auth.getSession();
  const userId = data.session?.user.id;
  if (!userId) return;
  const json = sub.toJSON();
  const { error } = await supabase.from('push_subscriptions').upsert({
    endpoint: sub.endpoint,
    user_id: userId,
    p256dh: json.keys?.p256dh ?? '',
    auth: json.keys?.auth ?? '',
    user_agent: navigator.userAgent.slice(0, 200),
    updated_at: new Date().toISOString(),
  });
  if (error) throw new Error(error.message);
}

let lastError: string | null = null;

/** Why storing this browser's subscription last failed, cleared once it works (as in push.ts). */
export function pushError(): string | null {
  return lastError;
}

async function remember<T>(work: Promise<T>): Promise<T> {
  try {
    const out = await work;
    lastError = null;
    return out;
  } catch (e) {
    lastError = e instanceof Error ? e.message : String(e);
    console.warn('push registration failed', lastError);
    throw e;
  }
}

/** Asks permission (must be called from a tap) and stores the subscription. Resolves to the new state. */
export async function enablePush(): Promise<PushState> {
  if (!pushSupported()) return 'unsupported';
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission === 'denied' ? 'denied' : 'off';
  return remember((async () => {
    const reg = await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription()) ??
      (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY!) }));
    await claim(sub);
    return 'on' as const;
  })());
}

/**
 * Stops pushes to this browser (sign-out): forgets its subscription on the
 * server, while still signed in (RLS), and unsubscribes it, so the next
 * account here starts from "off". Permission stays with the browser.
 */
export async function disablePush(): Promise<PushState> {
  if (!pushSupported()) return 'unsupported';
  const sub = await subscription();
  if (!sub) return 'off';
  const { error } = await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
  await sub.unsubscribe().catch(() => false);
  if (error) throw new Error(error.message);
  return 'off';
}

/** On each launch, when signed in and already subscribed: stores the subscription again, for this account. Never asks. */
export async function refreshPushToken(): Promise<void> {
  if (!pushSupported() || Notification.permission !== 'granted') return;
  const sub = await subscription();
  if (sub) await remember(claim(sub));
}

/** Browsers don't rotate a subscription while the page is open. */
export function watchPushToken(): () => void {
  return () => undefined;
}

/**
 * What stops notifications here (Us, Notifications): blocked in the browser
 * (the fix sheet says how to allow them again), or a plain tab, where
 * reminders need the app installed first.
 */
export function pushProblem(state: PushState | null): PushProblem {
  if (state === 'denied') return 'blocked';
  if (state !== null && state !== 'on' && !isStandalone()) return 'install';
  return null;
}

/** How a blocked permission is named. */
export const PUSH_BLOCKED: MessageKey = 'us.notificationsBlocked';

/** Whose steps the fix sheet shows. */
export type BrowserKind = 'ios' | 'android' | 'chrome' | 'safari' | 'firefox';

export function browserKind(): BrowserKind {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua)) return 'ios';
  if (/Android/.test(ua)) return 'android';
  if (/Firefox\//.test(ua)) return 'firefox';
  if (/Safari\//.test(ua) && !/Chrome\/|Chromium\/|Edg\//.test(ua)) return 'safari';
  return 'chrome';
}
