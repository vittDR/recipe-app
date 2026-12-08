// The few things shared code asks of the device it runs on: whether it is
// online, and a call when it comes back online or to the foreground. The
// native app has its own (mobile/src/platform/env.ts) behind `@platform/env`.

export function isOnline(): boolean {
  return navigator.onLine;
}

/** Calls `fn` when the device is back online. */
export function onOnline(fn: () => void): void {
  window.addEventListener('online', fn);
}

/** Calls `fn` when the app comes back to the foreground. */
export function onForeground(fn: () => void): void {
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && fn());
}
