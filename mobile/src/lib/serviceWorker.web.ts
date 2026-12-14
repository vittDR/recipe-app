// Registers the web build's service worker (web/sw.ts, written into dist/ by
// scripts/web-pwa.mjs), as the web app's main.tsx does. Not in development:
// `expo start --web` serves no sw.js.
//
// A new version takes over by itself (skipWaiting), and its chunks replace the
// old ones, so the page reloads into it. Reloading mid-use would throw away
// where the person is: wait until the app is in the background.
export function registerServiceWorker(): void {
  if (__DEV__ || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // The first install takes control of a page that is already up to date.
    if (!hadController) return;
    if (document.visibilityState === 'hidden') return window.location.reload();
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') window.location.reload();
    });
  });
  void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
}
