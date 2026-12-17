// Run after `expo export --platform web` (npm run export:web), on dist/:
// makes the web build installable and usable offline (a PWA).
// - manifest.webmanifest; its icons and the favicon are in public/, which
//   expo export copies into dist/;
// - sw.js: web/sw.ts bundled with esbuild, with the list of every exported
//   file to precache (the page, every route's chunk, fonts and pictures).
// public/index.html links both; src/lib/serviceWorker.web.ts registers sw.js.

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { APP_NAME } from '../../shared/brand.ts';

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, '..');
const dist = join(app, process.argv[2] ?? 'dist');

const manifest = {
  name: APP_NAME,
  short_name: APP_NAME,
  description: 'Tonight’s dinner, decided together.',
  lang: 'en',
  start_url: '/',
  scope: '/',
  display: 'standalone',
  orientation: 'portrait',
  background_color: '#F8F5F0',
  theme_color: '#F8F5F0',
  // Android can share links straight into the importer (iOS has no web share target).
  share_target: { action: '/recipes/new', method: 'GET', params: { title: 'title', text: 'text', url: 'url' } },
  icons: [
    { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
    { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
};
writeFileSync(join(dist, 'manifest.webmanifest'), JSON.stringify(manifest, null, 2));

// Everything exported, except the worker itself, Expo's build metadata and .well-known/.
const files = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else files.push(path);
  }
};
walk(dist);
const precache = files
  .map((path) => '/' + relative(dist, path).split('\\').join('/'))
  .filter((url) => !['/sw.js', '/metadata.json', '/manifest.webmanifest', '/_headers'].includes(url))
  // The app-link files are for iOS and Android, read from the site, never from the worker.
  .filter((url) => !url.startsWith('/.well-known/'))
  .sort()
  .map((url) => ({ url, revision: createHash('md5').update(readFileSync(join(dist, url))).digest('hex') }));

// Public config from .env, or the environment, as Expo reads it.
const envFile = readFileSync(join(app, '.env'), 'utf8');
const env = (name) => (process.env[name] ?? new RegExp(`^${name}=(.*)$`, 'm').exec(envFile)?.[1] ?? '').trim().replace(/\/$/, '');
const originOf = (url) => {
  try {
    return url ? new URL(url).origin : '';
  } catch {
    return '';
  }
};
// The photo bucket's address (EXPO_PUBLIC_PHOTOS_URL).
const photosUrl = env('EXPO_PUBLIC_PHOTOS_URL');

// The security headers' origins (public/_headers' Content-Security-Policy):
// the Supabase project (https, and wss for realtime), the photo bucket and the
// site's address (old /recipe-photos/ paths the worker keeps).
const supabaseOrigin = originOf(env('EXPO_PUBLIC_SUPABASE_URL'));
if (!supabaseOrigin) throw new Error('web-pwa: EXPO_PUBLIC_SUPABASE_URL is missing; the Content-Security-Policy needs it');
const origins = {
  SUPABASE_ORIGIN: supabaseOrigin,
  SUPABASE_REALTIME: supabaseOrigin.replace(/^http/, 'ws'),
  PHOTOS_ORIGIN: originOf(photosUrl),
  WEB_ORIGIN: originOf(env('EXPO_PUBLIC_WEB_ORIGIN')),
};
const headersPath = join(dist, '_headers');
const headers = readFileSync(headersPath, 'utf8')
  .replace(/%(\w+)%/g, (whole, name) => (name in origins ? origins[name] : whole))
  .replace(/ {2,}(?=\S)/g, (gap, at, all) => (all[at - 1] === '\n' ? gap : ' '));
if (/%\w+%/.test(headers)) throw new Error(`web-pwa: unknown placeholder in _headers: ${/%\w+%/.exec(headers)[0]}`);
writeFileSync(headersPath, headers);

await build({
  entryPoints: [join(app, 'web/sw.ts')],
  outfile: join(dist, 'sw.js'),
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'es2020',
  // Workbox logs only outside production.
  define: {
    'process.env.NODE_ENV': '"production"',
    'self.__WB_MANIFEST': JSON.stringify(precache),
    __PHOTOS_URL__: JSON.stringify(photosUrl),
  },
  nodePaths: [join(app, 'node_modules')],
  logLevel: 'warning',
});

const kb = precache.reduce((sum, { url }) => sum + statSync(join(dist, url)).size, 0) / 1024;
console.log(`sw.js precaches ${precache.length} files (${(kb / 1024).toFixed(1)} MB); manifest.webmanifest and _headers written`);
