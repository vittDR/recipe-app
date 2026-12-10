/// <reference lib="webworker" />
// Service worker: offline app shell, Web Push display and notification taps.
import { clientsClaim } from 'workbox-core';
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { ExpirationPlugin } from 'workbox-expiration';
import { CacheFirst, StaleWhileRevalidate } from 'workbox-strategies';
import { APP_NAME } from './brand';

declare const self: ServiceWorkerGlobalScope;

self.skipWaiting();
clientsClaim();
cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);
// Single-page app: every navigation serves index.html from the cache.
registerRoute(new NavigationRoute(createHandlerBoundToURL('index.html')));
// Recipe photos: kept on the phone once seen, so each downloads once (the
// browser's HTTP cache can be evicted at any time, especially on iOS).
// The seed photos are same-origin: real statuses, so only a 200 is kept.
registerRoute(
  ({ url, request }) => request.destination === 'image' && url.origin === self.location.origin && url.pathname.startsWith('/recipe-photos/'),
  new CacheFirst({
    cacheName: 'recipe-photos',
    plugins: [
      new CacheableResponsePlugin({ statuses: [200] }),
      new ExpirationPlugin({ maxEntries: 300, maxAgeSeconds: 60 * 86_400, purgeOnQuotaError: true }),
    ],
  }),
);
// Photos people added, from the project's public bucket. They load as <img>
// and CSS backgrounds without CORS, so the responses are opaque (status 0):
// a failure can't be told from a photo. Shown from the cache at once but
// fetched again behind it, so a cached failure lasts one view, not 60 days;
// fewer entries, as browsers count each opaque one as several MB of quota.
registerRoute(
  ({ url, request }) => request.destination === 'image' && url.pathname.startsWith('/storage/v1/object/public/recipe-photos/'),
  new StaleWhileRevalidate({
    cacheName: 'recipe-photos-uploaded',
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 80, maxAgeSeconds: 30 * 86_400, purgeOnQuotaError: true }),
    ],
  }),
);

interface PushPayload {
  title: string;
  body: string;
  url?: string;
  tag?: string;
}

self.addEventListener('push', (event) => {
  let data: PushPayload = { title: APP_NAME, body: '' };
  try {
    data = { ...data, ...(event.data?.json() as PushPayload) };
  } catch {
    data.body = event.data?.text() ?? '';
  }
  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      tag: data.tag,
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      data: { url: data.url ?? '/' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL((event.notification.data?.url as string) ?? '/', self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const w of windows) {
        if ('focus' in w) {
          try {
            // Focus first, while the tap still allows it; navigate() throws
            // on a window this worker doesn't control (yet).
            await w.focus();
            await (w as WindowClient).navigate(url);
            return;
          } catch {
            break;
          }
        }
      }
      const opened = await self.clients.openWindow(url);
      await opened?.focus().catch(() => undefined);
    })(),
  );
});
