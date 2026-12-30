// Recipe classification v1: what a dish is (protein, starch, dish family,
// sauce, cooking method, chilli heat, how saucy), what it does nutritionally
// (lean, high protein…) and what it's for (comfort, light, treat…), derived
// from its ingredients, amounts, steps, times and tags. No AI and nothing
// stored: every recipe, seed, imported or typed, gets the same description
// from the same rules, recomputed wherever it's used, so it follows the
// catalogue and these rules as they change. Bump CLASSIFICATION_VERSION when
// a rule changes what a recipe is called.
//
// Conventions (docs/recipe-classification.md):
// - null = unknown (no ingredient could be read); [] = known to have none.
// - Tags people chose (comfort, spicy, curry…) are sourced and win over rules.
// - Estimates, not measurements: thresholds are coarse on purpose.

import { untokenise } from './measures.ts';
import { type Difficulty, type Equipment } from './facets.ts';
import { type CatalogEntry, type Catalog, estimateMacros, gramsOf, type NormalisedIngredient } from './ingredients.ts';
import { type Flavour, flavoursOf, type IngredientFamily } from './flavours.ts';
import type { Role } from './roles.ts';
import { foldKey } from './text.ts';

export const CLASSIFICATION_VERSION = 17;

export const PROTEIN_GROUPS = [
  'poultry', 'beef', 'pork', 'lamb', 'veal', 'game', 'offal', 'fish', 'shellfish', 'eggs', 'legumes', 'soy', 'dairy',
] as const;
export const STARCH_BASES = [
  'rice', 'pasta', 'noodles', 'potato', 'sweet_potato', 'bread', 'flatbread', 'tortilla', 'grain', 'rice_cakes',
] as const;
export const DISH_FAMILIES = [
  'curry', 'stew', 'soup', 'salad', 'grain_bowl', 'rice_dish', 'pasta_dish', 'noodle_dish', 'stir_fry', 'wrap',
  'sandwich', 'tacos', 'pizza', 'pie', 'gratin', 'oven_bake', 'roast', 'savory_pancake', 'egg_dish', 'dumplings',
  'plated', 'other',
] as const;
export const SAUCE_FAMILIES = [
  'tomato', 'cream', 'cheese', 'coconut', 'broth', 'soy_based', 'chilli_based', 'peanut', 'yogurt', 'mustard',
  'gravy', 'herb_oil', 'citrus', 'mayonnaise',
] as const;
export const COOKING_METHODS = [
  'pan_fried', 'stir_fried', 'deep_fried', 'baked', 'roasted', 'grilled', 'braised', 'simmered', 'poached',
  'steamed', 'boiled', 'no_cook',
] as const;
export const MEAL_INTENTS = ['comfort', 'indulgent', 'light', 'fuel', 'everyday', 'special_occasion'] as const;
export const NUTRITION_GOALS = ['high_protein', 'lean', 'low_kcal', 'high_fibre'] as const;
export const SAUCE_LEVELS = ['dry', 'coated', 'saucy', 'brothy'] as const;

export type ProteinGroup = (typeof PROTEIN_GROUPS)[number];
export type StarchBase = (typeof STARCH_BASES)[number];
export type DishFamily = (typeof DISH_FAMILIES)[number];
export type SauceFamily = (typeof SAUCE_FAMILIES)[number];
export type CookingMethod = (typeof COOKING_METHODS)[number];
export type MealIntent = (typeof MEAL_INTENTS)[number];
export type NutritionGoal = (typeof NUTRITION_GOALS)[number];

// ---------------------------------------------------------------------------
// Thresholds (per serving). Coarse estimates; see the doc for the reasoning.
// ---------------------------------------------------------------------------

/** A protein group counts from this much protein, or this share of the dish's protein. */
export const PROTEIN_MIN_G = 6;
export const PROTEIN_MIN_SHARE = 0.25;
/** A starch is the dish's base from this many calories of it. */
export const STARCH_MIN_KCAL = 80;
/** Default grams per serving for an ingredient to make the sauce (a trait can say otherwise: sauce:cream@60). */
export const SAUCE_MIN_G: Record<SauceFamily, number> = {
  tomato: 40, cream: 20, cheese: 25, coconut: 40, broth: 80, soy_based: 6, chilli_based: 4, peanut: 8,
  yogurt: 30, mustard: 5, gravy: 4, herb_oil: 10, citrus: 30, mayonnaise: 10,
};
/** Chilli heat points (grams per serving × the ingredient's heat:<n>) at which each level starts. */
export const HEAT_STEPS = [0.3, 1.2, 2.5, 5];
/** A heat ingredient without an amount ("chilli flakes to taste") counts as this many points. */
export const HEAT_UNWEIGHED = 0.5;
/** Spices are lighter than water: a spoon of chilli flakes is about half the weight a spoon of liquid is. */
const DRY_SPOON_G: Record<string, number> = { tsp: 2.5, tbsp: 7.5 };
/** Grams of liquid per serving at which a dish is coated, saucy, brothy. */
export const LIQUID_STEPS = [8, 60, 300];

export const HIGH_PROTEIN_MIN_G = 30;
/** Share of calories from protein for high protein: 25% is about 6 g per 100 kcal. */
export const HIGH_PROTEIN_MIN_SHARE = 0.25;
/**
 * Healthy means a balanced plate rather than a set of macro targets: a protein,
 * a real portion of vegetables and a carb base, and nothing fried, creamy or
 * cheesy. Chicken, rice and broccoli is healthy; a gratin or katsu isn't.
 */
/** About a portion of vegetables per serving (300 g for four counts). */
export const HEALTHY_MIN_VEG_G = 75;
/**
 * Only a loose guard against greasy plates (pork belly, sausages); olive oil on
 * fish and vegetables stays under it. The dish's make-up does the real work.
 */
export const HEALTHY_MAX_FAT_SHARE = 0.5;
const RICH_SAUCES: readonly SauceFamily[] = ['cream', 'cheese', 'mayonnaise'];
const RICH_DISHES: readonly DishFamily[] = ['gratin', 'pizza'];
/** Fresh or frozen produce above this many kcal per 100 g isn't counted as vegetables (avocado, cassava, garlic, dried herbs). */
const VEG_MAX_KCAL_100G = 120;
/** Vegetables from the pantry aisle: tins and jars of vegetables, not sauces or pulses. */
const PANTRY_VEG = new Set(['canned tomatoes', 'passata', 'bamboo shoots', 'corn', 'sauerkraut', 'kimchi', 'water chestnuts']);

/** A vegetable (or fruit) by its catalogue entry: produce that isn't a starch, citrus juice or a rich ingredient, plus tinned vegetables. */
export function isVegetable(e: CatalogEntry | null | undefined): boolean {
  if (!e) return false;
  if (PANTRY_VEG.has(e.name)) return true;
  if (e.default_aisle !== 'produce' && e.default_aisle !== 'frozen') return false;
  if ((e.kcal_100g ?? 0) > VEG_MAX_KCAL_100G) return false;
  return !traitsOf(e).some((t) => t.kind === 'starch' || (t.kind === 'sauce' && t.value === 'citrus'));
}

type HealthyFields = 'nutrition' | 'veg_g' | 'protein_groups' | 'starch_bases' | 'sauce_families'
  | 'dish_families' | 'cooking_methods';

/** A balanced plate (above); false when the ingredients couldn't be read. */
/** A cooking fat (oil, butter, ghee): at least this much fat per 100 g. Cut for the whole pot only (portions.ts). */
export const FAT_MIN_100G = 80;

/** Which part of the plate a catalogue ingredient is: a protein, a starch base, a vegetable, a cooking fat, or the rest. */
export function platePartOf(e: CatalogEntry | null | undefined): PlatePart {
  const traits = traitsOf(e ?? undefined);
  if (traits.some((t) => t.kind === 'protein')) return 'protein';
  if (traits.some((t) => t.kind === 'starch')) return 'starch';
  if ((e?.fat_100g ?? 0) >= FAT_MIN_100G) return 'fat';
  return isVegetable(e) ? 'veg' : 'rest';
}

/**
 * The part each role puts a line in (roles.ts): the main is the protein the
 * plate is fitted to, flavour lines (sauce, aromatics, toppings) stay one
 * serving each like the rest.
 */
export const ROLE_PART: Record<Role, PlatePart> = { main: 'protein', starch: 'starch', veg: 'veg', fat: 'fat', flavour: 'rest' };

/**
 * A line's part of the plate: from its role when the recipe has one (set by a
 * person or the role rules, read against the steps), else guessed from the
 * catalogue (platePartOf). The tomatoes in a stew are flavour, not a side of
 * vegetables; the beans next to the rice are its vegetables, not a second main.
 */
export function linePart(e: CatalogEntry | null | undefined, role?: Role | null): PlatePart {
  return role ? ROLE_PART[role] : platePartOf(e);
}

/** The parts that can lead a part of the dish, in this order: its main, else its starch, else its vegetables. */
export const LEAD_PARTS: readonly PlatePart[] = ['protein', 'starch', 'veg'];

/** A recipe line as servedParts reads it. */
export interface ServedLine {
  quantity: number | null;
  unit: string | null;
  catalog?: CatalogEntry | null;
  role?: Role | null;
  /** Which part of the dish as served it's in (recipe_ingredients.component); null for salt and pepper. */
  component?: number | null;
}

/**
 * Each line's part of the plate as it's served: its own (linePart), except
 * that flavour lines (sauce, spices, raisins, a stew's tomatoes) follow the
 * part of the dish they're in: they take the part of its lead, the first of
 * LEAD_PARTS with a line that can be weighed. The cumin goes with the chicken,
 * the raisins with the couscous, a stew's sauce with its beef. Flavour lines
 * in a part with no lead (a dressing) and lines in no part stay in the rest;
 * cooking fat stays fat (cut for the whole pot). `lead` is the part a line
 * follows, when it follows one.
 */
export function servedParts(lines: ServedLine[]): { part: PlatePart; follows: boolean }[] {
  const own = lines.map((l) => linePart(l.catalog, l.role));
  const weighed = lines.map((l) => !!l.catalog && (gramsOf(l, l.catalog) ?? 0) > 0);
  const leads = new Map<number, PlatePart>();
  for (const k of new Set(lines.map((l) => l.component).filter((c): c is number => c != null))) {
    const lead = LEAD_PARTS.find((p) => lines.some((l, i) => l.component === k && own[i] === p && weighed[i]));
    if (lead) leads.set(k, lead);
  }
  return lines.map((l, i) => {
    const lead = own[i] === 'rest' && l.component != null ? leads.get(l.component) : undefined;
    return lead ? { part: lead, follows: true } : { part: own[i], follows: false };
  });
}

/**
 * Macros and weight per serving by part of the plate; lines that can't be
 * weighed or have no nutrition count nowhere. `dish`: whether the starch is
 * the dish (starchIsDish of its families).
 */
export function plateParts(
  lines: ServedLine[],
  servings: number,
  dish = true,
  whole = false,
): Record<PlatePart, PartMacros> & PlateParts {
  const s = servings > 0 ? servings : 1;
  const zero = (): PartMacros => ({ kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: 0, grams: 0 });
  const parts = { ...Object.fromEntries(PLATE_PARTS.map((p) => [p, zero()])), starch_is_dish: dish } as Record<PlatePart, PartMacros> & PlateParts;
  parts.protein.dairy_g = 0;
  if (whole) parts.whole = true;
  const served = servedParts(lines);
  // The protein's own lines, without what follows it: what portions.ts reads the lean share on.
  const own = { kcal: 0, protein_g: 0 };
  let followed = false;
  lines.forEach((i, n) => {
    const e = i.catalog;
    const g = e ? gramsOf(i, e) : null;
    if (!e || g === null || e.kcal_100g == null) return;
    const { part: partName, follows } = served[n];
    const part = parts[partName];
    const per = g / s / 100;
    if (partName === 'protein' && !follows && traitsOf(e).some((t) => t.kind === 'protein' && t.value === 'dairy')) {
      part.dairy_g = (part.dairy_g ?? 0) + g / s;
    }
    if (partName === 'protein') {
      if (follows) followed = true;
      else {
        own.kcal += e.kcal_100g * per;
        own.protein_g += (e.protein_100g ?? 0) * per;
      }
    }
    part.kcal += e.kcal_100g * per;
    part.protein_g += (e.protein_100g ?? 0) * per;
    part.carbs_g += (e.carbs_100g ?? 0) * per;
    part.fat_g += (e.fat_100g ?? 0) * per;
    part.fiber_g += (e.fiber_100g ?? 0) * per;
    part.grams = (part.grams ?? 0) + g / s;
  });
  for (const p of PLATE_PARTS) {
    for (const k of Object.keys(parts[p]) as (keyof PartMacros)[]) parts[p][k] = Math.round((parts[p][k] ?? 0) * 10) / 10;
  }
  if (followed) {
    const r1 = (x: number) => Math.round(x * 10) / 10;
    parts.protein_own = { kcal: r1(own.kcal), protein_g: r1(own.protein_g) };
  }
  return parts;
}

export function isHealthy(tags: string[], c: Pick<RecipeClassification, HealthyFields> | null | undefined): boolean {
  if (!c || c.veg_g === null || !c.protein_groups || !c.starch_bases) return false;
  // Not the indulgent intent: part of it is plate size, which portions take care of.
  if (tags.some((t) => t.toLowerCase() === 'treat')) return false;
  if (c.cooking_methods.includes('deep_fried') || c.dish_families.some((d) => RICH_DISHES.includes(d))) return false;
  if (c.sauce_families?.some((f) => RICH_SAUCES.includes(f))) return false;
  const { kcal, fat_g: fat } = c.nutrition;
  if (kcal && fat !== null && (fat * 9) / kcal > HEALTHY_MAX_FAT_SHARE) return false;
  // Paneer and halloumi count (a cheese sauce is ruled out above); pulses are both a protein and a base (dal, chilli).
  const protein = c.protein_groups.length > 0;
  const base = c.starch_bases.length > 0 || c.protein_groups.includes('legumes');
  return protein && base && c.veg_g >= HEALTHY_MIN_VEG_G;
}

/** Lean: at most this share of calories from fat, and not a huge plate. */
export const LEAN_MAX_FAT_SHARE = 0.3;
export const LEAN_MAX_KCAL = 700;
export const LOW_KCAL_MAX = 500;
export const HIGH_FIBRE_MIN_G = 8;
export const EVERYDAY_MAX_MIN = 45;
/** Effort, a taste like any other: some people happily spend an hour, others want it done in 20 minutes. */
/** No "easy": most of the library is, so it says nothing. */
export const EFFORT = ['quick', 'long', 'hard', 'short_list', 'long_list'] as const;
export type Effort = (typeof EFFORT)[number];
/** Quick: done in this many minutes or less (the effort feature, the Recipes filter and the quick mood). */
export const QUICK_MAX_MIN = 25;
export const EFFORT_LONG_MIN_MIN = 60;
/** Required lines that aren't staples. */
export const EFFORT_SHORT_LIST_MAX = 6;
export const EFFORT_LONG_LIST_MIN = 13;
/**
 * Hands-on work, 0..3 (effortLevelOf): each measure scores 0 at its first
 * bound and 3 at its second, in a line between; the level reads their mean
 * against EFFORT_CUTS. Active minutes are the prep time (else 40 % of the
 * total), lines are required ones that aren't staples, pots count the oven as
 * one. On the library: a quarter at 0, half at 1, a quarter at 2, lasagnes and
 * filled pasta at 3.
 */
export const EFFORT_SCALE = {
  activeMin: [5, 30],
  lines: [5, 15],
  steps: [4, 9],
  pots: [1, 3],
} as const;
/** Mean score from which the level is 1, 2 and 3. */
export const EFFORT_CUTS = [0.9, 1.5, 2.2] as const;
/** Sauces served with or on the food (a salsa, a glaze, a yogurt sauce) rather than cooked into a braise: a condiment. */
export const CONDIMENT_SAUCES = ['citrus', 'soy_based', 'yogurt', 'chilli_based', 'mustard', 'peanut', 'herb_oil', 'mayonnaise'] as const;
/** Grams per serving from which a seasonal ingredient sets the recipe's season: about a portion of vegetables, so half a pepper in a stew or one tomato in a sauce doesn't. */
export const SEASON_MIN_G = 75;
export const SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const;
export type Season = (typeof SEASONS)[number];
/** The season of a month (1 = January), northern hemisphere: March to May is spring. */
export function seasonOfMonth(month: number): Season {
  return SEASONS[Math.floor(((month + 9) % 12) / 3)];
}

// ---------------------------------------------------------------------------

export interface ClassifyIngredient {
  name: string;
  quantity: number | null;
  unit: string | null;
  optional?: boolean;
  is_staple?: boolean;
  guessed?: boolean;
  catalog?: CatalogEntry;
  /** What the line does in the dish (roles.ts), when stored: decides its part of the plate. */
  role?: Role | null;
  /** Which part of the dish as served it's in (recipe_ingredients.component): flavour lines follow its lead. */
  component?: number | null;
}

export interface ClassifyInput {
  /** Title in every language it has. */
  titles: string[];
  servings: number;
  tags: string[];
  cuisine: string | null;
  /** Steps in every language they have. */
  steps: string[];
  prepMin: number | null;
  cookMin: number | null;
  totalMin: number | null;
  difficulty: Difficulty | null;
  equipment: Equipment | null;
  ingredients: ClassifyIngredient[];
  /** The dish is one unit (a quiche, a lasagne): plates take it whole (recipes.whole). */
  whole?: boolean | null;
}

export interface Nutrition {
  kcal: number | null;
  protein_g: number | null;
  fat_g: number | null;
  carbs_g: number | null;
  fiber_g: number | null;
  estimated: boolean;
}

/**
 * The parts of a plate, scaled separately for each eater (portions.ts): the
 * protein to their protein target, the starch base to their calories, the
 * vegetables never below a full serving; the rest (sauce, fat, aromatics)
 * follows their servings.
 */
export const PLATE_PARTS = ['protein', 'starch', 'veg', 'fat', 'rest'] as const;
export type PlatePart = (typeof PLATE_PARTS)[number];
/** One part's macros per serving. */
export interface PartMacros {
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number;
  /** Its lines' weight as bought, per serving; absent in parts worked out before it was kept. */
  grams?: number;
  /**
   * Protein part only: the weight of its dairy (cheese, yogurt) as bought, per
   * serving. A part with any keeps its 2 servings (portions.ts PROTEIN_MAX_G):
   * 25 g of grated parmesan isn't a chicken breast. Absent in parts worked out before it was kept.
   */
  dairy_g?: number;
}
/** Any part can be absent: none of its lines, or parts worked out before it was kept (fat was once in the rest). */
export type PlateParts = Partial<Record<PlatePart, PartMacros>> & {
  /**
   * When flavour lines follow the protein (a stew's sauce, the spices on a
   * chicken: servedParts), its own lines alone, per serving: they say how lean
   * the protein is (portions.ts).
   */
  protein_own?: { kcal: number; protein_g: number };
  /**
   * The starch is the dish (pasta, noodles, a risotto, a wrap…) rather than
   * served with it (rice with a curry, potatoes with a roast): portions.ts
   * keeps more of it. Absent (parts from before it was kept) reads as the dish.
   */
  starch_is_dish?: boolean;
  /**
   * The dish is made as one unit (a quiche, a lasagne, a pie: recipes.whole):
   * a plate takes a share of all of it, nothing is fitted part by part
   * (portions.ts macrosOf leaves the parts out).
   */
  whole?: boolean;
};

/** Dishes whose starch is the dish itself: a plate keeps most of it (portions.ts STARCH_DISH_MIN). */
export const STARCH_DISHES: readonly DishFamily[] = [
  'pasta_dish', 'noodle_dish', 'rice_dish', 'wrap', 'sandwich', 'tacos', 'pizza', 'pie', 'gratin', 'savory_pancake', 'dumplings',
];
export const starchIsDish = (families: readonly DishFamily[]) => families.some((f) => STARCH_DISHES.includes(f));

export interface RecipeClassification {
  version: number;
  /**
   * The dish without its optional lines (logic/plate.ts rowPlates), stored
   * with the classification so dealing needn't classify it again: null when
   * the recipe has none to leave out, absent in classifications stored before.
   */
  without_optional?: RecipeClassification | null;
  cuisines: string[];
  protein_groups: ProteinGroup[] | null;
  /** The catalogue ingredients those proteins come from ("chicken thigh", "prawns"), by the same rule; null when unreadable. */
  protein_items: string[] | null;
  starch_bases: StarchBase[] | null;
  dish_families: DishFamily[];
  sauce_families: SauceFamily[] | null;
  cooking_methods: CookingMethod[];
  /** 0 none … 4 very hot; null when no ingredient could be read. */
  heat_level: number | null;
  /** An optional line (chilli on the side) makes it hotter. */
  heat_adjustable: boolean;
  /** 0 dry, 1 coated, 2 saucy, 3 brothy. */
  sauce_level: number | null;
  /**
   * Seasons it's a dish of: its own season tags when it has any, else the
   * seasons its main seasonal ingredients share; all four when none is
   * seasonal; null when no ingredient could be read.
   */
  seasons: Season[] | null;
  /** Per serving. */
  nutrition: Nutrition;
  /** Grams of vegetables per serving (isVegetable), optional lines left out; null when no ingredient could be read. */
  veg_g: number | null;
  /** Macros per serving by part of the plate (plateParts), every line like nutrition; null when no ingredient could be read. */
  parts: PlateParts | null;
  nutrition_goals: NutritionGoal[];
  meal_intents: MealIntent[];
  /** What it tastes like beyond its plate (flavours.ts); null when no ingredient could be read. */
  flavours: Flavour[] | null;
  /** Families of ingredient it leans on: mushrooms, cheese… (flavours.ts); null when unreadable. */
  ingredient_families: IngredientFamily[] | null;
  /** How much work it is: quick or long, easy or hard, a short or long list (EFFORT_*). */
  effort: Effort[];
  /** Hands-on work, 0 (almost none) to 3 (EFFORT_SCALE); null when there's nothing to read it from. */
  effort_level?: number | null;
  /** It comes with a condiment (CONDIMENT_SAUCES on a dish that isn't saucy or brothy). */
  condiment?: boolean;
  /** Fields set from the recipe's own tags or cuisine rather than worked out. */
  sourced: string[];
}

// ---------------------------------------------------------------------------
// Text matching
// ---------------------------------------------------------------------------

/** Lowercase, no accents, punctuation as spaces, padded: " poulet roti ". */
export function textKey(s: string): string {
  return ` ${foldKey(s)} `;
}

/** Words or phrases; a trailing * matches any ending ("brais*": braise, braised, braiser). */
function matcher(words: string[]): RegExp {
  const parts = words.map((w) => {
    const star = w.endsWith('*');
    const key = textKey(star ? w.slice(0, -1) : w).trim().replace(/ /g, ' +');
    return star ? `${key}[a-z]*` : key;
  });
  return new RegExp(` (?:${parts.join('|')}) `);
}

const has = (text: string, re: RegExp) => re.test(text);

// Dish families from titles (EN/FR/IT and the dishes the library cooks).
const DISH_WORDS: [DishFamily, RegExp][] = ([
  ['curry', ['curry*', 'korma', 'tikka', 'masala', 'vindaloo', 'dhal', 'daal', 'tarka dal', 'dal tadka', 'masoor dal', 'chana dal', 'rendang', 'massaman']],
  ['soup', ['soup*', 'soupe*', 'veloute*', 'potage*', 'zuppa', 'minestron*', 'ramen', 'pho', 'chowder', 'bisque',
    'gazpacho', 'laksa', 'broth', 'bouillon', 'brodo']],
  ['stew', ['stew*', 'ragout*', 'daube', 'bourguignon*', 'mijote*', 'blanquette', 'navarin', 'tajine', 'tagine',
    'goulash', 'stufato', 'spezzatino', 'chili con carne', 'chilli con carne', 'cassoulet', 'cacciator*',
    'casserole', 'fricassee', 'carbonnade', 'potee', 'pot au feu', 'osso buco', 'jjigae', 'jjim', 'adobo',
    'brasato', 'estouffade', 'basquaise', 'stifado']],
  ['salad', ['salad*', 'salade*', 'insalat*', 'slaw', 'taboule', 'tabbouleh', 'larb', 'niçoise']],
  ['grain_bowl', ['bowl*', 'poke', 'bibimbap', 'buddha']],
  ['rice_dish', ['risott*', 'paella', 'fried rice', 'riz cantonais', 'riz saute', 'biryani', 'pilaf', 'pilau',
    'jambalaya', 'nasi goreng', 'arroz', 'donburi', 'congee', 'kedgeree']],
  ['pasta_dish', ['pasta', 'spaghett*', 'penne', 'linguin*', 'tagliatell*', 'lasagn*', 'carbonara', 'orecchiette',
    'rigatoni', 'fusilli', 'macaroni', 'pates', 'farfalle', 'pappardell*', 'gnocchi', 'ravioli', 'tortellini',
    'cannelloni', 'bucatini', 'amatriciana', 'cacio e pepe', 'mac and cheese', 'trofie', 'paccheri']],
  ['noodle_dish', ['noodle*', 'nouille*', 'pad thai', 'udon', 'soba', 'lo mein', 'chow mein', 'japchae',
    'vermicell*', 'mie goreng', 'pancit', 'yakisoba']],
  ['stir_fry', ['stir fr*', 'wok', 'saute au wok']],
  ['wrap', ['wrap*', 'burrito*', 'shawarma', 'kebab*', 'gyro*', 'durum']],
  ['sandwich', ['sandwich*', 'burger*', 'croque*', 'panini', 'banh mi', 'bagel*', 'toastie*', 'slider*']],
  ['tacos', ['taco*', 'fajita*', 'quesadilla*', 'enchilada*', 'tostada*']],
  ['pizza', ['pizza', 'pizzas', 'pizze', 'calzone', 'khachapuri', 'pide', 'lahmacun', 'flammekueche', 'tarte flambee', 'focaccia', 'pissaladiere']],
  ['pie', ['pie', 'pies', 'tourte*', 'quiche*', 'tart', 'tarte', 'tartes', 'parmentier', 'pastilla', 'empanada*']],
  ['gratin', ['gratin*', 'tartiflette', 'croziflette', 'parmigiana', 'moussaka', 'lasagn*', 'bake', 'pasta bake',
    'parmentier']],
  ['oven_bake', ['traybake*', 'tray bake*', 'sheet pan', 'one tray']], // not "au four" alone: a fish au four is plated
  ['roast', ['roast chicken', 'roasted chicken', 'roast beef', 'roast pork', 'roast lamb', 'roast turkey', 'sunday roast',
    'roti de', 'poulet roti', 'arrosto di', 'rotisserie']],
  ['savory_pancake', ['pancake*', 'galette*', 'crepe*', 'okonomiyaki', 'jeon', 'pajeon', 'buchimgae', 'socca',
    'farinata', 'dosa']],
  ['egg_dish', ['omelet*', 'omelette*', 'frittata', 'shakshuka', 'oeufs', 'eggs', 'uova', 'tortilla espanola', 'menemen']],
  ['dumplings', ['dumpling*', 'gyoza', 'wonton*', 'dim sum', 'momo*', 'mandu', 'pierogi', 'bao']],
] as [DishFamily, string[]][]).map(([f, w]) => [f, matcher(w)]);
const PASTA_TITLE = DISH_WORDS.find(([f]) => f === 'pasta_dish')![1];

// Cooking methods from steps. Specific ones first: "stir-fry" and "deep-fry" are not pan-frying.
const METHOD_WORDS: [CookingMethod, RegExp][] = ([
  ['deep_fried', ['deep fr*', 'friteuse', 'bain de friture', 'huile de friture', 'frittura', 'deep fat']],
  ['stir_fried', ['stir fr*', 'wok', 'saute au wok', 'sautez au wok']],
  ['pan_fried', ['fry', 'frying', 'fried', 'pan fr*', 'sear*', 'saute*', 'poele*', 'poeler', 'saisi*',
    'faire revenir', 'faites revenir', 'revenir', 'padella', 'rosola*', 'soffrigg*', 'frigg*', 'brown the', 'brown on']],
  ['roasted', ['roast*', 'rotir', 'rotissez', 'faire rotir', 'arrost*']],
  ['baked', ['bake*', 'baking', 'enfourn*', 'au four', 'le four', 'du four', 'in forno', 'al forno', 'forno', 'oven']],
  ['grilled', ['grill', 'grills', 'grilled', 'grilling', 'grill pan', 'barbecue', 'bbq', 'plancha', 'grigli*', 'broil*', 'char grill*', 'chargrill*']],
  ['braised', ['brais*', 'brasa*', 'a l etouffee']],
  ['simmered', ['simmer*', 'mijot*', 'fremir', 'fremiss*', 'sobboll*', 'fuoco lento', 'feu doux', 'stew*']],
  ['poached', ['poach*', 'poch*', 'in camicia', 'affogat*']],
  ['steamed', ['steam*', 'vapeur', 'vapore']],
  ['boiled', ['boil*', 'bouillir', 'bouillante*', 'ebullition', 'bolli*', 'bollente', 'salted water', 'eau salee',
    'acqua salata']],
] as [CookingMethod, string[]][]).map(([m, w]) => [m, matcher(w)]);
const AIR_AND_PANS = / (?:deep (?:frying |fry )?(?:pan|pans|skillet|skillets)|friteuse a air|friteuse sans huile|air fr[a-z]*)(?= )/g;
const HEAT_METHODS = new Set<CookingMethod>(COOKING_METHODS.filter((m) => m !== 'no_cook'));

/** Tags that already name something classified: the tag is sourced, the classification follows it. */
const TAG_DISH: Record<string, DishFamily> = {
  curry: 'curry', stew: 'stew', soup: 'soup', salad: 'salad', bowl: 'grain_bowl', risotto: 'rice_dish',
  'stir-fry': 'stir_fry', wrap: 'wrap', sandwich: 'sandwich', burger: 'sandwich', pizza: 'pizza', tart: 'pie',
  gratin: 'gratin',
};
const TAG_METHOD: Record<string, CookingMethod> = { grill: 'grilled', oven: 'baked', 'no-cook': 'no_cook' };
const TAG_INTENT: Record<string, MealIntent> = {
  comfort: 'comfort', treat: 'indulgent', light: 'light', fancy: 'special_occasion',
};

/** Cuisine tags and the broader cuisines they belong to, so "goan" and "indian" share a signal. */
export const CUISINE_PARENTS: Record<string, string[]> = {
  goan: ['indian', 'asian'], indian: ['asian'], chinese: ['asian'], japanese: ['asian'], korean: ['asian'],
  thai: ['asian'], vietnamese: ['asian'], indonesian: ['asian'], filipino: ['asian'], malaysian: ['asian'],
  taiwanese: ['asian'], italian: ['mediterranean'], greek: ['mediterranean'], spanish: ['mediterranean'],
  portuguese: ['mediterranean'], lebanese: ['middle eastern', 'mediterranean'], turkish: ['middle eastern', 'mediterranean'],
  moroccan: ['north african'], 'north african': ['african'], ethiopian: ['african'], senegalese: ['african'],
  persian: ['middle eastern'], creole: ['american'],
};

// ---------------------------------------------------------------------------

interface Trait { kind: string; value: string; amount: number | null }

/** "sauce:cream@60" -> { kind: sauce, value: cream, amount: 60 }; "heat:1.5" -> amount 1.5; "liquid". */
export function parseTrait(t: string): Trait {
  const [kind, rest = ''] = t.split(':');
  const [value, at] = rest.split('@');
  if (kind === 'heat') return { kind, value: '', amount: Number(value) || 0 };
  return { kind, value, amount: at ? Number(at) : null };
}

export const traitsOf = (e?: CatalogEntry) => (e?.traits ?? []).map(parseTrait);

function level(points: number, steps: number[]): number {
  let l = 0;
  for (const s of steps) if (points >= s) l += 1;
  return l;
}

const ordered = <T extends string>(vocab: readonly T[], set: Set<T>): T[] => vocab.filter((v) => set.has(v));

export function classifyRecipe(input: ClassifyInput): RecipeClassification {
  const servings = input.servings > 0 ? input.servings : 1;
  const tags = input.tags.map((t) => t.toLowerCase());
  const sourced = new Set<string>();
  const known = input.ingredients.filter((i) => i.catalog);
  const readable = known.length > 0;
  const required = input.ingredients.filter((i) => !i.optional);
  const perServing = (i: ClassifyIngredient) => {
    const g = gramsOf(i, i.catalog);
    return g === null ? null : g / servings;
  };

  // Nutrition: every line, like the recipe's stored macros.
  const m = estimateMacros(input.ingredients.map((i) => ({
    ...i, raw_text: '', aisle: 'other', is_staple: !!i.is_staple, catalog: i.catalog,
  }) as NormalisedIngredient & { guessed?: boolean }), servings);
  const nutrition: Nutrition = {
    kcal: m.kcalPerServing, protein_g: m.proteinGPerServing, fat_g: m.fatGPerServing,
    carbs_g: m.carbsGPerServing, fiber_g: m.fiberGPerServing, estimated: m.estimated,
  };

  // What the dish is made of: required lines only (a garnish doesn't make it a dairy dish).
  const proteinBy = new Map<ProteinGroup, number>();
  const proteinItems = new Map<string, number>();
  const starchKcal = new Map<StarchBase, number>();
  const sauceGrams = new Map<SauceFamily, { grams: number; min: number }>();
  let heat = 0;
  let optionalHeat = 0;
  let liquid = 0;
  let totalProtein = 0;
  for (const i of input.ingredients) {
    const dry = i.catalog?.default_aisle === 'spices' && i.quantity !== null && i.unit ? DRY_SPOON_G[i.unit] : undefined;
    const g = dry ? (i.quantity! * dry) / servings : perServing(i);
    for (const t of traitsOf(i.catalog)) {
      if (t.kind !== 'heat') continue;
      const points = g === null ? HEAT_UNWEIGHED : g * (t.amount ?? 0);
      if (i.optional) optionalHeat += points;
      else heat += points;
    }
  }
  for (const i of required) {
    const g = perServing(i);
    if (g === null || !i.catalog) continue;
    const protein = ((i.catalog.protein_100g ?? 0) * g) / 100;
    totalProtein += protein;
    for (const t of traitsOf(i.catalog)) {
      if (t.kind === 'protein') {
        const p = t.value as ProteinGroup;
        proteinBy.set(p, (proteinBy.get(p) ?? 0) + protein);
        proteinItems.set(i.catalog.name, (proteinItems.get(i.catalog.name) ?? 0) + protein);
      } else if (t.kind === 'starch') {
        const s = t.value as StarchBase;
        starchKcal.set(s, (starchKcal.get(s) ?? 0) + ((i.catalog.kcal_100g ?? 0) * g) / 100);
      } else if (t.kind === 'sauce') {
        const f = t.value as SauceFamily;
        const prev = sauceGrams.get(f);
        const min = Math.min(prev?.min ?? Infinity, t.amount ?? SAUCE_MIN_G[f] ?? 20);
        sauceGrams.set(f, { grams: (prev?.grams ?? 0) + g, min });
      } else if (t.kind === 'liquid') liquid += g;
    }
  }
  const proteins = new Set<ProteinGroup>();
  for (const [p, grams] of proteinBy) {
    if (grams >= PROTEIN_MIN_G || (totalProtein > 0 && grams / totalProtein >= PROTEIN_MIN_SHARE)) proteins.add(p);
  }
  const items = [...proteinItems]
    .filter(([, grams]) => grams >= PROTEIN_MIN_G || (totalProtein > 0 && grams / totalProtein >= PROTEIN_MIN_SHARE))
    .sort((a, b) => b[1] - a[1]).map(([name]) => name);
  const starches = new Set<StarchBase>();
  for (const [s, kcal] of starchKcal) if (kcal >= STARCH_MIN_KCAL) starches.add(s);
  // Fresh pasta: a pasta dish by its title with no starch on the list is made
  // from flour (lasagne verdi, tagliatelle from scratch); enough of it is the
  // dough. Flour elsewhere thickens or coats and isn't a base.
  if (starchKcal.size === 0 && readable && has(textKey(input.titles.join(' . ')), PASTA_TITLE)) {
    let flourKcal = 0;
    for (const i of required) {
      const g = perServing(i);
      if (g !== null && i.catalog?.name === 'flour') flourKcal += ((i.catalog.kcal_100g ?? 0) * g) / 100;
    }
    if (flourKcal >= STARCH_MIN_KCAL) starches.add('pasta');
  }
  const sauces = new Set<SauceFamily>();
  for (const [f, { grams, min }] of sauceGrams) if (grams >= min) sauces.add(f);

  // How it's cooked: steps, then tags and equipment.
  // Measures as written, not as tokens (measures.ts): "200 °C", not "[[200 °C]]".
  const steps = textKey(untokenise(input.steps.join(' . ')));
  const methods = new Set<CookingMethod>();
  // A deep frying pan and an air fryer (une friteuse à air) are not deep-frying.
  let rest = steps.replace(AIR_AND_PANS, ' ');
  for (const [method, re] of METHOD_WORDS) {
    if (has(rest, re)) {
      methods.add(method);
      // "stir-fry" shouldn't also read as pan-frying: drop the words once used.
      if (method === 'deep_fried' || method === 'stir_fried') rest = rest.replace(new RegExp(re.source, 'g'), ' ');
    }
  }
  for (const t of tags) if (TAG_METHOD[t]) { methods.add(TAG_METHOD[t]); sourced.add('cooking_methods'); }
  if (input.equipment?.oven && !methods.has('roasted')) methods.add('baked');
  if (methods.has('roasted')) methods.delete('baked');
  if ([...methods].some((x) => HEAT_METHODS.has(x))) methods.delete('no_cook');
  else if (input.cookMin === 0) methods.add('no_cook');

  // Dish family: tags, then title words, then what's on the plate.
  const families = new Set<DishFamily>();
  for (const t of tags) if (TAG_DISH[t]) { families.add(TAG_DISH[t]); sourced.add('dish_families'); }
  const title = textKey(input.titles.join(' . '));
  for (const [family, re] of DISH_WORDS) if (has(title, re)) families.add(family);
  if (families.has('pizza')) families.delete('pie'); // "tarte flambée"
  if (families.has('egg_dish') && families.size > 1 && !/omelet|frittata|shakshuka/.test(title)) families.delete('egg_dish');
  if (families.size === 0 && readable) {
    if (starches.has('pasta')) families.add('pasta_dish');
    else if (starches.has('noodles')) families.add('noodle_dish');
    else if (methods.has('stir_fried') && !['steamed', 'baked', 'roasted', 'grilled', 'braised'].some((x) => methods.has(x as CookingMethod))) {
      families.add('stir_fry');
    }
    else if (liquid >= LIQUID_STEPS[2]) families.add('soup');
    else if (proteins.size > 0) families.add('plated');
  }
  if (families.size === 0) families.add('other');

  // Sauce level from liquids; soups are brothy, a named sauce coats at least.
  let sauceLevel: number | null = readable ? level(liquid, LIQUID_STEPS) : null;
  if (sauceLevel !== null) {
    if (families.has('soup')) sauceLevel = 3;
    // Liquid that bakes into a dish (béchamel, a braise in the oven) doesn't make it brothy.
    else if (sauceLevel === 3 && (methods.has('baked') || methods.has('roasted'))) sauceLevel = 2;
    else if (sauceLevel === 0 && sauces.size > 0) sauceLevel = 1;
  }

  let heatLevel: number | null = readable ? level(heat, HEAT_STEPS) : null;
  if (tags.includes('spicy')) { heatLevel = Math.max(heatLevel ?? 0, 2); sourced.add('heat_level'); }

  // Nutrition goals: only what the numbers show.
  const goals = new Set<NutritionGoal>();
  const { kcal, protein_g: protein, fat_g: fat, fiber_g: fiber } = nutrition;
  const fatShare = kcal && fat !== null ? (fat * 9) / kcal : null;
  if (kcal && protein !== null && protein >= HIGH_PROTEIN_MIN_G && (protein * 4) / kcal >= HIGH_PROTEIN_MIN_SHARE) {
    goals.add('high_protein');
  }
  if (kcal && fatShare !== null && fatShare <= LEAN_MAX_FAT_SHARE && kcal <= LEAN_MAX_KCAL) goals.add('lean');
  if (kcal && kcal <= LOW_KCAL_MAX) goals.add('low_kcal');
  if (fiber !== null && fiber >= HIGH_FIBRE_MIN_G) goals.add('high_fibre');

  // What it's for: the recipe's own mood tags, then rules.
  const intents = new Set<MealIntent>();
  for (const t of tags) if (TAG_INTENT[t]) { intents.add(TAG_INTENT[t]); sourced.add('meal_intents'); }
  const comfortFamily = ['stew', 'curry', 'soup', 'gratin', 'pie', 'roast'].some((f) => families.has(f as DishFamily));
  const richSauce = ['cream', 'cheese', 'gravy'].some((s) => sauces.has(s as SauceFamily));
  if (comfortFamily || (starches.size > 0 && (richSauce || ((sauceLevel ?? 0) >= 2 && (kcal ?? 0) >= 550)))) {
    intents.add('comfort');
  }
  if (methods.has('deep_fried') || (kcal ?? 0) >= 900 || ((fatShare ?? 0) >= 0.45 && (kcal ?? 0) >= 700)) {
    intents.add('indulgent');
  }
  if (!intents.has('indulgent') && kcal && ((kcal <= LOW_KCAL_MAX && fatShare !== null && fatShare <= 0.35)
    || (families.has('salad') && kcal <= 600))) {
    intents.add('light');
  }
  if (goals.has('high_protein') && goals.has('lean')) intents.add('fuel');
  const exotic = input.ingredients.some((i) => i.catalog?.exotic);
  if (input.totalMin !== null && input.totalMin <= EVERYDAY_MAX_MIN && input.difficulty !== 'hard' && !exotic) {
    intents.add('everyday');
  }
  if (input.difficulty === 'hard') intents.add('special_occasion');

  const cuisines = new Set<string>();
  const ownCuisine = input.cuisine?.toLowerCase().trim();
  for (const c of [ownCuisine, ...tags.filter((t) => t in CUISINE_PARENTS)]) {
    if (!c) continue;
    cuisines.add(c);
    for (const p of CUISINE_PARENTS[c] ?? []) cuisines.add(p);
  }
  if (cuisines.size) sourced.add('cuisines');

  const { flavours, families: ingredientFamilies } = flavoursOf(required.flatMap((i) => (i.catalog
    ? [{ name: i.catalog.name, grams: perServing(i) }]
    : [])));
  const effort = new Set<Effort>();
  const minutes = input.totalMin ?? (input.prepMin !== null || input.cookMin !== null ? (input.prepMin ?? 0) + (input.cookMin ?? 0) : null);
  if (minutes !== null && minutes > 0 && minutes <= QUICK_MAX_MIN) effort.add('quick');
  if (minutes !== null && minutes >= EFFORT_LONG_MIN_MIN) effort.add('long');
  if (input.difficulty === 'hard') effort.add('hard');
  const lines = required.filter((i) => !(i.is_staple || i.catalog?.is_staple)).length;
  if (input.ingredients.length && lines <= EFFORT_SHORT_LIST_MAX) effort.add('short_list');
  if (lines >= EFFORT_LONG_LIST_MIN) effort.add('long_list');
  const effortLevel = effortLevelOf({
    activeMin: input.prepMin ?? (minutes !== null ? Math.round(0.4 * minutes) : null),
    lines: input.ingredients.length ? lines : null,
    steps: stepCount(input),
    pots: input.equipment ? input.equipment.pots + (input.equipment.oven ? 1 : 0) : null,
    hard: input.difficulty === 'hard',
  });
  const condiment = readable && (sauceLevel ?? 0) <= 1 && CONDIMENT_SAUCES.some((x) => sauces.has(x as SauceFamily));

  return {
    version: CLASSIFICATION_VERSION,
    cuisines: [...cuisines],
    protein_groups: readable ? ordered(PROTEIN_GROUPS, proteins) : null,
    protein_items: readable ? items : null,
    starch_bases: readable ? ordered(STARCH_BASES, starches) : null,
    dish_families: ordered(DISH_FAMILIES, families),
    sauce_families: readable ? ordered(SAUCE_FAMILIES, sauces) : null,
    cooking_methods: ordered(COOKING_METHODS, methods),
    heat_level: heatLevel,
    heat_adjustable: optionalHeat >= HEAT_STEPS[0],
    sauce_level: sauceLevel,
    seasons: tags.some((t) => (SEASONS as readonly string[]).includes(t))
      ? SEASONS.filter((x) => tags.includes(x))
      : readable ? recipeSeasons(required, perServing) : null,
    nutrition,
    veg_g: readable ? Math.round(required.filter((i) => isVegetable(i.catalog)).reduce((sum, i) => sum + (perServing(i) ?? 0), 0)) : null,
    parts: readable ? plateParts(input.ingredients, servings, starchIsDish([...families]), !!input.whole) : null,
    nutrition_goals: ordered(NUTRITION_GOALS, goals),
    meal_intents: ordered(MEAL_INTENTS, intents),
    flavours: readable ? flavours : null,
    ingredient_families: readable ? ingredientFamilies : null,
    effort: ordered(EFFORT, effort),
    effort_level: effortLevel,
    condiment,
    sourced: [...sourced].sort(),
  };
}

/** Steps in one language: the input carries every language's, one after the other. */
function stepCount(input: { steps: string[]; titles: string[] }): number | null {
  if (!input.steps.length) return null;
  return Math.round(input.steps.length / Math.max(1, input.titles.length));
}

/** Hands-on work, 0..3, from what's known (EFFORT_SCALE); a hard recipe is 3. Null when nothing is. */
export function effortLevelOf(x: { activeMin: number | null; lines: number | null; steps: number | null; pots: number | null; hard?: boolean }): number | null {
  if (x.hard) return 3;
  const score = (v: number | null, [lo, hi]: readonly [number, number]) =>
    (v === null ? null : Math.max(0, Math.min(3, (3 * (v - lo)) / (hi - lo))));
  const scores = [
    score(x.activeMin, EFFORT_SCALE.activeMin), score(x.lines, EFFORT_SCALE.lines),
    score(x.steps, EFFORT_SCALE.steps), score(x.pots, EFFORT_SCALE.pots),
  ].filter((v): v is number => v !== null);
  if (!scores.length) return null;
  const mean = scores.reduce((a, b) => a + b, 0) / scores.length;
  return EFFORT_CUTS.filter((c) => mean >= c).length;
}

// ---------------------------------------------------------------------------
// Season
// ---------------------------------------------------------------------------

/**
 * When a dish is in season: the seasons its seasonal main ingredients (from
 * SEASON_MIN_G a serving) share. Ingredients that clash (asparagus with
 * pumpkin) leave the heaviest one to decide. No seasonal ingredient: all year.
 */
function recipeSeasons(lines: ClassifyIngredient[], perServing: (i: ClassifyIngredient) => number | null): Season[] {
  const seasonal = lines
    .map((i) => ({ seasons: (i.catalog?.seasons ?? []).filter((x): x is Season => (SEASONS as readonly string[]).includes(x)), g: perServing(i) ?? 0 }))
    .filter((x) => x.seasons.length > 0 && x.g >= SEASON_MIN_G)
    .sort((a, b) => b.g - a.g);
  if (!seasonal.length) return [...SEASONS];
  const shared = seasonal.reduce<Season[]>((acc, x) => acc.filter((v) => x.seasons.includes(v)), [...SEASONS]);
  return shared.length ? shared : SEASONS.filter((v) => seasonal[0].seasons.includes(v));
}

// ---------------------------------------------------------------------------
// From a database row
// ---------------------------------------------------------------------------

export interface ClassifiableRow {
  title: string;
  servings: number;
  tags: string[] | null;
  cuisine?: string | null;
  steps?: unknown;
  prep_min?: number | null;
  cook_min?: number | null;
  total_min?: number | null;
  difficulty?: Difficulty | null;
  equipment?: Equipment | null;
  translations?: unknown;
  /** Stored by deal-deck (recipes.classification), with the catalogue version it was worked out with. */
  classification?: unknown;
  classified_with?: string | null;
  /** Made as one unit (recipes.whole); null when nobody has said. */
  whole?: boolean | null;
  recipe_ingredients: {
    name: string; quantity?: number | null; unit?: string | null; optional?: boolean | null;
    is_staple?: boolean | null; guessed?: boolean | null; role?: Role | null; component?: number | null;
  }[];
}

/**
 * The columns classifyRow reads, for a select(), with `extraIngredientColumns`
 * added to the recipe_ingredients embed: `recipes.select(\`id, ${classifyColumns('product_id')}\`)`.
 */
export function classifyColumns(extraIngredientColumns = '', { text = true }: { text?: boolean } = {}): string {
  const lines = ['name', 'quantity', 'unit', 'optional', 'is_staple', 'guessed', 'role', 'component', ...extraIngredientColumns.split(',').map((c) => c.trim())]
    .filter((c, i, all) => c && all.indexOf(c) === i);
  // text: false leaves out the steps and translations, the bulk of a row, for
  // rows whose stored classification is enough (TEXT_COLUMNS fetches them later).
  return `title, servings, tags, cuisine, ${text ? 'steps, ' : ''}prep_min, cook_min, total_min, difficulty, `
    + `equipment, whole, ${text ? 'translations, ' : ''}classification, classified_with, recipe_ingredients(${lines.join(', ')})`;
}
/** What classifyColumns(…, { text: false }) leaves out. */
export const TEXT_COLUMNS = 'steps, translations';
/** classifyColumns() with nothing added. */
export const CLASSIFY_COLUMNS = classifyColumns();

/** Whether a recipe has optional lines to leave out, and lines left when they are. */
export function hasOptionalPart(row: Pick<ClassifiableRow, 'recipe_ingredients'>): boolean {
  const required = row.recipe_ingredients.filter((i) => !i.optional).length;
  return required < row.recipe_ingredients.length && required > 0;
}

/**
 * The stored classification, when it is fresh and complete: it holds the dish
 * without its optional lines too, so nothing about the recipe needs its text.
 */
export function completeClassification(row: Pick<ClassifiableRow, 'classification' | 'classified_with' | 'recipe_ingredients'>, catalog: Catalog): RecipeClassification | null {
  const c = storedClassification(row, catalog);
  return c && (c.without_optional !== undefined || !hasOptionalPart(row)) ? c : null;
}

/** A classification to store: the recipe's, with the dish without its optional lines. */
export function classifyForStore(row: ClassifiableRow, catalog: Catalog): RecipeClassification {
  const full = { ...classifyRow({ ...row, classification: null, classified_with: null }, catalog) };
  full.without_optional = hasOptionalPart(row)
    ? classifyRow({ ...row, recipe_ingredients: row.recipe_ingredients.filter((i) => !i.optional), classification: null, classified_with: null }, catalog)
    : null;
  return full;
}

/** The recipe's stored classification, when it was worked out with this catalogue and these rules. */
export function storedClassification(row: Pick<ClassifiableRow, 'classification' | 'classified_with'>, catalog: Catalog): RecipeClassification | null {
  const c = row.classification as RecipeClassification | null | undefined;
  return c && c.version === CLASSIFICATION_VERSION && catalog.version && row.classified_with === catalog.version ? c : null;
}

/** A recipe row as stored (lines named by catalogue ingredient), classified against the catalogue. */
export function classifyRow(row: ClassifiableRow, catalog: Catalog): RecipeClassification {
  const stored = storedClassification(row, catalog);
  if (stored) return stored;
  const tr = (row.translations && typeof row.translations === 'object' ? row.translations : {}) as
    Record<string, { title?: string; steps?: string[] }>;
  const strings = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);
  return classifyRecipe({
    titles: [row.title, ...Object.values(tr).map((t) => t?.title ?? '')].filter(Boolean),
    servings: row.servings,
    tags: row.tags ?? [],
    cuisine: row.cuisine ?? null,
    steps: [...strings(row.steps), ...Object.values(tr).flatMap((t) => strings(t?.steps))],
    prepMin: row.prep_min ?? null,
    cookMin: row.cook_min ?? null,
    totalMin: row.total_min ?? null,
    difficulty: row.difficulty ?? null,
    equipment: row.equipment ?? null,
    whole: row.whole ?? null,
    ingredients: row.recipe_ingredients.map((i) => ({
      name: i.name, quantity: i.quantity ?? null, unit: i.unit ?? null, optional: !!i.optional,
      is_staple: !!i.is_staple, guessed: !!i.guessed, catalog: catalog.find(i.name), role: i.role ?? null,
      component: i.component ?? null,
    })),
  });
}

// ---------------------------------------------------------------------------
// As learning features
// ---------------------------------------------------------------------------

/**
 * Features for preference learning, namespaced so the same word means one
 * thing ("sauce:coconut" is not the ingredient "coconut milk"). Heat is
 * cumulative ("heat:2+" for anything at least medium) so a liking for spicy
 * food is one feature, not five unrelated ones. Cuisines are there twice: as
 * plain names, like the cuisine tags they come from (what the v1 profile and
 * accepted patterns read), and as cuisine:<name>, which style.ts learns on
 * with a weight of its own. The main protein items are cut:<ingredient>
 * (chicken thigh, not just poultry). Season is left out: when a dish is
 * cooked says nothing about whether someone likes it.
 */
export function classificationFeatures(c: RecipeClassification): string[] {
  const out = [
    ...c.cuisines,
    ...(c.protein_groups ?? []).map((v) => `protein:${v}`),
    ...(c.starch_bases ?? []).map((v) => `starch:${v}`),
    ...c.dish_families.filter((v) => v !== 'other').map((v) => `dish:${v}`),
    ...(c.sauce_families ?? []).map((v) => `sauce:${v}`),
    ...c.cooking_methods.map((v) => `method:${v}`),
    ...c.nutrition_goals.map((v) => `goal:${v}`),
    ...c.meal_intents.map((v) => `intent:${v}`),
    ...c.cuisines.map((v) => `cuisine:${v}`),
    ...(c.protein_items ?? []).map((v) => `cut:${v}`),
    ...(c.flavours ?? []).map((v) => `flavour:${v}`),
    ...(c.ingredient_families ?? []).map((v) => `family:${v}`),
    ...(c.effort ?? []).map((v) => `effort:${v}`),
  ];
  if (c.heat_level !== null) {
    if (c.heat_level === 0) out.push('heat:0');
    for (let l = 1; l <= c.heat_level; l++) out.push(`heat:${l}+`);
  }
  if (c.sauce_level !== null) out.push(`texture:${SAUCE_LEVELS[c.sauce_level]}`);
  // Graded like heat: "work:1+" is on every dish with some work, so liking little work generalises.
  if (c.effort_level != null) {
    if (c.effort_level === 0) out.push('work:0');
    for (let l = 1; l <= c.effort_level; l++) out.push(`work:${l}+`);
  }
  if (c.condiment) out.push('sauce:condiment');
  return out;
}

/** Tags that name a classified feature, as that feature: learning on "curry" and "dish:curry" is one signal. */
const TAG_FEATURE: Record<string, string> = {
  ...Object.fromEntries(Object.entries(TAG_DISH).map(([t, f]) => [t, `dish:${f}`])),
  ...Object.fromEntries(Object.entries(TAG_METHOD).map(([t, m]) => [t, `method:${m}`])),
  ...Object.fromEntries(Object.entries(TAG_INTENT).map(([t, i]) => [t, `intent:${i}`])),
  spicy: 'heat:2+',
  'high protein': 'goal:high_protein',
};

/** A feature as learning stores it now: legacy tag patterns ("curry") read as "dish:curry". */
export function canonicalFeature(f: string): string {
  const k = f.toLowerCase();
  return TAG_FEATURE[k] ?? k;
}

/** Whether a feature value is a classification feature (namespaced), not a tag or ingredient. */
export function isClassFeature(f: string): boolean {
  return /^(protein|starch|dish|sauce|method|goal|intent|heat|texture):/.test(f);
}
