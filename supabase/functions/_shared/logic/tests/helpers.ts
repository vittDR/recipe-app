// Shared by the logic tests (not a test itself: npm run test:logic runs *.test.ts).
import { readFileSync } from 'node:fs';
import type { RecipeClassification } from '../classify.ts';
import type { CandidateRecipe } from '../deck.ts';
import { platesOf } from '../plate.ts';
import type { QuizCandidate } from '../style.ts';
import { DAY_MS } from '../time.ts';

/** A seed library recipe as fixtures/library.json keeps it. */
export interface LibraryRow {
  id: string; title: string; hasPhoto: boolean; features: string[]; facets: string[];
  classification: RecipeClassification; withoutOptional: RecipeClassification | null;
}

/** The seed library fixture, read once. */
export const LIBRARY = JSON.parse(readFileSync(new URL('./fixtures/library.json', import.meta.url), 'utf8')) as LibraryRow[];

/** The library with each recipe's plates (`withPlatesOnly`: leaving out recipes with none). */
export function libraryWithPlates({ withPlatesOnly = false } = {}) {
  const rows = LIBRARY.map((r) => ({ ...r, plates: platesOf(r.classification, r.withoutOptional) }));
  return withPlatesOnly ? rows.filter((r) => r.plates.length > 0) : rows;
}

/** Those recipes as taste quiz cards. */
export const quizPoolOf = (rows: ReturnType<typeof libraryWithPlates>): QuizCandidate[] =>
  rows.map((r) => ({ id: r.id, plate: r.plates[0], features: r.features, facets: r.facets, hasPhoto: r.hasPhoto }));

/** A timestamp `days` before `now` (ms), as signals and purchases store it. */
export const isoDaysAgo = (now: number, days = 0) => new Date(now - days * DAY_MS).toISOString();

/** A deck candidate: 600 kcal, 40 g protein, 30 min, vegetarian, unless `over` says otherwise. */
export const candidate = (id: string, over: Partial<CandidateRecipe> = {}): CandidateRecipe => ({
  id, title: id, tags: [], ingredientNames: [], dietClass: 'veg', totalMin: 30,
  kcalPerServing: 600, proteinGPerServing: 40, ...over,
});
