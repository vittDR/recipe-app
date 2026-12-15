// Recipe facets: the equipment vocabulary, difficulty, and the Recipes tab's
// filters (healthy, comfort, high protein, diet, veggie…). Pure, shared by the
// app, the import function and the seed build script.

import { isHealthy, QUICK_MAX_MIN, type RecipeClassification } from './classify.ts';
import { MOOD_TAGS } from './deck.ts';
import type { DietClass } from './ingredients.ts';

export type Difficulty = 'easy' | 'medium' | 'hard';
export const DIFFICULTIES: Difficulty[] = ['easy', 'medium', 'hard'];

/**
 * Kept deliberately coarse: just enough to tell an easy cook from a tedious one.
 * `pots` is every pot, pan and oven dish that gets dirty (1 = one pot), `oven`
 * whether the oven is on, and `special` only equipment many kitchens lack.
 * Basics (baking tray, sieve, grater, string…) are never listed.
 */
export interface Equipment {
  pots: number;
  oven: boolean;
  special: string[];
}

/** Uncommon equipment, in display order. Other values (typed by people) are kept and shown as written. */
export const SPECIAL_EQUIPMENT = [
  'blender', 'food processor', 'stand mixer', 'thermometer', 'mortar and pestle', 'barbecue', 'mandoline',
  'rolling pin', 'steamer', 'rice cooker', 'slow cooker', 'pressure cooker', 'air fryer',
] as const;

/** From this many pots and pans on, a recipe is flagged as a lot of washing up. */
export const MANY_POTS = 3;

/** Cleans equipment from an untrusted source; anything malformed becomes "unknown" (0 pots). */
export function normaliseEquipment(raw: unknown): Equipment {
  const r = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const pots = Math.round(Number(r.pots));
  const special = Array.isArray(r.special)
    ? [...new Set(r.special.map((x) => String(x).toLowerCase().trim().slice(0, 40)).filter(Boolean))]
    : [];
  const rank = (k: string) => {
    const i = (SPECIAL_EQUIPMENT as readonly string[]).indexOf(k);
    return i < 0 ? SPECIAL_EQUIPMENT.length : i;
  };
  return {
    pots: pots > 0 ? Math.min(pots, 9) : 0,
    oven: r.oven === true,
    special: special.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b)),
  };
}

export interface FacetRecipe {
  tags: string[];
  totalMin: number | null;
  kcalPerServing: number | null;
  proteinGPerServing: number | null;
  dietClass: DietClass;
  difficulty: Difficulty | null;
  equipment: Equipment | null;
  /** Ingredients not sold in most French supermarkets. */
  exoticIngredients: string[];
  /** From classify.ts; filters fall back to tags and stored macros without it. */
  classification?: RecipeClassification | null;
}

export type RecipeFilter =
  | 'healthy' | 'comfort' | 'high_protein' | 'lean' | 'diet' | 'veggie' | 'fish'
  | 'quick' | 'one_pot' | 'easy' | 'everyday';
export const RECIPE_FILTERS: RecipeFilter[] = [
  'healthy', 'comfort', 'high_protein', 'lean', 'diet', 'veggie', 'fish', 'quick', 'one_pot', 'easy', 'everyday',
];

export const HIGH_PROTEIN_G = 35;
export const DIET_MAX_KCAL = 500;

const has = (r: FacetRecipe, tag: string) => r.tags.some((t) => t.toLowerCase() === tag);

export function matchesFilter(r: FacetRecipe, f: RecipeFilter): boolean {
  switch (f) {
    case 'healthy':
      // A balanced plate (classify.ts); unclassified recipes fall back to their own tag.
      if (r.classification) return isHealthy(r.tags, r.classification);
      return has(r, 'healthy');
    case 'comfort':
      if (r.classification) return r.classification.meal_intents.includes('comfort');
      return MOOD_TAGS.comfort.some((t) => has(r, t));
    case 'high_protein':
      // Enough protein for the calories, not just a big plate (classify.ts).
      if (r.classification) return r.classification.nutrition_goals.includes('high_protein');
      return (r.proteinGPerServing ?? 0) >= HIGH_PROTEIN_G;
    case 'lean':
      return !!r.classification?.nutrition_goals.includes('lean');
    case 'diet':
      return r.kcalPerServing != null && r.kcalPerServing <= DIET_MAX_KCAL;
    case 'veggie':
      return r.dietClass === 'veg';
    case 'fish':
      return r.dietClass === 'fish';
    case 'quick':
      return (r.totalMin != null && r.totalMin <= QUICK_MAX_MIN) || MOOD_TAGS.quick.some((t) => has(r, t));
    case 'one_pot':
      return r.equipment?.pots === 1;
    case 'easy':
      return r.difficulty === 'easy';
    case 'everyday':
      return r.exoticIngredients.length === 0;
  }
}

/** Every selected filter must match. */
export function matchesFilters(r: FacetRecipe, filters: Iterable<RecipeFilter>): boolean {
  for (const f of filters) if (!matchesFilter(r, f)) return false;
  return true;
}

/**
 * Appliances a household says it has (onboarding, households.equipment), in
 * the order the screen shows them. Any a recipe needs (its oven, or one of its
 * special equipment) and the household lacks keeps it out of decks; today the
 * recipes only call for the oven, the air fryer and the blender. No answer
 * (null) means everything is there.
 */
export const APPLIANCES = [
  'oven', 'air fryer', 'microwave', 'multicooker', 'blender', 'hand blender',
  'stand mixer', 'steamer', 'pressure cooker', 'slow cooker', 'rice cooker', 'barbecue',
] as const;
export type Appliance = (typeof APPLIANCES)[number];

/** Owning one of these does the job of the key: a hand blender blends a soup. */
const STANDS_IN: Partial<Record<Appliance, Appliance[]>> = { blender: ['hand blender'] };

/** What a recipe needs that the household doesn't have; empty when it can be made. */
export function missingAppliances(equipment: Equipment | null | undefined, owned: readonly string[] | null | undefined): Appliance[] {
  if (!equipment || !owned) return [];
  const needs: Appliance[] = [];
  if (equipment.oven) needs.push('oven');
  for (const a of APPLIANCES) if (a !== 'oven' && equipment.special.includes(a)) needs.push(a);
  return needs.filter((a) => !owned.includes(a) && !(STANDS_IN[a] ?? []).some((x) => owned.includes(x)));
}
