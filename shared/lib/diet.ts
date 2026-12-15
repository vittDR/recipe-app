// This person's diet (the 'diet' taste rule; none means "everything"): what
// the deck art, the deck's protein choices and the recipe list follow.
import { useLive } from '@platform/hooks';
import { useSession } from '@platform/session';
import { must, supabase } from '@platform/supabase';
import type { IconName } from '../iconPaths.ts';
import { oneOf } from './sets.ts';
import { DIETS, type Diet } from './types.ts';

export async function loadDiet(userId: string): Promise<Diet> {
  const row = must(await supabase.from('taste_rules').select('value').eq('user_id', userId).eq('kind', 'diet').maybeSingle()) as { value: string } | null;
  return oneOf(DIETS, row?.value, 'everything');
}

/** The diet among someone's taste rules; `fallback` (everything) when there is none or it isn't one. */
export function dietOf<F = 'everything'>(rules: readonly { kind: string; value: string }[], fallback: F = 'everything' as F): Diet | F {
  return oneOf(DIETS, rules.find((r) => r.kind === 'diet')?.value, fallback);
}

/** Null until loaded; reloaded each time a screen using it opens, so a change in Us > Tastes shows on return. */
export function useDiet(): Diet | null {
  const { userId } = useSession();
  return useLive<Diet>(userId ? `diet:${userId}` : null, () => loadDiet(userId!)).data;
}

/**
 * Saves a diet: one rule per person, none for "everything". Each path is one
 * statement, so a failure leaves the previous diet in place (never none).
 * Resolves with the write's error, for `useSave()`.
 */
export async function saveDiet(userId: string, d: Diet): Promise<{ error: { message: string } | null }> {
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
