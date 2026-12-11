import react from '@vitejs/plugin-react';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { APP_NAME } from './src/brand.ts';

// The build, shown at the bottom of Us › App settings: the commit (Cloudflare
// Pages gives it; locally, git) and when it was built, in UTC.
function commit(): string {
  const sha = process.env.CF_PAGES_COMMIT_SHA;
  if (sha) return sha.slice(0, 7);
  try {
    return execSync('git rev-parse --short=7 HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return 'dev';
  }
}
const BUILD = `${commit()} · ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`;

const logic = fileURLToPath(new URL('../supabase/functions/_shared/logic', import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@logic': logic,
      // Modules the shared libs (src/lib) take from the platform; the native
      // app (mobile/) points these at its own.
      '@platform/supabase': fileURLToPath(new URL('src/lib/supabase.ts', import.meta.url)),
      '@platform/hooks': fileURLToPath(new URL('src/lib/hooks.ts', import.meta.url)),
      '@platform/session': fileURLToPath(new URL('src/lib/session.tsx', import.meta.url)),
      '@platform/i18n': fileURLToPath(new URL('src/i18n/index.tsx', import.meta.url)),
      '@platform/env': fileURLToPath(new URL('src/lib/env.ts', import.meta.url)),
    },
  },
  define: { __BUILD__: JSON.stringify(BUILD) },
  server: { fs: { allow: ['..'] } },
  plugins: [
    react(),
    // %APP_NAME% in index.html.
    { name: 'app-name', transformIndexHtml: (html: string) => html.replaceAll('%APP_NAME%', APP_NAME) },
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      registerType: 'autoUpdate',
      injectRegister: false,
      manifest: {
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
      },
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,svg,png,webp,woff2}'],
        // Recipe photos load on demand; precaching them would download ~20 MB on install.
        globIgnores: ['recipe-photos/**'],
      },
      devOptions: { enabled: false },
    }),
  ],
});
