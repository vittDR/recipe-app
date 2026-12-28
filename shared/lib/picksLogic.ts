// The rules of a deck for one's picks (picks.ts), without the app around them.
import type { Verdict } from './types.ts';

export const isLike = (v: Verdict) => v === 'yes' || v === 'must';

/** Must-haves first, then the best score, then the deck's order. */
export function orderPicks<T extends { verdict: Verdict; score: number; position: number }>(picks: T[]): T[] {
  const must = (p: T) => (p.verdict === 'must' ? 1 : 0);
  return [...picks].sort((a, b) => must(b) - must(a) || b.score - a.score || a.position - b.position);
}

/** Gives a dish a day; another dish that had this day loses it (one dinner a day). */
export function putOnDay(days: ReadonlyMap<string, string>, recipeId: string, date: string): Map<string, string> {
  return new Map([...[...days].filter(([id, d]) => id !== recipeId && d !== date), [recipeId, date]]);
}
