// Ingredient lines -> quantity + unit + name, matched to the catalogue for
// aisle grouping, staple detection, list merging and macro estimates.
// Handles common English, French and Italian recipe phrasing.

import { gramsPerCup, gramsPerPinch, gramsPerTsp } from './density.ts';
import { foldKey } from './text.ts';

export type Aisle =
  | 'produce' | 'meat_fish' | 'dairy_eggs' | 'bakery' | 'pantry' | 'spices'
  | 'frozen' | 'drinks' | 'hygiene' | 'household' | 'other';

export interface CatalogEntry {
  name: string;
  name_fr?: string | null;
  name_it?: string | null;
  aliases?: string[] | null;
  default_aisle: Aisle;
  /** Nearly every kitchen has it (salt, pepper, oils...): never proposed for the list unless the household says otherwise. */
  is_staple: boolean;
  /** Used without an amount (spices, herbs, sauces, stock...): leaves macros unchanged rather than unknown. */
  seasoning?: boolean;
  kcal_100g?: number | null;
  protein_100g?: number | null;
  fat_100g?: number | null;
  carbs_100g?: number | null;
  fiber_100g?: number | null;
  /** Reference only: not counted in estimateMacros, the healthy rule or the classification. */
  sodium_mg_100g?: number | null;
  sat_fat_100g?: number | null;
  /** Reference price, € per kg as sold (per litre for liquids): see estimateCost. */
  price_eur_kg?: number | null;
  /** Classification traits (protein:fish, starch:rice, sauce:coconut, heat:1.5, liquid): see classify.ts. */
  traits?: string[] | null;
  grams_per_unit?: number | null;
  diet_class?: 'veg' | 'fish' | 'meat';
  /** Not sold in most French supermarkets. */
  exotic?: boolean;
  /** Seasons it's in season in France (spring, summer, autumn, winter); null or empty = all year. */
  seasons?: string[] | null;
}

export interface ParsedIngredient {
  name: string;
  quantity: number | null;
  unit: string | null;
  raw_text: string;
}

export interface NormalisedIngredient extends ParsedIngredient {
  aisle: Aisle;
  is_staple: boolean;
  /** Catalogue entry the name resolved to, if any. */
  catalog?: CatalogEntry;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Canonical unit -> spellings (lowercase, without trailing dot).
const UNIT_SPELLINGS: Record<string, string[]> = {
  g: ['g', 'gr', 'gram', 'grams', 'gramme', 'grammes'],
  kg: ['kg', 'kilo', 'kilos', 'kilogram', 'kilograms', 'kilogramme', 'kilogrammes'],
  ml: ['ml', 'millilitre', 'millilitres', 'milliliter', 'milliliters'],
  cl: ['cl', 'centilitre', 'centilitres'],
  l: ['l', 'litre', 'litres', 'liter', 'liters'],
  tbsp: ['tbsp', 'tbs', 'tablespoon', 'tablespoons', 'cs', 'c.s', 'c. à soupe', 'c.à.s', 'cuillère à soupe', 'cuillères à soupe', 'cas', 'cucchiaio', 'cucchiai'],
  tsp: ['tsp', 'teaspoon', 'teaspoons', 'cc', 'c.c', 'c. à café', 'c.à.c', 'cuillère à café', 'cuillères à café', 'cac', 'cucchiaino', 'cucchiaini'],
  cup: ['cup', 'cups', 'tasse', 'tasses'],
  oz: ['oz', 'ounce', 'ounces'],
  lb: ['lb', 'lbs', 'pound', 'pounds'],
  clove: ['clove', 'cloves', 'gousse', 'gousses', 'spicchio', 'spicchi'],
  pinch: ['pinch', 'pinches', 'pincée', 'pincées', 'pizzico', 'pizzichi'],
  can: ['can', 'cans', 'tin', 'tins', 'boîte', 'boîtes', 'conserve', 'scatola', 'scatole'],
  bunch: ['bunch', 'bunches', 'botte', 'bottes', 'bouquet', 'mazzetto', 'mazzetti'],
  slice: ['slice', 'slices', 'tranche', 'tranches', 'fetta', 'fette'],
  piece: ['piece', 'pieces', 'pièce', 'pièces', 'pc', 'pcs', 'pezzo', 'pezzi'],
  pack: ['pack', 'packs', 'packet', 'packets', 'paquet', 'paquets', 'pacchetto', 'pacchetti', 'confezione', 'confezioni'],
};

const UNIT_LOOKUP = new Map<string, string>();
for (const [unit, spellings] of Object.entries(UNIT_SPELLINGS)) {
  for (const s of spellings) UNIT_LOOKUP.set(s, unit);
}
// Longest first so "c. à soupe" wins over "c"; each compiled once.
const UNIT_PATTERNS = [...UNIT_LOOKUP.keys()].sort((a, b) => b.length - a.length)
  .map((spelling) => ({ spelling, re: new RegExp(`^${escapeRegExp(spelling)}\\.?(?=\\s|$|\\b)`, 'i') }));

// Grams per unit for weight/volume units (volume assumes water density).
const GRAMS_PER_UNIT: Record<string, number> = {
  g: 1, kg: 1000, ml: 1, cl: 10, l: 1000, tbsp: 15, tsp: 5, cup: 240, oz: 28.35, lb: 453.6, pinch: 0.5,
};

const UNICODE_FRACTIONS: Record<string, number> = {
  '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 0.125,
};
const FRACTION_PATTERNS = Object.entries(UNICODE_FRACTIONS).map(([ch, v]) => ({ re: new RegExp(`(\\d)?\\s*${ch}`), v }));

const FILLER_WORDS = /^(?:(?:of|de|du|des|la|le|les|di|del|della|dello|dei|degli|delle)\s+|[dl]['’]\s*)/i;

/** Parses the leading quantity: "1 1/2", "1.5", "1,5", "½", "2-3" (takes the upper bound). "1/0" has none. */
function parseQuantity(text: string): { quantity: number | null; rest: string } {
  let s = text.trim();
  for (const { re, v } of FRACTION_PATTERNS) {
    s = s.replace(re, (_m, d) => ` ${(d ? Number(d) : 0) + v} `).trim();
  }
  const m = s.match(/^(\d+(?:[.,]\d+)?)(?:\s+(\d+)\/(\d+)|\/(\d+))?(?:\s*(?:-|–|to|à)\s*(\d+(?:[.,]\d+)?))?/i);
  if (!m) return { quantity: null, rest: s };
  // A zero denominator is a typo, not infinity: no amount rather than a wrong one.
  if (Number(m[3] ?? 1) === 0 || Number(m[4] ?? 1) === 0) return { quantity: null, rest: s };
  let q = Number(m[1].replace(',', '.'));
  if (m[2] && m[3]) q += Number(m[2]) / Number(m[3]);
  if (m[4]) q = q / Number(m[4]);
  if (m[5]) q = Number(m[5].replace(',', '.'));
  return { quantity: q, rest: s.slice(m[0].length).trim() };
}

/** `units: false` reads the whole text after the quantity as the name ("1 bouquet garni"). */
export function parseIngredientLine(line: string, { units = true } = {}): ParsedIngredient {
  const raw_text = line.trim().replace(/\s+/g, ' ');
  // Drop bullets and parenthetical notes: "(about 2 cups)".
  let s = raw_text.replace(/^[-•*·]\s*/, '').replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();

  const { quantity, rest } = parseQuantity(s);
  s = rest;

  let unit: string | null = null;
  const lower = s.toLowerCase();
  for (const { spelling, re } of units ? UNIT_PATTERNS : []) {
    if (re.test(lower)) {
      // Single letters are units only when a quantity precedes them ("2 l", not "l'ail").
      if (spelling.length === 1 && quantity === null) break;
      unit = UNIT_LOOKUP.get(spelling)!;
      s = s.slice(lower.match(re)![0].length).trim();
      break;
    }
  }

  // Strip filler and preparation notes after a comma: "spinach, chopped".
  s = s.replace(FILLER_WORDS, '').split(/,|;| - /)[0].trim();
  const name = s.toLowerCase().replace(/[.]+$/, '').trim();
  return { name, quantity, unit: unit ?? (quantity !== null ? 'piece' : null), raw_text };
}

function singular(word: string): string {
  if (word.endsWith('ies')) return word.slice(0, -3) + 'y';
  if (word.endsWith('oes')) return word.slice(0, -2);
  if (word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  if (word.endsWith('x') && word.length > 3) return word.slice(0, -1); // poireaux -> poireau
  return word;
}

/** Names matched in memory against keys made here from the catalogue: folded (text.ts), each word singular. */
function keyOf(s: string): string {
  return foldKey(s).split(' ').map(singular).join(' ');
}

export class Catalog {
  private byKey = new Map<string, CatalogEntry>();
  private keys: string[] = [];

  /**
   * The catalogue's version (catalog_version()->>'ingredients') when known:
   * a recipe's stored classification is used only if it was worked out with it.
   */
  version: string | null = null;

  constructor(entries: CatalogEntry[], version: string | null = null) {
    this.version = version;
    for (const e of entries) {
      for (const n of [e.name, e.name_fr, e.name_it, ...(e.aliases ?? [])]) {
        if (!n) continue;
        const k = keyOf(n);
        if (k && !this.byKey.has(k)) this.byKey.set(k, e);
      }
    }
    // Longest names first so "chicken thigh" beats "chicken".
    this.keys = [...this.byKey.keys()].sort((a, b) => b.length - a.length);
  }

  /** Exact match on name/alias, else the longest catalogue name contained in the text. */
  find(name: string): CatalogEntry | undefined {
    const k = keyOf(name);
    const exact = this.byKey.get(k);
    if (exact) return exact;
    const padded = ` ${k} `;
    for (const key of this.keys) {
      if (padded.includes(` ${key} `)) return this.byKey.get(key);
    }
    return undefined;
  }

  normalise(p: ParsedIngredient): NormalisedIngredient {
    let entry = this.find(p.name);
    if (!entry && p.unit && p.unit !== 'piece') {
      // A unit word can start a name: "bouquet garni", "mazzetto aromatico".
      const whole = parseIngredientLine(p.raw_text, { units: false });
      entry = this.find(whole.name);
      if (entry) p = whole;
    }
    return {
      ...p,
      name: entry?.name ?? p.name,
      aisle: entry?.default_aisle ?? 'other',
      is_staple: entry?.is_staple ?? false,
      catalog: entry,
    };
  }
}

export function gramsOf(ing: { quantity: number | null; unit: string | null }, entry?: CatalogEntry): number | null {
  if (ing.quantity === null) return null;
  const unit = ing.unit ?? 'piece';
  // A cup of flour weighs half a cup of water: by the ingredient when known.
  const perCup = unit === 'cup' ? gramsPerCup(entry?.name) : undefined;
  if (perCup) return ing.quantity * perCup;
  // A spoon of ground cumin weighs 2 g, not 5; a pinch of saffron 0.1 g, not 0.5.
  const perTsp = unit === 'tsp' || unit === 'tbsp' ? gramsPerTsp(entry?.name) : undefined;
  if (perTsp) return ing.quantity * perTsp * (unit === 'tbsp' ? 3 : 1);
  const perPinch = unit === 'pinch' ? gramsPerPinch(entry?.name) : undefined;
  if (perPinch) return ing.quantity * perPinch;
  if (unit in GRAMS_PER_UNIT) return ing.quantity * GRAMS_PER_UNIT[unit];
  if (entry?.grams_per_unit) return ing.quantity * entry.grams_per_unit;
  return null;
}

/**
 * Several lines of one item as a single amount in a single unit: "1.5 clove"
 * + "1 tsp" + "0.5 clove" of garlic is 3 cloves. Everything is converted
 * through grams into the unit of the heaviest line. Lines without a quantity
 * ("salt", "oil for frying") don't count; null when none has one. Lines that
 * can't be converted (a unit with no weight for this item) are left out
 * rather than shown in a second unit.
 */
export function combineAmounts(
  lines: { quantity: number | null; unit: string | null }[],
  entry?: CatalogEntry,
): { quantity: number; unit: string | null } | null {
  const counted = lines.filter((l) => l.quantity !== null && l.quantity > 0)
    .map((l) => ({ quantity: l.quantity!, unit: l.unit?.trim().toLowerCase() || null }));
  if (counted.length === 0) return null;
  const units = new Set(counted.map((l) => l.unit));
  let quantity: number;
  let unit: string | null;
  if (units.size === 1) {
    return { quantity: Math.round(counted.reduce((s, l) => s + l.quantity, 0) * 100) / 100, unit: counted[0].unit };
  } else {
    const weighed = counted.map((l) => ({ ...l, grams: gramsOf(l, entry) }));
    // A line weighing nothing can't set the unit (it would divide by zero).
    const known = weighed.filter((l) => l.grams !== null && l.grams > 0);
    if (known.length === 0) {
      // Nothing to convert through: the first line's unit, its lines added up.
      unit = counted[0].unit;
      quantity = counted.filter((l) => l.unit === unit).reduce((s, l) => s + l.quantity, 0);
    } else {
      const main = known.reduce((a, b) => (b.grams! > a.grams! ? b : a));
      unit = main.unit;
      const perUnit = main.grams! / main.quantity;
      quantity = known.reduce((s, l) => s + l.grams!, 0) / perUnit;
    }
  }
  return { quantity: roundQuantity(quantity, unit), unit };
}

// Steps an amount may land on, coarsest first, and how far from the exact
// amount it may move. Grams and millilitres go to what a scale or a pack
// shows (250 g, not 263 g). Tablespoons, cloves and pieces go to the whole or
// half: nobody measures a quarter tablespoon. Teaspoons also take the quarter,
// which every set of measuring spoons has; pinches are whole. Larger units
// (cups, pounds, kilos, litres) take finer fractions.
const ROUNDING: { units: string[]; steps: number[]; tolerance: number }[] = [
  // Under a gram is real for saffron or yeast: tenths, not inflated to a quarter.
  { units: ['g'], steps: [100, 50, 25, 10, 5, 1, 0.5, 0.1], tolerance: 0.075 },
  { units: ['ml'], steps: [100, 50, 25, 10, 5, 1], tolerance: 0.075 },
  { units: ['kg', 'l'], steps: [0.5, 0.25, 0.1, 0.05, 0.01], tolerance: 0.075 },
  { units: ['cl'], steps: [5, 1, 0.5, 0.25], tolerance: 0.075 },
  { units: ['cup', 'lb'], steps: [1, 0.5, 0.25], tolerance: 0.1 },
  { units: ['tsp'], steps: [1, 0.5, 0.25], tolerance: 0.1 },
  { units: ['pinch'], steps: [1], tolerance: 0.1 },
];
const COUNT_STEPS = [1, 0.5];

/** Below these, a spoon amount is shown in the next smaller measure (kitchenAmount), so it's kept as is. */
const SMALLEST_TSP = 0.125;
const SMALLEST_TBSP = 0.5;
const TSP_PER_TBSP = 3;

/**
 * An amount as a cook would write it: the coarsest step whose rounding stays
 * within the unit's tolerance (263 g → 250 g, 390 g → 400 g, 175 g stays),
 * falling back to the finest. Never rounds a positive amount to zero. Spoon
 * amounts too small for their measure are left for kitchenAmount to restate
 * rather than inflated to the smallest step.
 */
export function roundQuantity(quantity: number, unit: string | null | undefined): number {
  if (!(quantity > 0)) return quantity;
  const u = unit?.trim().toLowerCase() ?? '';
  if ((u === 'tsp' && quantity < SMALLEST_TSP) || (u === 'tbsp' && quantity < SMALLEST_TBSP)) {
    return Math.max(0.001, Number(quantity.toFixed(3)));
  }
  const rule = ROUNDING.find((r) => r.units.includes(u));
  // Ten or more spoons or pieces: whole ones. Scales weigh in whole grams:
  // halves only under 5 g, tenths only under 1 g.
  const finestGram = quantity >= 5 ? 1 : quantity >= 1 ? 0.5 : 0.1;
  // Under half a piece, a quarter (¼ onion, ¼ lemon) rather than doubling it to a half.
  const countSteps = quantity >= 10 ? [1] : quantity < 0.5 ? [...COUNT_STEPS, 0.25] : COUNT_STEPS;
  const steps = (rule?.steps ?? countSteps).filter((s) => u !== 'g' || s >= finestGram);
  const tolerance = rule?.tolerance ?? 0.1;
  // Already a round amount (750 g, 125 ml): left as is rather than pushed to a coarser step.
  if ((u === 'g' || u === 'ml') && quantity >= 25 && Math.abs(quantity / 25 - Math.round(quantity / 25)) < 1e-9) return quantity;
  for (const step of steps) {
    const r = Math.round(quantity / step) * step;
    if (r > 0 && Math.abs(r - quantity) / quantity <= tolerance) return Number(r.toFixed(2));
  }
  const finest = steps[steps.length - 1];
  return Number(Math.max(finest, Math.round(quantity / finest) * finest).toFixed(2));
}

// Imperial units as metric: weights in grams, cups (and French "tasses",
// read as cups) in millilitres, or in grams for a solid whose weight per cup
// is known (density.ts). Fluid ounces aren't told apart from ounces.
const METRIC_OF: Record<string, { unit: string; factor: number }> = {
  oz: { unit: 'g', factor: 28.35 },
  lb: { unit: 'g', factor: 453.6 },
  cup: { unit: 'ml', factor: 240 },
};
/** From here up, grams read in kilos and millilitres in litres. */
const TO_LARGER: Record<string, string> = { g: 'kg', ml: 'l' };
const LARGER_FROM = 1000;
/** Under a tablespoon of liquid is measured with spoons, not a jug. */
const SPOON_ML = 15;
const ML_PER_TSP = 5;

const unitKey = (unit: string | null | undefined) => unit?.trim().toLowerCase() ?? '';

/**
 * An imperial amount in metric units, rounded like any other (8 oz → 225 g,
 * 1 cup of milk → 250 ml, 1 cup of flour → 125 g, 2.5 lb → 1.1 kg). Metric
 * and other units come back unchanged.
 */
export function toMetric(
  quantity: number | null,
  unit: string | null,
  entry?: Pick<CatalogEntry, 'name'> | null,
): { quantity: number | null; unit: string | null } {
  const u = unitKey(unit);
  const perCup = u === 'cup' ? gramsPerCup(entry?.name) : undefined;
  const m = perCup ? { unit: 'g', factor: perCup } : METRIC_OF[u];
  if (!m) return { quantity, unit };
  if (quantity === null || !(quantity > 0)) return { quantity, unit: m.unit };
  const v = quantity * m.factor;
  return v >= LARGER_FROM
    ? { quantity: roundQuantity(v / LARGER_FROM, TO_LARGER[m.unit]), unit: TO_LARGER[m.unit] }
    : { quantity: roundQuantity(v, m.unit), unit: m.unit };
}

/**
 * An amount in the measure a (European) cook would use: imperial in metric
 * (toMetric, cups of solids in grams with the catalogue entry); 1000 g and up in kilos, 1000 ml and up in litres; a splash
 * under a tablespoon in spoons (10 ml → 2 tsp); under half a tablespoon in
 * teaspoons (0.3 tbsp → 1 tsp); under ⅛ teaspoon as a pinch. Other amounts
 * come back unchanged.
 */
export function kitchenAmount(
  quantity: number | null,
  unit: string | null,
  entry?: Pick<CatalogEntry, 'name'> | null,
): { quantity: number | null; unit: string | null } {
  const metric = toMetric(quantity, unit, entry);
  if (metric.quantity === null || !(metric.quantity > 0)) return metric;
  let q = metric.quantity;
  let u = unitKey(metric.unit);
  const original = u;
  if (TO_LARGER[u] && q >= LARGER_FROM) { q /= LARGER_FROM; u = TO_LARGER[u]; }
  if (u === 'ml' && q < SPOON_ML) {
    // Three teaspoons' worth reads as a tablespoon: 14 ml → 1 tbsp, not 3 tsp.
    if (roundQuantity(q / ML_PER_TSP, 'tsp') >= TSP_PER_TBSP) return { quantity: roundQuantity(q / SPOON_ML, 'tbsp'), unit: 'tbsp' };
    q /= ML_PER_TSP; u = 'tsp';
  }
  if (u === 'tbsp' && q < SMALLEST_TBSP) { q *= TSP_PER_TBSP; u = 'tsp'; }
  if (u === 'tsp' && q < SMALLEST_TSP) return { quantity: 1, unit: 'pinch' };
  return u === original ? metric : { quantity: roundQuantity(q, u), unit: u };
}

export interface MacroEstimate {
  kcalPerServing: number | null;
  proteinGPerServing: number | null;
  /** Null when ingredients without that value make up over a tenth of the calories. */
  fatGPerServing: number | null;
  carbsGPerServing: number | null;
  fiberGPerServing: number | null;
  /** True when any amount was guessed or an ingredient had no nutrition data. */
  estimated: boolean;
  /** Ingredients that could not be counted. */
  unknown: string[];
}

/** Macros from ingredients against the catalogue, never from the source's claims. */
export function estimateMacros(
  ingredients: (NormalisedIngredient & { guessed?: boolean })[],
  servings: number,
): MacroEstimate {
  let kcal = 0;
  let protein = 0;
  const other = { fat: 0, carbs: 0, fiber: 0 };
  // Calories from ingredients that don't have each value, to tell a small gap from an unknown.
  const missing = { fat: 0, carbs: 0, fiber: 0 };
  let estimated = false;
  const unknown: string[] = [];
  // Lines that actually weighed in: seasoning without an amount leaves the totals alone but says nothing either.
  let measured = 0;
  for (const ing of ingredients) {
    if (ing.guessed) estimated = true;
    const entry = ing.catalog;
    const grams = gramsOf(ing, entry);
    if (!entry || entry.kcal_100g == null || grams === null) {
      // Seasoning without an amount does not move the totals.
      if (!((entry?.seasoning || entry?.is_staple) && grams === null)) {
        unknown.push(ing.name);
        estimated = true;
      }
      continue;
    }
    const k = (entry.kcal_100g * grams) / 100;
    measured += 1;
    kcal += k;
    protein += ((entry.protein_100g ?? 0) * grams) / 100;
    for (const n of ['fat', 'carbs', 'fiber'] as const) {
      const v = entry[`${n}_100g`];
      if (v == null) missing[n] += k;
      else other[n] += (v * grams) / 100;
    }
  }
  const s = servings > 0 ? servings : 1;
  if (measured === 0) {
    return {
      kcalPerServing: null, proteinGPerServing: null, fatGPerServing: null, carbsGPerServing: null, fiberGPerServing: null,
      estimated: true, unknown,
    };
  }
  const per = (n: 'fat' | 'carbs' | 'fiber') =>
    missing[n] > kcal * 0.1 ? null : Math.round((other[n] / s) * 10) / 10;
  return {
    kcalPerServing: Math.round(kcal / s),
    proteinGPerServing: Math.round((protein / s) * 10) / 10,
    fatGPerServing: per('fat'),
    carbsGPerServing: per('carbs'),
    fiberGPerServing: per('fiber'),
    estimated,
    unknown,
  };
}

export interface CostEstimate {
  /** Euros for the lines that could be priced, to the cent; null when none could. */
  eur: number | null;
  /** Some lines that count couldn't be priced (no amount, no weight, no price): the real cost is higher. */
  partial: boolean;
  /** Ingredients that could not be priced. */
  unknown: string[];
}

/**
 * What the ingredients cost at the catalogue's reference prices: the amounts
 * used, not the packs bought, so a recipe isn't charged a whole jar of cumin.
 * Optional lines are left out (not everyone buys them), and so is seasoning
 * without an amount ("salt", "oil for frying"), as in estimateMacros. A rough
 * figure: shops, brands and seasons move real prices by a third or more.
 */
export function estimateCost(
  ingredients: { name: string; quantity: number | null; unit: string | null; catalog?: CatalogEntry; optional?: boolean }[],
): CostEstimate {
  let eur = 0;
  let measured = 0;
  const unknown: string[] = [];
  for (const ing of ingredients) {
    if (ing.optional) continue;
    const entry = ing.catalog;
    const grams = gramsOf(ing, entry);
    if (!entry || entry.price_eur_kg == null || grams === null) {
      if (!((entry?.seasoning || entry?.is_staple) && grams === null)) unknown.push(ing.name);
      continue;
    }
    eur += (entry.price_eur_kg * grams) / 1000;
    measured += 1;
  }
  return {
    eur: measured === 0 ? null : Math.round(eur * 100) / 100,
    partial: unknown.length > 0,
    unknown,
  };
}

/**
 * Price tiers per person: under 3 € cheap, 3 to 5 € normal (about six
 * recipes in ten), over 5 € pricey. Coarse on purpose: the reference prices
 * are a third out either way in a real shop, so finer steps would be noise.
 */
export type PriceTier = 'cheap' | 'normal' | 'pricey';
export const PRICE_TIERS = { cheapBelow: 3, priceyFrom: 5 } as const;

/**
 * A recipe's tier from its cost and the portions it makes; null when it can't
 * be told. A partial cost is a floor, so it can only prove a recipe pricey:
 * an unpriced line could push a cheap or normal one up a tier.
 */
export function priceTier(cost: Pick<CostEstimate, 'eur' | 'partial'>, portions: number): PriceTier | null {
  if (cost.eur === null || !(portions > 0)) return null;
  const perPortion = cost.eur / portions;
  if (perPortion >= PRICE_TIERS.priceyFrom) return 'pricey';
  if (cost.partial) return null;
  return perPortion < PRICE_TIERS.cheapBelow ? 'cheap' : 'normal';
}

/** Meat beats fish beats veg: the diet class of a whole recipe. */
export function dietClassOf(entries: (CatalogEntry | undefined)[]): 'veg' | 'fish' | 'meat' {
  let cls: 'veg' | 'fish' | 'meat' = 'veg';
  for (const e of entries) {
    if (e?.diet_class === 'meat') return 'meat';
    if (e?.diet_class === 'fish') cls = 'fish';
  }
  return cls;
}
