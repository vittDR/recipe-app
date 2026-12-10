// The deck settings this person last picked, so the next deck starts from
// them (Tonight.tsx). Kept on this device; the last deck they dealt covers
// the others.
import { type DeckFilters, FILTER_EFFORTS, type FilterEffort, normaliseFilters } from '@logic/deckFilters.ts';
import { DEFAULT_EFFORT, MOODS, normaliseMinutes, type DeckSettings } from './deckOptions.ts';
import type { Mood } from './types.ts';

/** What a deck starts from: the time, mood and filters this person last picked. Who eats is not remembered. */
export type LastSettings = Pick<DeckSettings, 'maxMinutes' | 'mood' | 'filters'> & { at: string };

const lastKey = (userId: string) => `dineamite.deckSettings.${userId}`;

/** The last choice made on this device; null when none or unreadable. */
export function loadLastSettings(userId: string): LastSettings | null {
  try {
    const raw = JSON.parse(localStorage.getItem(lastKey(userId)) ?? 'null') as Partial<LastSettings> | null;
    if (!raw || typeof raw.at !== 'string') return null;
    return {
      at: raw.at,
      maxMinutes: normaliseMinutes(raw.maxMinutes),
      mood: MOODS.includes(raw.mood as Mood) ? raw.mood as Mood : 'any',
      filters: normaliseFilters(raw.filters),
    };
  } catch {
    return null;
  }
}

/** Remembers a choice on this device and returns it, stamped. */
export function saveLastSettings(userId: string, s: DeckSettings): LastSettings {
  const last: LastSettings = { maxMinutes: s.maxMinutes, mood: s.mood, filters: s.filters, at: new Date().toISOString() };
  try {
    localStorage.setItem(lastKey(userId), JSON.stringify(last));
  } catch {
    // Private mode or storage full: remembered for this visit only.
  }
  return last;
}

/** The household's weeknight defaults (onboarding step 07, households.deck_defaults). */
export type HouseholdDefaults = Pick<DeckSettings, 'maxMinutes' | 'mood' | 'filters'>;

/**
 * Read from the household row: exactly what the deck sheet holds (time, effort, mood, filters; "Any" = the key absent).
 * 30 min, a little effort, any mood when not set. Older rows kept effort in `filters`; both are read.
 */
export function householdDefaults(household: { deck_defaults?: unknown } | null | undefined): HouseholdDefaults {
  const raw = (household?.deck_defaults ?? {}) as Partial<Record<keyof HouseholdDefaults, unknown>>;
  const set = Object.keys(raw).length > 0;
  return {
    maxMinutes: !set ? normaliseMinutes(undefined) : 'maxMinutes' in raw ? normaliseMinutes(raw.maxMinutes, null) : null,
    mood: MOODS.includes(raw.mood as Mood) ? raw.mood as Mood : 'any',
    filters: !set ? { effort: DEFAULT_EFFORT } : withEffort(normaliseFilters(raw.filters), (raw as { effort?: unknown }).effort),
  };
}

/** Effort is a top-level key of deck_defaults (like the sheet); older rows had it in the filters. */
function withEffort(filters: DeckFilters, effort: unknown): DeckFilters {
  const { effort: inFilters, ...rest } = filters;
  const e = (FILTER_EFFORTS as readonly unknown[]).includes(effort) ? effort as FilterEffort : inFilters;
  return e ? { ...rest, effort: e } : rest;
}

/** The household row for these settings: {maxMinutes, effort, mood, filters}, "Any" left out. */
export function toDeckDefaults(s: HouseholdDefaults): Record<string, unknown> {
  const { effort, ...filters } = s.filters;
  return {
    ...(s.maxMinutes !== null ? { maxMinutes: s.maxMinutes } : {}),
    ...(effort ? { effort } : {}),
    ...(s.mood !== 'any' ? { mood: s.mood } : {}),
    filters,
  };
}
