// This person's diet (the 'diet' taste rule; none means "everything"): what
// the deck art, the deck's protein choices and the recipe list follow.
import { useLive, type Loaded } from '@platform/hooks';
import { useSession } from '@platform/session';
import { must, supabase } from '@platform/supabase';
import type { IconName } from '../iconPaths.ts';
import { readCache, writeCache } from './cache.ts';
import { oneOf } from './sets.ts';
import { DIETS, type Diet } from './types.ts';
import { within } from './within.ts';

/** This person's diet as last loaded or saved, on the device (dropped on sign-out). */
const storedKey = (userId: string) => `household:diet:${userId}`;

export async function loadDiet(userId: string): Promise<Diet> {
  const row = must(await supabase.from('taste_rules').select('value').eq('user_id', userId).eq('kind', 'diet').maybeSingle()) as { value: string } | null;
  const diet = oneOf(DIETS, row?.value, 'everything');
  writeCache(storedKey(userId), diet);
  return diet;
}

/** The diet among someone's taste rules; `fallback` (everything) when there is none or it isn't one. */
export function dietOf<F = 'everything'>(rules: readonly { kind: string; value: string }[], fallback: F = 'everything' as F): Diet | F {
  return oneOf(DIETS, rules.find((r) => r.kind === 'diet')?.value, fallback);
}

/** How long the diet may take before its load counts as failed. */
const LOAD_MS = 30_000;

/** The one kept on the device until loaded, null without one; reloaded each time a screen using it opens, so a change in Us > Tastes shows on return. */
export function useDiet(): Diet | null {
  return useDietLoad().data;
}

/** The same with its load, for a screen that says when it failed. */
export function useDietLoad(): Loaded<Diet> {
  const { userId } = useSession();
  return useLive<Diet>(userId ? `diet:${userId}` : null, () => within(LOAD_MS, loadDiet(userId!)), [], () => {
    const stored = readCache<string>(storedKey(userId!));
    return stored === null ? null : oneOf(DIETS, stored, 'everything');
  });
}

/**
 * Saves a diet: one rule per person, none for "everything". Each path is one
 * statement, so a failure leaves the previous diet in place (never none).
 * Resolves with the write's error, for `useSave()`.
 */
export async function saveDiet(userId: string, d: Diet): Promise<{ error: { message: string } | null }> {
  const res = await writeDiet(userId, d);
  if (!res.error) writeCache(storedKey(userId), d);
  return res;
}

async function writeDiet(userId: string, d: Diet): Promise<{ error: { message: string } | null }> {
  if (d === 'everything') {
    const { error } = await supabase.from('taste_rules').delete().eq('user_id', userId).eq('kind', 'diet');
    return { error };
  }
  // The one-diet index is partial (where kind = 'diet'), which an upsert's
  // on-conflict can't target: change the row if there is one, else add it.
  const { data, error } = await supabase.from('taste_rules').update({ value: d }).eq('user_id', userId).eq('kind', 'diet').select('id');
  if (error || (data && data.length > 0)) return { error };
  const { error: insertError } = await supabase.from('taste_rules').insert({ user_id: userId, kind: 'diet', value: d });
  return { error: insertError };
}

/** Each diet's icon, in a tile tinted by meaning: sage for the plant-based ones. */
export const DIET_ICONS: Record<Diet, { icon: IconName; tile: 'accent' | 'sage' | 'iris' }> = {
  everything: { icon: 'steak', tile: 'accent' },
  flexitarian: { icon: 'flexi', tile: 'sage' },
  pescatarian: { icon: 'fish', tile: 'iris' },
  vegetarian: { icon: 'leaf', tile: 'sage' },
  vegan: { icon: 'sprout', tile: 'sage' },
};
