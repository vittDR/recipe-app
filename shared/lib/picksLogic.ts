// The rules of a deck's picks: a deck for one's (picks.ts) and a shared deck's
// matches (suggestions.ts), without the app around them.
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

/** A row of dinner_suggestions: another match someone wants for a decided evening. */
export interface DinnerSuggestion {
  id: string;
  recipe_id: string;
  suggested_by: string;
  status: 'open' | 'accepted' | 'declined' | 'replaced' | 'cancelled';
  /** Who said yes so far. */
  agreed: string[];
  declined_by: string | null;
}

/** The open suggestion and where this person stands: theirs or agreed to (`waiting`), or to answer. */
export function openSuggestion<S extends DinnerSuggestion>(rows: S[], me: string): { suggestion: S; waiting: boolean } | null {
  const suggestion = rows.find((s) => s.status === 'open');
  return suggestion ? { suggestion, waiting: suggestion.suggested_by === me || suggestion.agreed.includes(me) } : null;
}

/** Who still has to answer a suggestion. */
export const stillToAnswer = (s: Pick<DinnerSuggestion, 'suggested_by' | 'agreed'>, eaters: string[]) =>
  eaters.filter((u) => u !== s.suggested_by && !s.agreed.includes(u));

/** The dishes someone else said no to this evening, and who: not to suggest to them again (suggest_dinner()). */
export const refusedDishes = (rows: DinnerSuggestion[], me: string): Map<string, string | null> =>
  new Map(rows.flatMap((s) => (s.status === 'declined' && s.declined_by !== me ? [[s.recipe_id, s.declined_by] as const] : [])));

/**
 * What the matches screen's main button does for the dish selected:
 * - `suggest` it (in place of a suggestion to answer, if there is one);
 * - `switch` / `keep`: yes / no to that suggestion (its dish / tonight's);
 * - nothing: it's `dinner` already, was `refused`, or a suggestion is `waiting` for the others.
 */
export function pickAction(recipeId: string, { dinner, open, refused }: {
  dinner: string | null; open: { suggestion: Pick<DinnerSuggestion, 'recipe_id'>; waiting: boolean } | null; refused: ReadonlyMap<string, unknown>;
}): 'suggest' | 'switch' | 'keep' | 'dinner' | 'refused' | 'waiting' {
  if (open?.waiting) return 'waiting';
  if (recipeId === dinner) return open ? 'keep' : 'dinner';
  if (recipeId === open?.suggestion.recipe_id) return 'switch';
  return refused.has(recipeId) ? 'refused' : 'suggest';
}
