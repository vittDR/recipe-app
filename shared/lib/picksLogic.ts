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

/** Swipes made on this screen, ahead of the server: a card's verdict, or null once taken back. */
export type LocalSwipes = ReadonlyMap<string, Verdict | null>;

/** The swipes as they stand: the server's, with this screen's over them. */
export function mergeSwipes<T extends { recipe_id: string; verdict: Verdict }>(saved: T[], local: LocalSwipes, make: (id: string, verdict: Verdict) => T): T[] {
  return [
    ...saved.filter((s) => !local.has(s.recipe_id)),
    ...[...local].flatMap(([id, verdict]) => (verdict ? [make(id, verdict)] : [])),
  ];
}

/**
 * How a deck for one ends once every card is swiped, by the server's own rule
 * (on_swipe()): no like is a no-match, one like is dinner, several are to
 * choose from (it stays open). Null while cards are left.
 */
export function ownDeckEnd(cards: number, swipes: { recipe_id: string; verdict: Verdict }[]): { status: 'open' | 'matched' | 'no_match'; dinner: string | null } | null {
  if (!cards || swipes.length < cards) return null;
  const likes = swipes.filter((s) => isLike(s.verdict));
  if (likes.length === 0) return { status: 'no_match', dinner: null };
  return likes.length === 1 ? { status: 'matched', dinner: likes[0].recipe_id } : { status: 'open', dinner: null };
}
