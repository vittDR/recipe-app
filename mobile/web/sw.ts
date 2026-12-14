/// <reference lib="webworker" />
// Service worker of the web build (npm run export:web): offline app shell,
// recipe photos kept once seen, Web Push display and notification taps.
// The web app's web/src/sw.ts, except that the seed photos come from the web
// app's address (EXPO_PUBLIC_WEB_ORIGIN), not this one. Bundled and given its
// precache list by scripts/web-pwa.mjs.
import { clientsClaim } from 'workbox-core';
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { ExpirationPlugin } from 'workbox-expiration';
import { StaleWhileRevalidate } from 'workbox-strategies';
import { APP_NAME } from '../../web/src/brand.ts';

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: { url: string; revision: string | null }[] };

self.skipWaiting();
clientsClaim();
cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);
// Single-page app: every navigation serves index.html from the cache.
registerRoute(new NavigationRoute(createHandlerBoundToURL('/index.html')));
// Recipe photos, the seed ones (/recipe-photos/ on the web app's address) and
// people's own (the project's public bucket). They load as <img> from another
// origin without CORS, so the responses are opaque (status 0): a failure can't
// be told from a photo. Shown from the cache at once but fetched again behind
// it, so a cached failure lasts one view; a capped number, as browsers count
// each opaque entry as several MB of quota.
registerRoute(
  ({ url, request }) =>
    request.destination === 'image' &&
    (url.pathname.startsWith('/recipe-photos/') || url.pathname.startsWith('/storage/v1/object/public/recipe-photos/')),
  new StaleWhileRevalidate({
    cacheName: 'recipe-photos',
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 150, maxAgeSeconds: 60 * 86_400, purgeOnQuotaError: true }),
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
