// Tiny typed i18n: t('tonight.deal'), t('tonight.greeting', { name }),
// tn('recipes.count', 3) for plurals (`_one` / `_other` keys).
// Adding a language = one more dictionary typed as Dictionary.

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { pickLocale, translator, type Locale, type Translator } from './core.ts';

export * from './core.ts';

const STORAGE_KEY = 'dineamite.locale';

export function detectLocale(): Locale {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'en' || saved === 'fr') return saved;
  } catch {
    // storage unavailable
  }
  // Otherwise the browser's language: the first of its preferred languages we
  // have, and English when it prefers none of them.
  const preferred = typeof navigator === 'undefined' ? [] : navigator.languages?.length ? navigator.languages : [navigator.language];
  return pickLocale(preferred);
}

interface I18n extends Translator {
  setLocale: (l: Locale) => void;
}

const I18nContext = createContext<I18n | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(() => {
    const l = detectLocale();
    // The page's language from the first render, for screen readers and hyphenation.
    if (typeof document !== 'undefined') document.documentElement.lang = l;
    return l;
  });

  const setLocale = useCallback((l: Locale) => {
    setLocaleState(l);
    document.documentElement.lang = l;
    try {
      localStorage.setItem(STORAGE_KEY, l);
    } catch {
      // storage unavailable
    }
  }, []);

  const value = useMemo<I18n>(() => ({ ...translator(locale), setLocale }), [locale, setLocale]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18n {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n outside I18nProvider');
  return ctx;
}
