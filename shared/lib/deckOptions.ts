// Tonight's deck settings as data: who eats, time, mood and filters, the
// choices offered, and their labels. Platform-free (no DOM, no components), so
// lib/deckSettings.ts and the app's deck sheet share it.
import { type DeckFilters, FILTER_EFFORTS } from '@logic/deckFilters.ts';
import { useI18n } from '@platform/i18n';
import { callFunction } from '@platform/supabase';
import type { Deck, Mood } from './types.ts';
import { toggledIn } from './sets.ts';

export interface DeckSettings {
  /** Members eating, who swipe; always includes the person dealing. */
  members: string[];
  /** Extra eaters at the table (household_eaters ids): they change portions, never swipe. */
  eaters: string[];
  /** Guests eating here exceptionally ("Others eating with you"): one portion each, never remembered. */
  guests: number;
  maxMinutes: number | null;
  mood: Mood;
  filters: DeckFilters;
}

/** A dealt deck's settings: to deal it again, or to say what it was. */
export function settingsOfDeck(deck: Pick<Deck, 'who_eating' | 'extra_eaters' | 'guests' | 'max_minutes' | 'mood' | 'filters'>): DeckSettings {
  return {
    members: deck.who_eating, eaters: deck.extra_eaters ?? [], guests: deck.guests ?? 0,
    maxMinutes: deck.max_minutes, mood: deck.mood, filters: deck.filters ?? {},
  };
}

/** Deals a deck for an evening (the deal-deck function, given 30 s): the new deck's id. */
export async function dealDeck(s: DeckSettings, forDate: string): Promise<string> {
  const res = await callFunction<{ deck_id: string }>('deal-deck', {
    who_eating: s.members, extra_eaters: s.eaters, guests: s.guests, max_minutes: s.maxMinutes, mood: s.mood, filters: s.filters, for_date: forDate,
  }, 30_000);
  return res.deck_id;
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
const DEFAULT_MINUTES = 30;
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

/** Most guests the deck sheet's stepper offers (the database takes up to 20). */
export const MAX_GUESTS = 10;

/** Portions at the table: 1 per member, each extra eater their portion, 1 per guest. */
export const tablePortions = (s: Pick<DeckSettings, 'members' | 'eaters' | 'guests'>, table: Table) =>
  s.members.length + table.eaters.filter((e) => s.eaters.includes(e.id)).reduce((sum, e) => sum + e.portion, 0) + s.guests;

/** Who eats besides the members, as the hero's "+N": the extra eaters on and the guests. */
export const othersCount = (s: Pick<DeckSettings, 'eaters' | 'guests'>) => s.eaters.length + s.guests;

/** Adds or removes `v` from a row of choices; an emptied row is no filter. */
export function toggle<T extends string>(list: T[] | undefined, v: T): T[] | undefined {
  const next = toggledIn(list, v);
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
   * moi", anything else "N personnes" (heads, not portions; guests count).
   */
  const who = (s: Pick<DeckSettings, 'members' | 'eaters' | 'guests'>, table: Table) => {
    const heads = s.members.length + othersCount(s);
    if (heads === 1 && s.members.includes(table.me)) return t('tonight.justMe');
    if (othersCount(s) === 0 && s.members.length === 2) return t('tonight.both');
    const all = s.guests === 0 && table.members.every((m) => s.members.includes(m.id)) && table.eaters.every((e) => s.eaters.includes(e.id));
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
      [(hasOthers(table) || s.guests > 0) && who(s, table), time(s.maxMinutes), mood(s.mood), filters(s.filters)].filter(Boolean).join(' · '),
  };
}
