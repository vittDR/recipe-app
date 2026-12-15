// Tiny typed i18n: t('tonight.deal'), t('tonight.greeting', { name }),
// tn('recipes.count', 3) for plurals (`_one` / `_other` keys).
// Adding a language = one more dictionary typed as Dictionary.

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { readLocal, writeLocal } from '../lib/storage.ts';
import { parseLanguage, pickLanguage, translator, type Language, type Translator } from './core.ts';

export * from './core.ts';

const STORAGE_KEY = 'dineamite.locale';

export function detectLanguage(): Language {
  const saved = parseLanguage(readLocal(STORAGE_KEY));
  if (saved) return saved;
  // Otherwise the browser's language: the first of its preferred languages we
  // have, and English when it prefers none of them.
  const preferred = typeof navigator === 'undefined' ? [] : navigator.languages?.length ? navigator.languages : [navigator.language];
  return pickLanguage(preferred);
}

interface I18n extends Translator {
  setLanguage: (l: Language) => void;
}

const I18nContext = createContext<I18n | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [language, setLanguageState] = useState<Language>(() => {
    const l = detectLanguage();
    // The page's language from the first render, for screen readers and hyphenation.
    if (typeof document !== 'undefined') document.documentElement.lang = l;
    return l;
  });

  const setLanguage = useCallback((l: Language) => {
    setLanguageState(l);
    document.documentElement.lang = l;
    writeLocal(STORAGE_KEY, l);
  }, []);

  const value = useMemo<I18n>(() => ({ ...translator(language), setLanguage }), [language, setLanguage]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18n {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n outside I18nProvider');
  return ctx;
}
