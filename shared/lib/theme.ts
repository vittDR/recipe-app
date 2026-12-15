// Light / dark / follow-the-phone. Stored per device; tokens.css reads
// <html data-theme>, and with no attribute it follows prefers-color-scheme.
import { readLocal, removeLocal, writeLocal } from './storage.ts';

export type Theme = 'system' | 'light' | 'dark';
/** Dark mode is switched off for now: the app is always light and the setting is greyed out. */
export const DARK_MODE_ENABLED = false;
export const THEMES: Theme[] = ['system', 'light', 'dark'];
const STORAGE_KEY = 'dineamite.theme';
// Keep in sync with the paper token in design/tokens.json.
const PAPER = { light: '#F8F5F0', dark: '#181614' } as const;

export function getTheme(): Theme {
  if (!DARK_MODE_ENABLED) return 'light';
  const saved = readLocal(STORAGE_KEY);
  return saved === 'light' || saved === 'dark' ? saved : 'system';
}

export function applyTheme(theme: Theme) {
  const root = document.documentElement;
  if (theme === 'system') delete root.dataset.theme;
  else root.dataset.theme = theme;
  // The status bar colour comes from the media-scoped theme-color metas; pin
  // both to the chosen paper so the bar matches the app, not the phone.
  document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((m) => {
    const scheme = m.media.includes('dark') ? 'dark' : 'light';
    m.content = PAPER[theme === 'system' ? scheme : theme];
  });
}

export function setTheme(theme: Theme) {
  if (!DARK_MODE_ENABLED) return;
  applyTheme(theme);
  if (theme === 'system') removeLocal(STORAGE_KEY);
  else writeLocal(STORAGE_KEY, theme);
}
