// The native app's i18n provider. Strings, plurals and formatting come from
// the web app's shared core (web/src/i18n/core.ts, en.ts, fr.ts): one set of
// translations for both apps.

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { getLocales } from 'expo-localization';
import { parseLanguage, pickLanguage, translator, type Language, type Translator } from '@web/i18n/core.ts';
import { readLocal, writeLocal } from '@web/lib/storage.ts';

export * from '@web/i18n/core.ts';

const STORAGE_KEY = 'dineamite.locale';

export function detectLanguage(): Language {
  const saved = parseLanguage(readLocal(STORAGE_KEY));
  if (saved) return saved;
  return pickLanguage(getLocales().map((l) => l.languageTag));
}

interface I18n extends Translator {
  setLanguage: (l: Language) => void;
}

const I18nContext = createContext<I18n | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [language, setLanguageState] = useState<Language>(detectLanguage);
  const setLanguage = useCallback((l: Language) => {
    setLanguageState(l);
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
