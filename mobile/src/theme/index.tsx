// The theme in use: light, dark or following the phone, chosen per device
// (Us > Profile settings).

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Appearance, Platform, useColorScheme } from 'react-native';
import { readLocal, removeLocal, writeLocal } from '@shared/lib/storage.ts';
import { DARK_MODE_ENABLED } from '@shared/lib/theme.ts';
import { colors, shadows, type Colors, type Scheme } from './tokens.ts';

export * from './tokens.ts';

export type ThemePref = 'system' | 'light' | 'dark';
export const THEMES: ThemePref[] = ['system', 'light', 'dark'];
const STORAGE_KEY = 'dineamite.theme';
/** On (shared/lib/theme.ts). app.json's userInterfaceStyle is "automatic", so
 *  native pickers, alerts and the keyboard follow the theme too. */
export { DARK_MODE_ENABLED };

function savedPref(): ThemePref {
  if (!DARK_MODE_ENABLED) return 'light';
  const saved = readLocal(STORAGE_KEY);
  return saved === 'light' || saved === 'dark' ? saved : 'system';
}

/**
 * The scheme's shadows, plus two drawn in its colours: `chosen`, the accent
 * ring of a picked chip or card, and `must`, the star glow of a "must" card.
 */
type Shadows = (typeof shadows)[Scheme] & { chosen: string; must: string };

export interface Theme {
  scheme: Scheme;
  c: Colors;
  shadow: Shadows;
  pref: ThemePref;
  setPref: (p: ThemePref) => void;
}

const ThemeContext = createContext<Theme | null>(null);

/** Native pickers, alerts and the keyboard follow the theme. Not on the web: react-native-web has no setColorScheme. */
function setNativeScheme(p: ThemePref): void {
  if (Platform.OS !== 'web') Appearance.setColorScheme(p === 'system' ? 'unspecified' : p);
}

/**
 * The web build: the page behind the app (what an installed app shows under
 * the iPhone status bar) and the browser bars, paper in the theme in use.
 * public/index.html sets both by prefers-color-scheme; a chosen theme pins them.
 */
function paintPage(pref: ThemePref, scheme: Scheme): void {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return;
  document.body.style.backgroundColor = colors[scheme].paper;
  document.documentElement.style.colorScheme = scheme;
  document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((m) => {
    const own: Scheme = m.media.includes('dark') ? 'dark' : 'light';
    m.content = colors[pref === 'system' ? own : scheme].paper;
  });
}

const themeShadows: Record<Scheme, Shadows> = {
  light: withDrawn('light'),
  dark: withDrawn('dark'),
};

function withDrawn(scheme: Scheme): Shadows {
  const c = colors[scheme];
  const s = shadows[scheme];
  return { ...s, chosen: `inset 0 0 0 1.5px ${c['accent-border']}`, must: `0 0 0 2px ${c.star}, 0 0 28px ${c.star}, ${s.raised}` };
}

/**
 * The picked / not picked look of a chip, tile or card: the accent tint and
 * ring when on; off, the surface on its card shadow. `wash` replaces the tint,
 * `rest` the shadow when off (`null`: none), `off` the background when off.
 */
export function selectable({ c, shadow }: { c: Colors; shadow: Shadows }, on: boolean, o: { wash?: string; rest?: string | null; off?: string } = {}) {
  return {
    backgroundColor: on ? (o.wash ?? c['accent-soft']) : (o.off ?? c.surface),
    boxShadow: on ? shadow.chosen : o.rest === null ? undefined : (o.rest ?? shadow.card),
  };
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [pref, setPrefState] = useState<ThemePref>(() => {
    const p = savedPref();
    if (p !== 'system') setNativeScheme(p);
    return p;
  });
  const system = useColorScheme();
  const scheme: Scheme = pref === 'system' ? (system === 'dark' ? 'dark' : 'light') : pref;
  const setPref = useCallback((p: ThemePref) => {
    if (!DARK_MODE_ENABLED) return;
    setPrefState(p);
    setNativeScheme(p);
    if (p === 'system') removeLocal(STORAGE_KEY);
    else writeLocal(STORAGE_KEY, p);
  }, []);
  useEffect(() => paintPage(pref, scheme), [pref, scheme]);
  const value = useMemo(() => ({ scheme, c: colors[scheme], shadow: themeShadows[scheme], pref, setPref }), [scheme, pref, setPref]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): Theme {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme outside ThemeProvider');
  return ctx;
}
