// The language-independent half of i18n, shared by the web app and the native
// app (mobile/): keys, plurals, interpolation and formatting for a locale.
// Each app's provider (web: ./index.tsx) adds storage and the language switch.

import { en, type Dictionary } from './en.ts';
import { fr } from './fr.ts';
import { APP_NAME } from '../brand.ts';

export type Locale = 'en' | 'fr';
export const LOCALES: Locale[] = ['en', 'fr'];
/** Each language in its own name, for the language pickers. */
export const LOCALE_NAMES: Record<Locale, string> = { en: 'English', fr: 'Français' };
const DICTIONARIES: Record<Locale, Dictionary> = { en, fr };

type Leaves<T, P extends string = ''> = {
  [K in keyof T & string]: T[K] extends string
    ? `${P}${K}`
    : T[K] extends readonly unknown[]
      ? never
      : Leaves<T[K], `${P}${K}.`>;
}[keyof T & string];

export type MessageKey = Leaves<typeof en>;
/** Keys whose value is a list of strings. */
export type ListKey = 'plan.days' | 'plan.daysLong' | 'household.suggestions' | 'rating.labels' | 'deal.who' | 'deal.cardTrick'
  | `notifications.fix.${'ios' | 'android' | 'chrome' | 'safari' | 'firefox'}`;
type PluralBase<K extends string> = K extends `${infer B}_one` ? B : never;
export type PluralKey = PluralBase<MessageKey>;

export type Vars = Record<string, string | number>;

function lookup(dict: Dictionary, key: string): unknown {
  return key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], dict);
}

function interpolate(s: string, vars?: Vars): string {
  const all: Vars = { app: APP_NAME, ...vars };
  return s.replace(/\{(\w+)\}/g, (m, k) => (k in all ? String(all[k]) : m));
}

export interface Translator {
  locale: Locale;
  t: (key: MessageKey, vars?: Vars) => string;
  tn: (key: PluralKey, count: number, vars?: Vars) => string;
  list: (key: ListKey) => readonly string[];
  formatTime: (d: Date | string) => string;
  formatRelative: (d: Date | string) => string;
}

/** The translation functions for one locale. */
export function translator(locale: Locale): Translator {
  const dict = DICTIONARIES[locale];
  const plural = new Intl.PluralRules(locale);
  const t = (key: MessageKey, vars?: Vars) => {
    const s = lookup(dict, key) ?? lookup(en, key);
    return typeof s === 'string' ? interpolate(s, vars) : key;
  };
  // Counts in the language's own digits: "2,5 portions".
  const countFmt = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  const tn = (key: PluralKey, count: number, vars?: Vars) => {
    const form = plural.select(count) === 'one' ? 'one' : 'other';
    return t(`${key}_${form}` as MessageKey, { count: countFmt.format(count), ...vars });
  };
  const list = (key: ListKey) => lookup(dict, key) as readonly string[];
  const timeFmt = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' });
  const rel = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  const formatTime = (d: Date | string) => timeFmt.format(new Date(d));
  const formatRelative = (d: Date | string) => {
    const hours = Math.round((new Date(d).getTime() - Date.now()) / 3_600_000);
    return Math.abs(hours) >= 24 ? rel.format(Math.round(hours / 24), 'day') : rel.format(hours, 'hour');
  };
  return { locale, t, tn, list, formatTime, formatRelative };
}

/** The language of a device's preferred languages we have, else English. */
export function pickLocale(preferred: readonly (string | undefined)[]): Locale {
  for (const tag of preferred) {
    const base = tag?.slice(0, 2).toLowerCase();
    if (base === 'fr' || base === 'en') return base;
  }
  return 'en';
}
