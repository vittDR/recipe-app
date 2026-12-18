// Which Web Push subscriptions push-dispatch leaves out: one from the same kind
// of phone as a native device of the same person (the iPhone home-screen app
// next to the iOS app, a browser on Android next to the Android app) would show
// every notification twice there. A computer's browser still gets them.
// Tell-tale is the subscription's user agent, stored when it was saved; a
// subscription without one is kept.

export interface WebSub { endpoint: string; user_id: string; user_agent?: string | null }
export interface NativeDevice { user_id: string; platform: string }

/** The phone platform a browser's user agent belongs to, or null for a computer or anything unknown. */
export function phonePlatform(userAgent: string | null | undefined): 'ios' | 'android' | null {
  if (!userAgent) return null;
  if (/\b(iPhone|iPad|iPod)\b/.test(userAgent)) return 'ios';
  if (/\bAndroid\b/.test(userAgent)) return 'android';
  return null;
}

/** The subscriptions to send to: all but those duplicating a native device of the same person on the same platform. */
export function webSubsToSend<S extends WebSub>(subs: S[], devices: NativeDevice[]): S[] {
  const native = new Set(devices.map((d) => `${d.user_id}:${d.platform}`));
  return subs.filter((s) => {
    const phone = phonePlatform(s.user_agent);
    return !phone || !native.has(`${s.user_id}:${phone}`);
  });
}
