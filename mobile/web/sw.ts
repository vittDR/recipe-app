/// <reference lib="webworker" />
// Service worker of the web build (npm run export:web): offline app shell,
// recipe photos kept once seen, Web Push display and notification taps.
// The old seed photos come from the site's address (EXPO_PUBLIC_WEB_ORIGIN),
// where the old web app served them, not this one. Bundled and given its
// precache list by scripts/web-pwa.mjs.
import { clientsClaim } from 'workbox-core';
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { ExpirationPlugin } from 'workbox-expiration';
import { CacheFirst, StaleWhileRevalidate } from 'workbox-strategies';
import { APP_NAME } from '../../shared/brand.ts';

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: { url: string; revision: string | null }[] };
/** The photo bucket's address (EXPO_PUBLIC_PHOTOS_URL), set by scripts/web-pwa.mjs. */
declare const __PHOTOS_URL__: string;

self.skipWaiting();
clientsClaim();
cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);
// Single-page app: every navigation serves index.html from the cache.
registerRoute(new NavigationRoute(createHandlerBoundToURL('/index.html')));
// Photos in the photo bucket (seed library and people's own, shared/lib/photoUrl.ts):
// a key's content never changes, so each is downloaded once and kept. The bucket
// allows CORS, so the worker asks for a CORS response, which has a real status:
// only a photo is kept, never a failure, and it counts for its real size.
const photosOrigin = __PHOTOS_URL__ ? new URL(__PHOTOS_URL__).origin : null;
registerRoute(
  ({ url, request }) => request.destination === 'image' && url.origin === photosOrigin,
  new CacheFirst({
    cacheName: 'photos',
    plugins: [
      { requestWillFetch: async ({ request }) => new Request(request.url, { mode: 'cors', credentials: 'omit' }) },
      new CacheableResponsePlugin({ statuses: [200] }),
      new ExpirationPlugin({ maxEntries: 600, maxAgeSeconds: 180 * 86_400, purgeOnQuotaError: true }),
    ],
  }),
);
// Until every recipe uses a key: the old seed photos (/recipe-photos/ on the site's address) and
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
  // Only a page of this site: a push can't send the tap to another one.
  let url = `${self.location.origin}/`;
  try {
    const target = new URL((event.notification.data?.url as string) ?? '/', self.location.origin);
    if (target.origin === self.location.origin) url = target.href;
  } catch {
    // not a URL: the app's home
  }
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
