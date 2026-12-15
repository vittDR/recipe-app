// Renders the native app icons (assets/) and the web build's icons (public/icons/)
// from public/favicon.svg with the pre-installed Chromium, so all share one artwork.
// Run: NODE_PATH=$(npm root -g) node scripts/gen-icons.mjs
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

// Playwright is not a project dependency; it resolves from NODE_PATH or a global install.
const { chromium } = createRequire(import.meta.url)('playwright');

const svg = readFileSync(fileURLToPath(new URL('../public/favicon.svg', import.meta.url)), 'utf8');
const out = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const bowl = /<path d="([^"]+)"/.exec(svg)[1];
const ACCENT = '#C24E33';
const PAPER = '#F8F5F0';

// The bowl artwork on a 256 grid, centred at `scale` of the canvas.
const art = (fill, scale) => {
  const s = (512 * scale) / 256;
  const off = (512 - 256 * s) / 2;
  return `<g transform="translate(${off} ${off - 6 * s}) scale(${s})"><path d="${bowl}" fill="${fill}"/></g>`;
};
const doc = (body, bg) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${bg ? `<rect width="512" height="512" fill="${bg}"/>` : ''}${body}</svg>`;

// Maskable web icons need the artwork inside the central 80% safe zone and a full bleed.
const maskable = svg.replace('rx="112"', 'rx="0"').replace('<g ', '<g transform="translate(51.2 51.2) scale(0.8)"><g ').replace('</g>', '</g></g>');

const variants = [
  // iOS rounds the corners itself: full bleed, no transparency.
  { file: 'icon.png', size: 1024, svg: doc(art(PAPER, 0.7), ACCENT) },
  // Android adaptive icon: background + foreground inside the 66% safe zone, and a monochrome layer.
  { file: 'android-icon-background.png', size: 1024, svg: doc('', ACCENT) },
  { file: 'android-icon-foreground.png', size: 1024, svg: doc(art(PAPER, 0.5)), transparent: true },
  { file: 'android-icon-monochrome.png', size: 1024, svg: doc(art('#000000', 0.5)), transparent: true },
  // Android status-bar notification icon: white on transparent (Android tints it).
  { file: 'notification-icon.png', size: 96, svg: doc(art('#FFFFFF', 0.8)), transparent: true },
  // Splash: the rounded icon on paper.
  { file: 'splash-icon.png', size: 512, svg, transparent: true },
  { file: 'favicon.png', size: 48, svg, transparent: true },
].map((v) => ({ ...v, file: `assets/${v.file}` })).concat([
  // The web build (manifest.webmanifest, public/index.html).
  { file: 'public/icons/icon-192.png', size: 192, svg, transparent: true },
  { file: 'public/icons/icon-512.png', size: 512, svg, transparent: true },
  { file: 'public/icons/icon-maskable-512.png', size: 512, svg: maskable },
  { file: 'public/icons/apple-touch-icon.png', size: 180, svg: maskable },
]);

const browser = await chromium.launch();
const page = await browser.newPage();
for (const v of variants) {
  await page.setViewportSize({ width: v.size, height: v.size });
  await page.setContent(`<html><body style="margin:0;background:transparent">${v.svg.replace('<svg', `<svg width="${v.size}" height="${v.size}"`)}</body></html>`);
  await page.screenshot({ path: out(v.file), omitBackground: !!v.transparent });
  console.log('wrote', v.file);
}
await browser.close();
