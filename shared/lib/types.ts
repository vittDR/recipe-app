// Row shapes used by the app (subset of columns it reads).
import type { DeckFilters } from '@logic/deckFilters.ts';
import type { Difficulty, Equipment } from '@logic/facets.ts';
import { DIETS, type Diet, type Mood } from '@logic/deck.ts';
import type { Aisle, DietClass } from '@logic/ingredients.ts';
import type { Aim as Goal } from '@logic/macroEstimate.ts';
import type { Region } from '@logic/region.ts';
import type { Role } from '@logic/roles.ts';

export { DIETS };
export type { Aisle, Diet, DietClass, Goal, Mood };
export type Verdict = 'pass' | 'yes' | 'must';
export type DeckStatus = 'open' | 'matched' | 'no_match' | 'closed';

export interface Profile {
  id: string;
  first_name: string;
  color: string;
  locale: 'en' | 'fr';
  /** When onboarding was finished; null while still in it. */
  onboarded_at: string | null;
}

export interface Household {
  id: string;
  name: string;
  owner_id: string;
  timezone: string;
  /**
   * Europe or the US (logic/region.ts): how the kitchen measures, which
   * allergens come first, pack sizes. Missing in a session cached before
   * regions: read it with useRegion().
   */
  region?: Region;
  /**
   * Where its prices come from (public.markets: 'fr', 'us'), set from its
   * time zone; null: no prices, and the app shows none (shared/lib/prices.ts).
   * Missing in a session cached before markets.
   */
  market?: string | null;
  prompt_time: string;
  reminder_time: string;
  /** Weeknight deck defaults from onboarding ({maxMinutes, mood, filters}); {} when never set. */
  deck_defaults: Record<string, unknown>;
  /** Appliances it has (logic/facets.ts APPLIANCES); null: never asked, all assumed. */
  equipment: string[] | null;
}

export interface Member {
  user_id: string;
  joined_at: string;
  profile: Profile;
}

export interface MemberGoals {
  user_id: string;
  goal: Goal;
  /** Null = no target (switched off). */
  dinner_kcal: number | null;
  dinner_protein_g: number | null;
  dinner_carbs_g: number | null;
  dinner_fat_g: number | null;
  dinner_fibre_g: number | null;
  /** Servings on this person's plate. */
  servings: number;
}

export interface TasteRule {
  id: string;
  user_id: string;
  kind: 'never' | 'love' | 'diet';
  value: string;
  /** The catalogue item a never / love rule is about; null for 'diet' and group rules. */
  product_id: string | null;
  /** Or the ingredient group it is about ("pork": every pork item). */
  group_key: string | null;
  source: 'manual' | 'learned';
}

/** Part of the library, from where the recipe came from (a generated column). */
export type RecipeCollection = 'original' | 'web' | 'our_import' | 'our_recipe';
export const RECIPE_COLLECTIONS: RecipeCollection[] = ['original', 'web', 'our_import', 'our_recipe'];

export interface Recipe {
  id: string;
  household_id: string | null;
  title: string;
  source_type: 'web' | 'instagram' | 'tiktok' | 'photo' | 'typed' | 'ai' | 'seed';
  collection: RecipeCollection;
  /** Language the title and steps are written in. */
  language: string;
  /** Title and steps in the other languages (seed recipes); use recipeTitle()/recipeSteps(). */
  translations: Partial<Record<string, { title: string; steps: string[] }>>;
  /** The parts of the dish as served (the turkey in its sauce, the purée), main first; null when not known. */
  components?: Partial<Record<string, string>>[] | null;
  /** Made as one unit (a quiche, a lasagne): plates take a share of all of it (logic/roles.ts). Null when not set. */
  whole?: boolean | null;
  source_url: string | null;
  source_name: string | null;
  image_path: string | null;
  servings: number;
  /** Start to plate, including marinating and resting. */
  total_min: number | null;
  /** Hands-on preparation. */
  prep_min: number | null;
  /** On the hob, in the oven or on the grill; 0 for no-cook dishes. */
  cook_min: number | null;
  steps: string[];
  tags: string[];
  kcal_per_serving: number | null;
  protein_g_per_serving: number | null;
  macros_estimated: boolean;
  difficulty: Difficulty | null;
  /** Null when unknown. */
  equipment: Equipment | null;
  /** Written by an AI rather than taken from a source. For review only, not shown. */
  ai_generated_recipe: boolean;
  created_at: string;
}

export interface RecipeIngredient {
  id: string;
  recipe_id: string;
  position: number;
  name: string;
  quantity: number | null;
  unit: string | null;
  aisle: Aisle;
  is_staple: boolean;
  guessed: boolean;
  /** The dish works without it (a garnish, cheese on top). */
  optional: boolean;
  /** The part of the dish it ends up in: an index into Recipe.components; null for salt, pepper, water. */
  component?: number | null;
  /** What the line does in the dish (logic/roles.ts): decides its part of the plate; null when not set. */
  role?: Role | null;
  raw_text: string | null;
  product_id: string | null;
  /** Embedded with INGREDIENT_SELECT (lib/products.ts). */
  product?: { name_fr: string; name_en: string | null; default_unit?: string | null } | null;
}

export interface Deck {
  id: string;
  household_id: string;
  for_date: string;
  started_by: string;
  who_eating: string[];
  /** Extra eaters at the table (household_eaters ids). */
  extra_eaters: string[];
  /** Guests eating here exceptionally: one plain portion each (0 to 20). */
  guests: number;
  max_minutes: number | null;
  mood: Mood;
  /** Advanced filters (logic/deckFilters.ts); {} when none. */
  filters: DeckFilters;
  status: DeckStatus;
  matched_recipe_id: string | null;
  created_at: string;
}

export interface DeckCard {
  deck_id: string;
  recipe_id: string;
  position: number;
  score: number;
  fit_score: number;
  fits_all: boolean;
  reason: string | null;
  recipe: Recipe;
}

export interface DeckMemberProgress {
  deck_id: string;
  user_id: string;
  swiped_count: number;
  finished_at: string | null;
  nudged_at: string | null;
}

export interface MemberPortion {
  recipe_id: string;
  kcal: number | null;
  protein_g: number | null;
  servings: number | null;
  fits: boolean;
}

export interface Swipe {
  deck_id: string;
  recipe_id: string;
  user_id: string;
  verdict: Verdict;
  created_at: string;
}

export interface GroceryRow {
  id: string;
  household_id: string;
  product_id: string | null;
  /** Snapshot of the product's French name; display goes through the product. */
  name: string;
  quantity: number | null;
  unit: string | null;
  aisle: Aisle;
  store_id: string | null;
  recipe_id: string | null;
  added_by: string | null;
  checked_by: string | null;
  checked_at: string | null;
  cleared_at: string | null;
  sort_key: number;
  created_at: string;
}

export interface Store {
  id: string;
  name: string;
  position: number;
}

export interface Meal {
  id: string;
  for_date: string;
  recipe_id: string;
  status: 'planned' | 'cooked' | 'skipped';
  deck_id: string | null;
}

/** household_recipes: the household's rating of a dish (1–5, whoever set it last) and its heart. */
export interface HouseholdRecipe {
  recipe_id: string;
  stars: number | null;
  rated_by: string | null;
  rated_at: string | null;
  favorite: boolean;
}

export interface PlanDay {
  household_id: string;
  weekday: number;
  cook_at_home: boolean;
  recipe_id: string | null;
}

export interface PlanDate {
  household_id: string;
  for_date: string;
  cook_at_home: boolean;
}

