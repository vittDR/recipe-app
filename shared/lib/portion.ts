// Your plate and the pot, part by part (logic/portions.ts planPlate, mirrored
// by my_portion() in SQL). The parts are worked out here from the recipe's
// lines, so a stale stored classification never decides a plate.
import { classifyRow, type Nutrition, plateParts, platePartOf, starchIsDish, traitsOf, type PartMacros, type PlatePart, type PlateParts } from '@logic/classify.ts';
import { scaleQuantity } from '@logic/groceries.ts';
import { gramsOf, type Catalog, type CatalogEntry } from '@logic/ingredients.ts';
import { macrosOf as recipeMacros, partsWeighted, plainPlate, plateServings, splitPot, tableGuests, targetsOf, uniformFactors, type PartFactors } from '@logic/portions.ts';
import { loadCatalog } from '@platform/hooks';
import { must, supabase } from '@platform/supabase';
import type { Member, MemberGoals, Recipe, RecipeIngredient } from './types.ts';

export interface Portion {
  kcal: number;
  protein_g: number;
  /** The servings you set for yourself. */
  servings: number;
  /** Everyone's servings at the table. */
  pot_servings: number;
  fits: boolean;
  /** How much of each part of a serving is on your plate. */
  factors: PartFactors | null;
  /** The same, summed over everyone at the table: what goes in the pot. */
  pot_factors: PartFactors | null;
}

/**
 * Who's at the table: the members eating (null: everyone), the extra eaters
 * (household_eaters ids; null: all of them) and how many guests (one plain
 * portion each; none when left out). A deck's who_eating, extra_eaters, guests.
 */
export interface TableAt {
  eaters?: string[] | null;
  extra?: string[] | null;
  guests?: number | null;
}

/** A deck's table, as fetchPortion and fetchTablePlates take it. */
export const deckTable = (deck: { who_eating: string[]; extra_eaters?: string[] | null; guests?: number | null }): TableAt =>
  ({ eaters: deck.who_eating, extra: deck.extra_eaters ?? [], guests: deck.guests ?? 0 });


/** The recipe as a plate needs it: what it classifies from (its title, tags, steps…). */
type PlateRecipe = Pick<Recipe, 'title' | 'servings' | 'tags'> & Partial<Recipe>;

/**
 * A serving's macros and weight by part, from the recipe's lines, and whether
 * its starch is the dish (the kind of dish it is, classify.ts STARCH_DISHES):
 * what logic/portions.ts and my_portion() fit each plate with.
 */
function recipeParts(recipe: PlateRecipe, ingredients: RecipeIngredient[], catalog: Catalog): PlateParts {
  const families = classifyRow({ ...recipe, recipe_ingredients: ingredients }, catalog).dish_families;
  return plateParts(
    ingredients.map((i) => ({ quantity: i.quantity, unit: i.unit, catalog: catalog.find(i.name) })),
    recipe.servings,
    starchIsDish(families),
  );
}

/** Your plate for a recipe, for everyone in the household or the deck's eaters; throws when the server's call fails. */
export async function fetchPortion(
  recipe: PlateRecipe & Pick<Recipe, 'id'>,
  ingredients: RecipeIngredient[],
  table?: TableAt,
): Promise<Portion | null> {
  const catalog = await loadCatalog().catch(() => null);
  const parts = catalog ? recipeParts(recipe, ingredients, catalog) : null;
  // A failed call throws (the screen's load fails and is tried again): a missing
  // portion would otherwise read as "no portion" and the pot as the recipe's servings.
  const data = must(await supabase.rpc('my_portion', {
    p_recipe: recipe.id, p_eaters: table?.eaters ?? null, p_extra: table?.extra ?? null, p_parts: parts,
    p_guests: table?.guests ?? 0,
  }));
  return ((data ?? []) as Portion[])[0] ?? null;
}

/** The part of the plate a line belongs to. */
function partOf(i: Pick<RecipeIngredient, 'name'>, catalog: Catalog | null): PlatePart {
  return platePartOf(catalog?.find(i.name));
}

/** A line's quantity for the pot: its part's share of everyone's plates. */
export function potQuantity(
  i: Pick<RecipeIngredient, 'name' | 'quantity'> & { unit?: string | null },
  recipeServings: number,
  pot: { factors?: PartFactors | null; servings?: number | null } | null | undefined,
  catalog: Catalog | null,
): number | null {
  const part = partOf(i, catalog);
  // Factors from before fat was its own part: it was in the rest.
  const factor = pot?.factors?.[part] ?? (part === 'fat' ? pot?.factors?.rest : undefined) ?? pot?.servings ?? recipeServings;
  return scaleQuantity(i.quantity, recipeServings, factor, i.unit);
}

/** What scales a pot: the portion's factors per part, or its servings. */
export const potOf = (p: Pick<Portion, 'pot_factors' | 'pot_servings'> | null | undefined) =>
  p ? { factors: p.pot_factors, servings: p.pot_servings } : null;

/** The lines with their quantities scaled by part. */
export function scaleLines(
  ingredients: RecipeIngredient[],
  recipeServings: number,
  pot: { factors?: PartFactors | null; servings?: number | null } | null | undefined,
  catalog: Catalog | null,
): RecipeIngredient[] {
  return ingredients.map((i) => ({ ...i, quantity: potQuantity(i, recipeServings, pot, catalog) }));
}

/** The kcal and protein on one person's plate. */
export interface Plate {
  kcal: number;
  protein_g: number;
}

/**
 * My plate of a recipe from its stored macros alone: its serving times the
 * servings my plate starts from (one with a calorie goal, plateServings).
 * Where there's no my_portion() call (lists, the decided card) it stands in
 * for it; my_portion() also scales each part to my goals.
 */
export function myPlate(
  recipe: Pick<Recipe, 'kcal_per_serving' | 'protein_g_per_serving'>,
  goals: Pick<MemberGoals, 'dinner_kcal' | 'servings'> | null | undefined,
): Plate | null {
  if (!recipe.kcal_per_serving || recipe.kcal_per_serving <= 0) return null;
  const n = plateServings({ dinnerKcal: goals?.dinner_kcal ?? null, servings: goals?.servings ?? null });
  return { kcal: recipe.kcal_per_serving * n, protein_g: (recipe.protein_g_per_serving ?? 0) * n };
}

/** One person's plate at the table: how much of each part, and its macros. */
export interface TablePlate {
  id: string;
  name: string;
  color: string | null;
  /** A household member (with goals) or an extra eater (a fixed portion). */
  member: boolean;
  /** The guests, together on one plate (a portion each, no goals); name it on screen. */
  guests?: boolean;
  servings: number;
  kcal: number;
  protein_g: number;
  /** Null when the recipe's ingredients couldn't be read. */
  carbs_g: number | null;
  fat_g: number | null;
  fibre_g: number | null;
  factors: PartFactors;
}

/**
 * Everyone's plate at the table, the caller first: members scaled part by
 * part to their goals (logic/portions.ts, as my_portion() does), extra eaters
 * at their portion of every part, the guests (one plate for all of them) a
 * plain portion each. Their sum is the pot. Null when the recipe has no
 * calories to work from.
 */
export async function fetchTablePlates(
  recipe: PlateRecipe & Pick<Recipe, 'kcal_per_serving' | 'protein_g_per_serving'> & { classification?: { nutrition?: Nutrition | null } | null },
  ingredients: RecipeIngredient[],
  members: Member[],
  userId: string,
  householdId: string,
  /** Who's at the table (a deck's eaters); everyone in the household when left out. */
  table?: TableAt,
): Promise<TablePlate[] | null> {
  const kcal = recipe.kcal_per_serving ?? 0;
  if (kcal <= 0) return null;
  if (table?.eaters) members = members.filter((m) => table.eaters!.includes(m.user_id));
  const ids = members.map((m) => m.user_id);
  const [catalog, goals, extra] = await Promise.all([
    loadCatalog().catch(() => null),
    supabase.from('member_goals').select('*').in('user_id', ids),
    supabase.from('household_eaters').select('id, name, portion').eq('household_id', householdId).order('created_at'),
  ]);
  const parts = catalog ? recipeParts(recipe, ingredients, catalog) : null;
  const byUser = new Map(((goals.data ?? []) as MemberGoals[]).map((g) => [g.user_id, g]));
  const ordered = [...members].sort((a, b) => Number(b.user_id === userId) - Number(a.user_id === userId));
  // Carbs, fat and fibre as my_portion() reads them: the stored classification's, else summed over the parts.
  const macros = recipeMacros(recipe, recipe.classification?.nutrition ?? null, parts);
  const split = splitPot(macros, ordered.map((m) => targetsOf(m.user_id, byUser.get(m.user_id))));
  if (!split) return null;
  const plates: TablePlate[] = split.plates.map((p, k) => ({
    id: p.userId, name: ordered[k].profile?.first_name ?? '', color: ordered[k].profile?.color ?? null, member: true,
    servings: p.servings, kcal: p.kcal, protein_g: p.proteinG,
    carbs_g: p.carbsG, fat_g: p.fatG, fibre_g: p.fibreG, factors: p.factors,
  }));
  // The extra eaters at the table: all of them unless the table says which (as my_portion()'s p_extra).
  const extras = ((extra.data ?? []) as { id: string; name: string; portion: number }[])
    .filter((e) => table?.extra == null || table.extra.includes(e.id));
  // The pot's fat is cut for everyone, extra eaters and guests too.
  const plain = (id: string, name: string, portion: number): TablePlate => {
    const p = plainPlate(macros, portion, split.fat);
    return {
      id, name, color: null, member: false, servings: p.servings, kcal: p.kcal, protein_g: p.proteinG,
      carbs_g: p.carbsG, fat_g: p.fatG, fibre_g: p.fibreG, factors: p.factors,
    };
  };
  for (const e of extras) plates.push(plain(e.id, e.name, e.portion));
  const guests = tableGuests(table?.guests);
  if (guests > 0) plates.push({ ...plain('guests', '', guests), guests: true });
  return plates;
}

/** Below this many grams per serving, a line flavours the dish (a shallot, chives) rather than fills the plate. */
const CORE_MIN_G_PER_SERVING = 25;

/**
 * The lines worth splitting between plates: the protein, the starch and the
 * vegetables, as they're served. What goes into a sauce (stock, cream, yogurt,
 * cheese, passata: any line with a sauce trait), fats (cut for the whole pot), seasonings, staples,
 * aromatics and herbs (too little to count, CORE_MIN_G_PER_SERVING) and
 * optional lines stay in the pot.
 */
export function coreLines(ingredients: RecipeIngredient[], recipeServings: number, catalog: Catalog | null): RecipeIngredient[] {
  const servings = recipeServings > 0 ? recipeServings : 1;
  return ingredients.filter((i) => {
    if (i.optional || i.is_staple || i.quantity === null) return false;
    const entry = catalog?.find(i.name);
    if (entry?.is_staple || entry?.seasoning) return false;
    if (traitsOf(entry).some((t) => t.kind === 'sauce')) return false;
    const part = partOf(i, catalog);
    if (part === 'rest' || part === 'fat') return false;
    const grams = gramsOf(i, entry);
    return grams === null || grams / servings >= CORE_MIN_G_PER_SERVING;
  });
}

/**
 * Weight once cooked per gram as bought, roughly: dry starches and pulses take
 * up water, meat and fish, mushrooms and leaves lose some, liquids (stock, milk, coconut milk) reduce;
 * everything else is taken as it is.
 */
const COOKED_YIELD: Record<string, number> = {
  rice: 2.6, pasta: 2.2, couscous: 2.3, bulgur: 2.5, quinoa: 2.7, barley: 2.8, farro: 2.5, polenta: 4,
  'green lentils': 2.4, 'red lentils': 2.2, 'moong dal': 2.5, 'dried chickpeas': 2.3,
  noodles: 2, 'soba noodles': 2.2, 'glass noodles': 2.5,
  // Leaves wilt and mushrooms give up their water.
  spinach: 0.3, kale: 0.5, mushrooms: 0.6,
};
const SHRINKS = new Set(['beef', 'veal', 'pork', 'lamb', 'game', 'offal', 'poultry', 'fish', 'shellfish']);
/** Meat and fish weigh about this much once cooked. */
const MEAT_YIELD = 0.75;
/** What's left of a liquid once it has simmered. */
const LIQUID_YIELD = 0.6;

function cookedYield(entry: CatalogEntry | undefined): number {
  if (!entry) return 1;
  if (COOKED_YIELD[entry.name]) return COOKED_YIELD[entry.name];
  const traits = traitsOf(entry);
  if (traits.some((t) => t.kind === 'protein' && SHRINKS.has(t.value))) return MEAT_YIELD;
  return traits.some((t) => t.kind === 'liquid') ? LIQUID_YIELD : 1;
}

/** One person's share of one part of the dish. */
export interface PartShare {
  /** Index into Recipe.components. */
  index: number;
  /** 0..1 of the part as cooked. */
  share: number;
  /** About how many grams that is, once cooked; null when the part can't be weighed. */
  grams: number | null;
}

/**
 * Each person's share of each part of the dish as served: their lines of the
 * part (sized to their plate, as the pot is) over everyone's, by weight. The
 * part's cooked weight is its lines' weight times their COOKED_YIELD. Parts
 * nobody's lines can be weighed in go by servings. Null when the recipe has
 * no parts.
 */
export function componentShares(
  recipe: Pick<Recipe, 'servings' | 'components'>,
  ingredients: RecipeIngredient[],
  plates: TablePlate[],
  catalog: Catalog | null,
): Map<string, PartShare[]> | null {
  const parts = recipe.components ?? [];
  if (!parts.length || !ingredients.some((i) => i.component != null && i.component < parts.length)) return null;
  // Grams as bought and once cooked, per plate and part.
  const weigh = (p: TablePlate, k: number) => {
    let raw = 0;
    let cooked = 0;
    for (const i of ingredients) {
      if (i.component !== k) continue;
      const entry = catalog?.find(i.name);
      const g = gramsOf({ quantity: potQuantity(i, recipe.servings, { factors: p.factors, servings: p.servings }, catalog), unit: i.unit }, entry);
      if (g === null) continue;
      raw += g;
      cooked += g * cookedYield(entry);
    }
    return { raw, cooked };
  };
  const totalServings = plates.reduce((n, p) => n + p.servings, 0) || 1;
  const weights = plates.map((p) => parts.map((_, k) => weigh(p, k)));
  const result = new Map<string, PartShare[]>();
  plates.forEach((p, n) => {
    result.set(p.id, parts.map((_, k) => {
      const total = weights.reduce((sum, w) => sum + w[k].raw, 0);
      if (total <= 0) return { index: k, share: p.servings / totalServings, grams: null };
      return { index: k, share: weights[n][k].raw / total, grams: weights[n][k].cooked };
    }));
  });
  return result;
}

const FRACTIONS: [number, string][] = [
  [1 / 5, '⅕'], [1 / 4, '¼'], [1 / 3, '⅓'], [2 / 5, '⅖'], [1 / 2, '½'], [3 / 5, '⅗'], [2 / 3, '⅔'], [3 / 4, '¾'], [4 / 5, '⅘'], [1, '1'],
];
// Glyphs too, so a small share sets at the same size as ½ beside it.
const UNIT_FRACTIONS: Record<number, string> = { 6: '⅙', 7: '⅐', 8: '⅛', 9: '⅑', 10: '⅒' };
/** A share as the nearest simple fraction (⅔, ½…); below ⅕, the nearest of ⅙ to ⅒. */
export function shareFraction(share: number): string {
  if (share < 0.18) {
    const d = Math.min(10, Math.max(6, Math.round(1 / Math.max(share, 0.01))));
    return UNIT_FRACTIONS[d];
  }
  return FRACTIONS.reduce((best, f) => (Math.abs(f[0] - share) < Math.abs(best[0] - share) ? f : best))[1];
}

/** A plate's full macros; null where unknown. */
export interface Macros {
  kcal: number | null;
  protein_g: number | null;
  carbs_g: number | null;
  fat_g: number | null;
  fibre_g: number | null;
}

/** Each part of a serving times its factor, summed; null when no ingredient could be read. */
const partsTotal = (parts: PlateParts | null, factors: PartFactors, key: keyof PartMacros) =>
  // Factors from before fat was its own part: it was in the rest.
  partsWeighted(parts, (p) => factors[p] ?? factors.rest, key);

/** Macros for a plate made of these factors of each part of a serving. */
export function plateMacros(
  recipe: Pick<Recipe, 'kcal_per_serving' | 'protein_g_per_serving'>,
  parts: PlateParts | null,
  factors: PartFactors | null,
  servings: number,
  /** Known kcal and protein for this plate (my_portion()), else the stored per-serving ones times servings. */
  plate?: { kcal: number; protein_g: number } | null,
): Macros {
  const f = factors ?? uniformFactors(servings);
  return {
    kcal: plate?.kcal ?? (recipe.kcal_per_serving != null ? recipe.kcal_per_serving * servings : null),
    protein_g: plate?.protein_g ?? (recipe.protein_g_per_serving != null ? recipe.protein_g_per_serving * servings : null),
    carbs_g: partsTotal(parts, f, 'carbs_g'),
    fat_g: partsTotal(parts, f, 'fat_g'),
    fibre_g: partsTotal(parts, f, 'fiber_g'),
  };
}
