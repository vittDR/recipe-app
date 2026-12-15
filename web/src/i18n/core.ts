// The language-independent half of i18n, shared by the web app and the native
// app (mobile/): keys, plurals, interpolation and formatting for a locale.
// Each app's provider (web: ./index.tsx) adds storage and the language switch.

import { en, type Dictionary } from './en.ts';
import { enGBOverrides } from './en-gb.ts';
import { fr } from './fr.ts';
import { APP_NAME } from '../brand.ts';

/** The content language: which recipe, product and tag names to show. */
export type Locale = 'en' | 'fr';
/** The app's language setting: a content language, and for English its spelling. */
export type Language = 'en-US' | 'en-GB' | 'fr';
export const LANGUAGES: Language[] = ['en-US', 'en-GB', 'fr'];
/** Each language in its own name, for the language pickers. */
export const LANGUAGE_NAMES: Record<Language, string> = { 'en-US': 'English (US)', 'en-GB': 'English (UK)', fr: 'Français' };
/** The content language of a language setting. */
export const localeOf = (l: Language): Locale => (l === 'fr' ? 'fr' : 'en');

function overlay<T>(base: T, over: unknown): T {
  if (over === undefined) return base;
  if (typeof base !== 'object' || base === null || Array.isArray(base)) return over as T;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(over as Record<string, unknown>)) out[k] = overlay(out[k], v);
  return out as T;
}

const DICTIONARIES: Record<Language, Dictionary> = { 'en-US': en, 'en-GB': overlay<Dictionary>(en, enGBOverrides), fr };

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
  /** The setting, also the tag dates and numbers are formatted in. */
  language: Language;
  /** The content language. */
  locale: Locale;
  t: (key: MessageKey, vars?: Vars) => string;
  tn: (key: PluralKey, count: number, vars?: Vars) => string;
  list: (key: ListKey) => readonly string[];
  formatTime: (d: Date | string) => string;
  formatRelative: (d: Date | string) => string;
}

/** The translation functions for one locale. */
export function translator(language: Language): Translator {
  const dict = DICTIONARIES[language];
  const locale = localeOf(language);
  const plural = new Intl.PluralRules(language);
  const t = (key: MessageKey, vars?: Vars) => {
    const s = lookup(dict, key) ?? lookup(en, key);
    return typeof s === 'string' ? interpolate(s, vars) : key;
  };
  // Counts in the language's own digits: "2,5 portions".
  const countFmt = new Intl.NumberFormat(language, { maximumFractionDigits: 2 });
  const tn = (key: PluralKey, count: number, vars?: Vars) => {
    const form = plural.select(count) === 'one' ? 'one' : 'other';
    return t(`${key}_${form}` as MessageKey, { count: countFmt.format(count), ...vars });
  };
  const list = (key: ListKey) => lookup(dict, key) as readonly string[];
  const timeFmt = new Intl.DateTimeFormat(language, { hour: '2-digit', minute: '2-digit' });
  const rel = new Intl.RelativeTimeFormat(language, { numeric: 'auto' });
  const formatTime = (d: Date | string) => timeFmt.format(new Date(d));
  const formatRelative = (d: Date | string) => {
    const hours = Math.round((new Date(d).getTime() - Date.now()) / 3_600_000);
    return Math.abs(hours) >= 24 ? rel.format(Math.round(hours / 24), 'day') : rel.format(hours, 'hour');
  };
  return { language, locale, t, tn, list, formatTime, formatRelative };
}

// English outside North America is spelled the British way.
const US_SPELLING = new Set(['US', 'CA', 'PH', 'PR', 'UM', 'VI', 'AS', 'GU', 'MP']);

/** The first of a device's preferred languages we have, else US English. */
export function pickLanguage(preferred: readonly (string | undefined)[]): Language {
  for (const tag of preferred) {
    const [base, ...rest] = (tag ?? '').split(/[-_]/);
    if (base?.toLowerCase() === 'fr') return 'fr';
    if (base?.toLowerCase() === 'en') {
      const region = rest.find((p) => /^[A-Za-z]{2}$/.test(p))?.toUpperCase();
      return !region || US_SPELLING.has(region) ? 'en-US' : 'en-GB';
    }
  }
  return 'en-US';
}

/** A saved setting, read back: 'en' was US English before UK English came. */
export function parseLanguage(saved: string | null | undefined): Language | null {
  if (saved === 'en') return 'en-US';
  return saved === 'en-US' || saved === 'en-GB' || saved === 'fr' ? saved : null;
}
