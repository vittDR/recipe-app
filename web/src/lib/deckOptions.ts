// Tonight's deck settings as data: who eats, time, mood and filters, the
// choices offered, and their labels. Platform-free (no DOM, no components), so
// the web sheet (components/DeckSettings.tsx), lib/deckSettings.ts and the
// native app share it.
import { type DeckFilters, FILTER_EFFORTS } from '@logic/deckFilters.ts';
import { useI18n } from '@platform/i18n';
import type { Mood } from './types.ts';

export interface DeckSettings {
  /** Members eating, who swipe; always includes the person dealing. */
  members: string[];
  /** Extra eaters at the table (household_eaters ids): they change portions, never swipe. */
  eaters: string[];
  maxMinutes: number | null;
  mood: Mood;
  filters: DeckFilters;
}

/** Time choices (DeckFields): three levels and Any (null = no limit). */
export const TIMES = [20, 30, 40, null] as const;
/** Every mood a deck can still carry (older decks used light and quick); the ones offered are MOOD_CHOICES. */
export const MOODS: Mood[] = ['any', 'comfort', 'light', 'healthy', 'quick', 'fancy'];
/** Mood choices (DeckFields): three moods and Any, last. */
export const MOOD_CHOICES: Mood[] = ['healthy', 'comfort', 'fancy', 'any'];
/** How much work: the minimum (easy only), some (nothing hard), all out, anything. Kept in the filters. */
export const EFFORTS = [...FILTER_EFFORTS, 'any'] as const;
export type EffortChoice = (typeof EFFORTS)[number];

/** A weeknight dinner, the deck's defaults (handoff redesign §1.4): 30 min, a little effort, any mood. */
export const DEFAULT_MINUTES = 30;
export const DEFAULT_EFFORT = 'some' as const;

/** A time or effort level, 1 to 3 (the level icons: green, amber, terracotta); null = Any. */
export type Level = 1 | 2 | 3;
export const timeLevel = (m: number | null | undefined): Level | null =>
  m === null || m === undefined ? null : m <= 20 ? 1 : m <= 30 ? 2 : 3;
export const effortLevel = (e: string | null | undefined): Level | null =>
  e === 'minimum' || e === 'easy' ? 1 : e === 'some' || e === 'medium' ? 2 : e === 'involved' || e === 'hard' ? 3 : null;

/** Each mood's icon (DeckFields, the hero). Any is the shared dashed circle, drawn by AnyIcon. */
export const MOOD_ICON = { healthy: 'leaf', comfort: 'bowlSteam', fancy: 'wine', light: 'leaf', quick: 'clock' } as const;

/** A stored time that is no longer offered (60 min) reads as the nearest choice. */
export function normaliseMinutes(m: unknown, fallback: number | null = DEFAULT_MINUTES): number | null {
  if (m === null) return null;
  if (typeof m !== 'number' || !Number.isFinite(m)) return fallback;
  if ((TIMES as readonly (number | null)[]).includes(m)) return m;
  return m > 40 ? null : m <= 20 ? 20 : m <= 30 ? 30 : 40;
}

/** Days of the week as three letters (Mon, Tue / lun., mar.) rather than one: an experiment, kept behind this constant. */
export const WEEKDAY_FORMAT: 'short' | 'narrow' = 'short';

/** Everyone who could eat tonight: the members (you first), then the household's extra eaters. */
export interface Table {
  me: string;
  members: { id: string; name: string; color: string }[];
  eaters: { id: string; name: string; portion: number }[];
}

/** Someone besides you could eat, so "who eats" is a question. */
export const hasOthers = (table: Table) => table.members.length > 1 || table.eaters.length > 0;

/** Everyone in the household: the first deck's selection. */
export const everyone = (table: Table) => ({ members: table.members.map((m) => m.id), eaters: table.eaters.map((e) => e.id) });

/** Portions at the table: 1 per member, each extra eater their portion. */
export const tablePortions = (s: Pick<DeckSettings, 'members' | 'eaters'>, table: Table) =>
  s.members.length + table.eaters.filter((e) => s.eaters.includes(e.id)).reduce((sum, e) => sum + e.portion, 0);

/**
 * "Others eating with you" set to `n` (the deck sheet's stepper): the first
 * `n` of the household's extra eaters, in their order, are at the table. The
 * eaters already on stay on as long as the count allows, so a choice made
 * before (Léa but not Tom) survives a step up or down where it can.
 */
export function withOthers<S extends Pick<DeckSettings, 'eaters'>>(s: S, table: Table, n: number): S {
  const count = Math.max(0, Math.min(n, table.eaters.length));
  const on = table.eaters.filter((e) => s.eaters.includes(e.id)).map((e) => e.id);
  const off = table.eaters.filter((e) => !s.eaters.includes(e.id)).map((e) => e.id);
  return { ...s, eaters: [...on, ...off].slice(0, count) };
}

/** Adds or removes `v` from a row of choices; an emptied row is no filter. */
export function toggle<T extends string>(list: T[] | undefined, v: T): T[] | undefined {
  const next = list?.includes(v) ? list.filter((x) => x !== v) : [...(list ?? []), v];
  return next.length ? next : undefined;
}

/** Up to this many choices are named in the summary; more read as "3 filters". */
const NAMED_FILTERS = 2;

export function useDeckLabels() {
  const { t, tn } = useI18n();
  const time = (m: number | null) => (m === null ? t('tonight.anyTime') : t('tonight.minutes', { n: m }));
  /**
   * Who eats, in a word (handoff v2 §4): exactly two members and no one else
   * "Nous deux", everyone with extra eaters "Tout le monde", only you "Juste
   * moi", anything else "N personnes" (heads, not portions).
   */
  const who = (s: Pick<DeckSettings, 'members' | 'eaters'>, table: Table) => {
    const heads = s.members.length + s.eaters.length;
    if (heads === 1 && s.members.includes(table.me)) return t('tonight.justMe');
    if (s.eaters.length === 0 && s.members.length === 2) return t('tonight.both');
    const all = table.members.every((m) => s.members.includes(m.id)) && table.eaters.every((e) => s.eaters.includes(e.id));
    if (all) return t('tonight.everyone');
    return tn('tonight.people', heads);
  };
  const mood = (m: Mood) => t(`tonight.moods.${m}`);
  const effort = (e: EffortChoice | undefined) => t(`tonight.efforts.${e ?? 'any'}`);
  /** Every choice made, by name, in the sheet's order. */
  const filterNames = (f: DeckFilters | null | undefined) => [
    ...(f?.proteins ?? []).map((p) => t(`tonight.filters.proteins.${p}`)),
    ...(f?.cuisines ?? []).map((c) => t(`tonight.filters.cuisines.${c}`)),
    ...(f?.bases ?? []).map((b) => t(`tonight.filters.bases.${b}`)),
    ...(f?.spice && f.spice !== 'any' ? [t(`tonight.filters.spices.${f.spice}`)] : []),
    ...(f?.maxKcal ? [t('tonight.filters.kcalShort', { n: f.maxKcal })] : []),
    ...(f?.minProteinG ? [t('tonight.filters.proteinShort', { n: f.minProteinG })] : []),
  ];
  const filters = (f: DeckFilters | null | undefined) => {
    const names = filterNames(f);
    if (names.length === 0) return null;
    return names.length <= NAMED_FILTERS ? names.join(', ') : t('tonight.filters.count', { n: names.length });
  };
  return {
    time,
    who,
    mood,
    effort,
    filters,
    /** "Nous deux · Moins d'1 h · Réconfort · Poulet"; who only when there is someone to eat with. Effort is left out. */
    summary: (s: DeckSettings, table: Table) =>
      [hasOthers(table) && who(s, table), time(s.maxMinutes), mood(s.mood), filters(s.filters)].filter(Boolean).join(' · '),
  };
}
