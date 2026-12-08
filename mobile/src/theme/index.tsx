// The theme in use: light, dark or following the phone, chosen per device
// (Us > Profile settings), like the web app's lib/theme.ts.

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { Appearance, useColorScheme } from 'react-native';
import { colors, shadows, type Colors, type Scheme } from './tokens.ts';

export * from './tokens.ts';

export type ThemePref = 'system' | 'light' | 'dark';
export const THEMES: ThemePref[] = ['system', 'light', 'dark'];
const STORAGE_KEY = 'dineamite.theme';

function savedPref(): ThemePref {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // storage unavailable
  }
  return 'system';
}

interface Theme {
  scheme: Scheme;
  c: Colors;
  shadow: (typeof shadows)[Scheme];
  pref: ThemePref;
  setPref: (p: ThemePref) => void;
}

const ThemeContext = createContext<Theme | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [pref, setPrefState] = useState<ThemePref>(() => {
    const p = savedPref();
    if (p !== 'system') Appearance.setColorScheme(p);
    return p;
  });
  const system = useColorScheme();
  const scheme: Scheme = pref === 'system' ? (system === 'dark' ? 'dark' : 'light') : pref;
  const setPref = useCallback((p: ThemePref) => {
    setPrefState(p);
    // Native pickers, alerts and the keyboard follow it too.
    Appearance.setColorScheme(p === 'system' ? 'unspecified' : p);
    try {
      if (p === 'system') localStorage.removeItem(STORAGE_KEY);
      else localStorage.setItem(STORAGE_KEY, p);
    } catch {
      // storage unavailable
    }
  }, []);
  const value = useMemo(() => ({ scheme, c: colors[scheme], shadow: shadows[scheme], pref, setPref }), [scheme, pref, setPref]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): Theme {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme outside ThemeProvider');
  return ctx;
}
