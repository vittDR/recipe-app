// What onboarding already said, as the taste quiz reads it (TasteQuiz.tsx,
// style.ts nextQuizCard). Two things:
// - relevance: how likely a dish is to be dealt on the household's usual
//   weeknight (time, effort, spice and cuisines from step 07, as the deck
//   filters them). The quiz asks about, and learns for, those dishes first;
//   the others still come up, less often.
// - a prior: the weeknight mood ("comfort", "light"…), the spice asked for and
//   the person's goal ("lean", "build") as soft answers. They only steer which
//   dish comes next, so the quiz sets out to confirm them (or not); the profile
//   itself is learned from the answers alone.

import type { RecipeClassification } from './classify.ts';
import { CUISINE_MATCH, type DeckFilters, deckFacets, matchesDeckFilters } from './deckFilters.ts';
import type { Plate } from './plate.ts';
import { type Observation, STYLE_REGIONS, type StyleRegion } from './style.ts';

export interface QuizContext {
  /** The household's usual time limit (minutes); null: any. */
  maxMinutes?: number | null;
  /** The household's usual mood: any, comfort, light, healthy, quick, fancy. */
  mood?: string | null;
  filters?: DeckFilters | null;
  /** This person's goal. */
  goal?: 'lean' | 'maintain' | 'build' | null;
}

/** A dish outside the household's usual weeknight: dealt only on other evenings. */
export const OFF_WEEKNIGHT = 0.3;

/** 0..1: how likely the dish is dealt on a usual weeknight. */
export function quizRelevance(
  c: RecipeClassification,
  recipe: { total_min?: number | null; difficulty?: 'easy' | 'medium' | 'hard' | null },
  ctx: QuizContext,
): number {
  let r = 1;
  if (ctx.maxMinutes && recipe.total_min && recipe.total_min > ctx.maxMinutes) r *= OFF_WEEKNIGHT;
  // Time is checked above; kcal and protein filters are per deck, not a taste.
  const filters: DeckFilters = { ...ctx.filters, maxKcal: undefined, minProteinG: undefined };
  if (!matchesDeckFilters({ ...deckFacets(c), difficulty: recipe.difficulty ?? null }, filters)) r *= OFF_WEEKNIGHT;
  return r;
}

/** Soft answers on kinds of plate, by mood and goal: regularly (3), now and then (1). */
const PLATE_PRIOR: Record<string, Partial<Record<StyleRegion, number>>> = {
  comfort: { hearty: 3, rich: 3, carb: 3 },
  light: { light: 3, balanced: 3, rich: 1, fried: 1 },
  healthy: { balanced: 3, light: 3, fried: 1 },
  lean: { balanced: 3, light: 3, rich: 1, fried: 1 },
  build: { balanced: 3, hearty: 3 },
};
/** How far a picked spice or cuisine is believed to move a dish before any answer (frequency points). */
const FEATURE_PRIOR = 0.6;

/** What the quiz starts out believing: soft answers on plates, and prior means of features. */
export function quizPrior(ctx: QuizContext): { prior: Observation[]; featureMean: (feature: string) => number } {
  const plate = (id: StyleRegion): Plate => STYLE_REGIONS.find((r) => r.id === id)!.plate;
  const prior: Observation[] = [];
  for (const key of [ctx.mood, ctx.goal]) {
    for (const [id, y] of Object.entries(key ? PLATE_PRIOR[key] ?? {} : {})) {
      prior.push({ plate: plate(id as StyleRegion), features: [], y: y! });
    }
  }
  const means = new Map<string, number>();
  if (ctx.filters?.spice === 'spicy') means.set('heat:2+', FEATURE_PRIOR);
  if (ctx.filters?.spice === 'mild') means.set('heat:2+', -FEATURE_PRIOR);
  for (const c of ctx.filters?.cuisines ?? []) for (const x of CUISINE_MATCH[c] ?? []) means.set(`cuisine:${x}`, FEATURE_PRIOR / 2);
  return { prior, featureMean: (f) => means.get(f) ?? 0 };
}
