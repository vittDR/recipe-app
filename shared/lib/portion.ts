// Your plate and the pot, part by part (logic/portions.ts planPlate), worked
// out on the device: tableFor is the one place the app sizes plates. The
// parts are worked out here from the recipe's lines, so a stale stored
// classification never decides a plate. (public.my_portion() in SQL is the
// same sizing for app versions released before this moved here; nothing
// calls it any more.)
import { classifyRow, LEAD_PARTS, linePart, type Nutrition, plateParts, servedParts, starchIsDish, traitsOf, type PartMacros, type PlatePart, type PlateParts } from '@logic/classify.ts';
import { scaleQuantity } from '@logic/groceries.ts';
import { gramsOf, type Catalog } from '@logic/ingredients.ts';
import { macrosOf as recipeMacros, partsWeighted, plainPlate, plateFor, plateServings, splitPot, tableGuests, tablePot, targetsOf, uniformFactors, type PartFactors } from '@logic/portions.ts';
import { loadCatalog } from '@platform/hooks';
import { supabase } from '@platform/supabase';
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

/** A deck's table, as fetchPortion and fetchTable take it. */
export const deckTable = (deck: { who_eating: string[]; extra_eaters?: string[] | null; guests?: number | null }): TableAt =>
  ({ eaters: deck.who_eating, extra: deck.extra_eaters ?? [], guests: deck.guests ?? 0 });


/** The recipe as a plate needs it: what it classifies from (its title, tags, steps…). */
type PlateRecipe = Pick<Recipe, 'title' | 'servings' | 'tags'> & Partial<Recipe>;

/**
 * A serving's macros and weight by part, from the recipe's lines (each in the
 * part its role says, classify.ts linePart), whether its starch is the dish
 * (the kind of dish it is, classify.ts STARCH_DISHES) and whether it's made
 * as one unit (recipes.whole): what logic/portions.ts fits each plate with.
 */
export function recipeParts(recipe: PlateRecipe, ingredients: RecipeIngredient[], catalog: Catalog): PlateParts {
  const families = classifyRow({ ...recipe, recipe_ingredients: ingredients }, catalog).dish_families;
  return plateParts(
    ingredients.map((i) => ({ quantity: i.quantity, unit: i.unit, catalog: catalog.find(i.name), role: i.role ?? null, component: i.component ?? null })),
    recipe.servings,
    starchIsDish(families),
    !!recipe.whole,
  );
}

/** The part of the plate a line belongs to on its own: its role's, else the catalogue's guess. */
function partOf(i: Pick<RecipeIngredient, 'name' | 'role'>, catalog: Catalog | null): PlatePart {
  return linePart(catalog?.find(i.name), i.role);
}

type ServedLine = Pick<RecipeIngredient, 'name' | 'quantity' | 'role'> & { id?: string; unit?: string | null; component?: number | null };
const servedCache = new WeakMap<object, { catalog: Catalog | null; parts: Map<string, PlatePart> }>();

/**
 * The part of the plate a line is sized with, among its recipe's lines: its
 * own, except a flavour line follows the lead of its part of the dish
 * (classify.ts servedParts): the cumin the chicken, a stew's sauce its beef.
 * Without the recipe's lines (or an id to find it by), its own.
 */
function servedPartOf(i: ServedLine, lines: readonly ServedLine[] | null | undefined, catalog: Catalog | null): PlatePart {
  if (!lines || !i.id) return partOf(i, catalog);
  let cached = servedCache.get(lines);
  if (!cached || cached.catalog !== catalog) {
    const served = servedParts(lines.map((l) => ({ quantity: l.quantity, unit: l.unit ?? null, catalog: catalog?.find(l.name), role: l.role ?? null, component: l.component ?? null })));
    cached = { catalog, parts: new Map(lines.flatMap((l, n) => (l.id ? [[l.id, served[n].part] as const] : []))) };
    servedCache.set(lines, cached);
  }
  return cached.parts.get(i.id) ?? partOf(i, catalog);
}

/** A line's quantity for the pot: its part's share of everyone's plates. */
export function potQuantity(
  i: ServedLine,
  recipeServings: number,
  pot: { factors?: PartFactors | null; servings?: number | null } | null | undefined,
  catalog: Catalog | null,
  /** The recipe's lines, for a flavour line to follow its part of the dish (servedPartOf). */
  lines?: readonly ServedLine[] | null,
): number | null {
  const part = servedPartOf(i, lines, catalog);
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
  return ingredients.map((i) => ({ ...i, quantity: potQuantity(i, recipeServings, pot, catalog, ingredients) }));
}

/** The kcal and protein on one person's plate. */
export interface Plate {
  kcal: number;
  protein_g: number;
}

/**
 * My plate of a recipe from its stored macros alone: its serving times the
 * servings my plate starts from (one with a calorie goal, plateServings).
 * Where the table isn't worked out (lists, the decided card) it stands in
 * for it; tableFor also scales each part to my goals.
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

/** Who's asking and who they live with: the session's user, household and members. */
export interface Diners {
  userId: string;
  householdId: string;
  members: Pick<Member, 'user_id' | 'profile'>[];
}

/** What sizing reads besides the recipe: the catalogue, everyone's goals, the extra eaters. */
export interface TableData {
  catalog: Catalog | null;
  goals: Map<string, MemberGoals>;
  extras: { id: string; name: string; portion: number }[];
}

// Loads asked for at the same time (a groceries card's meals) share one round trip;
// nothing is kept once it lands, so a goal just saved counts at once.
const pending = new Map<string, Promise<TableData>>();

/** The catalogue, the household's goals and its extra eaters, read together. */
export function loadTableData(d: Diners): Promise<TableData> {
  const ids = d.members.map((m) => m.user_id);
  if (!ids.includes(d.userId)) ids.push(d.userId);
  const key = `${d.householdId}:${[...ids].sort().join(',')}`;
  const inFlight = pending.get(key);
  if (inFlight) return inFlight;
  const load = (async () => {
    const [catalog, goals, extra] = await Promise.all([
      loadCatalog().catch(() => null),
      supabase.from('member_goals').select('*').in('user_id', ids),
      supabase.from('household_eaters').select('id, name, portion').eq('household_id', d.householdId).order('created_at'),
    ]);
    if (goals.error) throw goals.error;
    if (extra.error) throw extra.error;
    return {
      catalog,
      goals: new Map(((goals.data ?? []) as MemberGoals[]).map((g) => [g.user_id, g])),
      extras: (extra.data ?? []) as TableData['extras'],
    };
  })().finally(() => pending.delete(key));
  pending.set(key, load);
  return load;
}

/** Everyone's plate at the table and the caller's portion, from one split. */
export interface Table {
  /** The members eating (the caller first), then the extra eaters, then the guests on one plate. */
  plates: TablePlate[];
  /** The caller's plate and the whole pot. */
  portion: Portion;
}

type SizedRecipe = PlateRecipe & Pick<Recipe, 'kcal_per_serving' | 'protein_g_per_serving'>
  & { classification?: { nutrition?: Nutrition | null; parts?: PlateParts | null } | null };

/**
 * The table, worked out once: members scaled part by part to their goals
 * (logic/portions.ts splitPot), extra eaters at their portion of every part,
 * the guests (one plate for all of them) a plain portion each, all with the
 * pot's fat as cut. The pot is every plate summed (tablePot). The caller's
 * portion is their own plate, at the table's fat even when they aren't eating.
 * The one place plates are sized in the app: the recipe page, its split,
 * cooking mode, the match screen and the groceries all read it. Null when the
 * recipe has no calories to work from.
 */
export function tableFor(recipe: SizedRecipe, ingredients: RecipeIngredient[], d: Diners, data: TableData, table?: TableAt): Table | null {
  const kcal = recipe.kcal_per_serving ?? 0;
  if (kcal <= 0) return null;
  const members = table?.eaters ? d.members.filter((m) => table.eaters!.includes(m.user_id)) : d.members;
  const ordered = [...members].sort((a, b) => Number(b.user_id === d.userId) - Number(a.user_id === d.userId));
  // The parts from the lines; the stored ones when the catalogue couldn't load.
  const parts = (data.catalog ? recipeParts(recipe, ingredients, data.catalog) : null) ?? recipe.classification?.parts ?? null;
  // Carbs, fat and fibre: the stored classification's, else summed over the parts.
  const macros = recipeMacros(recipe, recipe.classification?.nutrition ?? null, parts);
  const targets = (id: string) => targetsOf(id, data.goals.get(id));
  const split = ordered.length ? splitPot(macros, ordered.map((m) => targets(m.user_id))) : null;
  if (ordered.length && !split) return null;
  const fat = split?.fat ?? 1;
  const plates: TablePlate[] = (split?.plates ?? []).map((p, k) => ({
    id: p.userId, name: ordered[k].profile?.first_name ?? '', color: ordered[k].profile?.color ?? null, member: true,
    servings: p.servings, kcal: p.kcal, protein_g: p.proteinG,
    carbs_g: p.carbsG, fat_g: p.fatG, fibre_g: p.fibreG, factors: p.factors,
  }));
  // The extra eaters at the table: all of them unless the table says which.
  const extras = data.extras.filter((e) => table?.extra == null || table.extra.includes(e.id));
  // The pot's fat is cut for everyone, extra eaters and guests too.
  const plain = (id: string, name: string, portion: number): TablePlate => {
    const p = plainPlate(macros, portion, fat);
    return {
      id, name, color: null, member: false, servings: p.servings, kcal: p.kcal, protein_g: p.proteinG,
      carbs_g: p.carbsG, fat_g: p.fatG, fibre_g: p.fibreG, factors: p.factors,
    };
  };
  const others: TablePlate[] = extras.map((e) => plain(e.id, e.name, e.portion));
  const guests = tableGuests(table?.guests);
  if (guests > 0) others.push({ ...plain('guests', '', guests), guests: true });
  const pot = tablePot({ plates }, others);
  const mine = split?.plates.find((p) => p.userId === d.userId) ?? plateFor(macros, targets(d.userId), fat, split?.yieldProtein);
  return {
    plates: [...plates, ...others],
    portion: {
      kcal: mine.kcal, protein_g: mine.proteinG, servings: mine.servings, fits: mine.fits, factors: mine.factors,
      pot_servings: pot.potServings, pot_factors: pot.potFactors,
    },
  };
}

/** The table for a recipe: everyone in the household, or the deck's eaters. */
export async function fetchTable(recipe: SizedRecipe, ingredients: RecipeIngredient[], d: Diners, table?: TableAt): Promise<Table | null> {
  return tableFor(recipe, ingredients, d, await loadTableData(d), table);
}

/** Your plate and the pot for a recipe; null when it can't be worked out (no calories, offline). */
export async function fetchPortion(recipe: SizedRecipe, ingredients: RecipeIngredient[], d: Diners, table?: TableAt): Promise<Portion | null> {
  return fetchTable(recipe, ingredients, d, table).then((t) => t?.portion ?? null, () => null);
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

/** A part of the dish shared out: one bar per group of its lines sized alike. */
export interface PartSplit {
  /** Its index in recipe.components. */
  index: number;
  /**
   * Its lead first (the chicken, with the spices that follow it), then each
   * other part of the plate in it whose split differs (the peppers and onion,
   * more on the lighter plate): served apart, though cooked together. One
   * group when they all go alike, or the part has no lead (a dressing).
   */
  groups: SplitGroup[];
}

export interface SplitGroup {
  /** The part of the plate its lines are sized with. */
  part: PlatePart;
  /** Its lines as written (the lead's own, without what follows it), to name it by. */
  lines: RecipeIngredient[];
  /** Each plate's share, 0..1, in the plates' order. */
  shares: number[];
}

/** Groups whose shares are this close to the lead's go in its bar: a difference nobody would serve. */
const SAME_SPLIT = 0.05;

/**
 * How each part of the dish as served is shared between the plates, by
 * weight as bought of each group of its lines, sized to each plate as the pot
 * is: the chicken in "chicken and peppers" (its spices follow it), the
 * peppers apart when the lighter plate gets more of them. A plate with less
 * chicken has less of the chicken, however much its peppers weigh. Groups
 * nobody's lines can be weighed in go by servings. Null when the recipe has
 * no parts.
 */
export function componentShares(
  recipe: Pick<Recipe, 'servings' | 'components'>,
  ingredients: RecipeIngredient[],
  plates: TablePlate[],
  catalog: Catalog | null,
): PartSplit[] | null {
  const parts = recipe.components ?? [];
  if (!parts.length || !ingredients.some((i) => i.component != null && i.component < parts.length)) return null;
  const totalServings = plates.reduce((n, p) => n + p.servings, 0) || 1;
  const grams = (i: RecipeIngredient, p: TablePlate) =>
    gramsOf({ quantity: potQuantity(i, recipe.servings, { factors: p.factors, servings: p.servings }, catalog, ingredients), unit: i.unit }, catalog?.find(i.name)) ?? 0;
  const sharesOf = (lines: RecipeIngredient[]) => {
    const weights = plates.map((p) => lines.reduce((sum, i) => sum + grams(i, p), 0));
    const total = weights.reduce((a, b) => a + b, 0);
    return total > 0 ? weights.map((w) => w / total) : plates.map((p) => p.servings / totalServings);
  };
  return parts.map((_, k) => {
    const lines = ingredients.filter((i) => i.component === k);
    const weighed = lines.filter((i) => plates.some((p) => grams(i, p) > 0));
    const groups: SplitGroup[] = LEAD_PARTS
      .map((part) => weighed.filter((i) => partOf(i, catalog) === part))
      .filter((ls) => ls.length > 0)
      .map((ls) => ({ part: partOf(ls[0], catalog), lines: ls, shares: sharesOf(ls) }));
    if (!groups.length) return { index: k, groups: [{ part: 'rest' as PlatePart, lines, shares: sharesOf(weighed) }] };
    const [lead, ...others] = groups;
    const apart = others.filter((g) => g.shares.some((sh, n) => Math.abs(sh - lead.shares[n]) > SAME_SPLIT));
    return { index: k, groups: [lead, ...apart] };
  });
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
  /** Known kcal and protein for this plate (tableFor), else the stored per-serving ones times servings. */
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
