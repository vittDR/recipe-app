// Run after `expo export --platform web` (npm run export:web), on dist/:
// makes the web build installable and usable offline, like the web app's PWA.
// - manifest.webmanifest (the web app's, from vite.config.ts) and its icons,
//   taken from web/public so there is one copy;
// - sw.js: web/sw.ts bundled with esbuild, with the list of every exported
//   file to precache (the page, every route's chunk, fonts and pictures).
// public/index.html links both; src/lib/serviceWorker.web.ts registers sw.js.

import { createHash } from 'node:crypto';
import { cpSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { APP_NAME } from '../../web/src/brand.ts';

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, '..');
const dist = join(app, process.argv[2] ?? 'dist');
const webPublic = join(app, '../web/public');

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
cpSync(join(webPublic, 'icons'), join(dist, 'icons'), { recursive: true });
cpSync(join(webPublic, 'favicon.svg'), join(dist, 'favicon.svg'));

// Everything exported, except the worker itself and Expo's build metadata.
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
  .sort()
  .map((url) => ({ url, revision: createHash('md5').update(readFileSync(join(dist, url))).digest('hex') }));

// The photo bucket's address (EXPO_PUBLIC_PHOTOS_URL in .env, or the environment, as Expo reads it).
const envFile = readFileSync(join(app, '.env'), 'utf8');
const photosUrl = (process.env.EXPO_PUBLIC_PHOTOS_URL ?? /^EXPO_PUBLIC_PHOTOS_URL=(.*)$/m.exec(envFile)?.[1] ?? '').trim().replace(/\/$/, '');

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
console.log(`sw.js precaches ${precache.length} files (${(kb / 1024).toFixed(1)} MB); manifest.webmanifest and icons written`);
