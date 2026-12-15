// Amounts in a household's measure system. Everything is stored metric (or as
// someone typed it); a US household reads recipes in cups, spoons, ounces and
// pounds, its list in ounces, pounds, fluid ounces, quarts and gallons, and
// temperatures in °F. Unlike the metric list, US amounts are rounded to what a
// person would write (450 g of chicken is "1 lb", not "15.87 oz"), and shown
// with fractions (1½ cups).
//
// Measures inside a recipe's step text are stored as tokens, "[[200 °C]]",
// "[[150 ml]]", "[[2-3 cm]]", so they can be shown in either system:
// tokeniseMeasures() writes them, renderMeasures() reads them.

import { gramsPerCup } from './density.ts';
import { kitchenAmount } from './ingredients.ts';
import type { Amount } from './units.ts';
import { unitDef, unitKey } from './units.ts';
import type { MeasureSystem } from './region.ts';

const OZ_G = 28.3495;
const LB_G = 453.592;
const CUP_ML = 240;
const TBSP_ML = 15;
const TSP_ML = 5;
const FLOZ_ML = 29.5735;
const QT_ML = 946.353;
const GAL_ML = 3785.41;
const IN_MM = 25.4;
/** A tablespoon of butter (a stick is 8). */
const BUTTER_TBSP_G = 14.2;

/** The nearest multiple of one of the steps; the first step within tolerance wins (coarse first). */
function nearest(q: number, steps: number[], tolerance = 0.1): number {
  for (const s of steps) {
    const r = Math.round(q / s) * s;
    if (r > 0 && Math.abs(r - q) / q <= tolerance) return clean(r);
  }
  const finest = steps[steps.length - 1];
  return clean(Math.max(finest, Math.round(q / finest) * finest));
}

/** Nearest of quarters and thirds (cups): ¼ ⅓ ½ ⅔ ¾. */
function nearestCupFraction(q: number): number {
  const whole = Math.floor(q);
  const options = [0, 0.25, 1 / 3, 0.5, 2 / 3, 0.75, 1].map((f) => whole + f).filter((x) => x > 0);
  return clean(options.reduce((a, b) => (Math.abs(b - q) < Math.abs(a - q) ? b : a)));
}

const clean = (n: number) => Number(n.toFixed(4));

// Solids a US cook measures by the cup (or spoon): flour, sugar, grains,
// pulses, nuts, grated cheese, chopped herbs... Others with a weight per cup
// in density.ts (meat, most vegetables, pasta, tofu) are bought and written by
// weight: ounces and pounds.
const BY_CUP = new Set([
  'flour', 'buckwheat flour', 'gram flour', 'cornstarch', 'polenta', 'breadcrumbs', 'panko',
  'sugar', 'honey', 'maple syrup', 'rice syrup', 'desiccated coconut',
  'rice', 'quinoa', 'couscous', 'bulgur', 'barley', 'farro', 'red lentils', 'green lentils', 'moong dal', 'dried chickpeas',
  'chickpeas', 'black beans', 'kidney beans', 'white beans', 'butter beans', 'black-eyed beans', 'corn', 'edamame',
  'frozen peas', 'olives', 'capers',
  'almonds', 'cashews', 'peanuts', 'walnuts', 'pistachios', 'pine nuts', 'sesame seeds', 'raisins', 'dried apricots', 'prunes',
  'peanut butter', 'tahini', 'tomato paste', 'pesto', 'mayonnaise',
  'parmesan', 'pecorino', 'cheddar', 'emmental', 'mozzarella', 'fontina', 'feta', 'goat cheese', 'ricotta',
  'cottage cheese', 'cream cheese', 'greek yogurt', 'plain yogurt', 'skyr', 'fromage blanc',
  'fresh basil', 'fresh coriander', 'parsley', 'kimchi', 'spinach', 'arugula',
]);

/** A volume as a US cook measures it: spoons under ¼ cup, cups up to 4, then quarts. */
function usVolume(ml: number): Amount {
  if (ml < CUP_ML / 4 - 0.5) {
    const tbsp = ml / TBSP_ML;
    if (tbsp >= 1) return { quantity: nearest(tbsp, [1, 0.5]), unit: 'tbsp' };
    const tsp = ml / TSP_ML;
    if (tsp < 1 / 8) return { quantity: 1, unit: 'pinch' };
    return { quantity: nearest(tsp, [1, 0.5, 0.25, 0.125], 0.15), unit: 'tsp' };
  }
  const cups = ml / CUP_ML;
  if (cups <= 4.05) return { quantity: nearestCupFraction(cups), unit: 'cup' };
  return { quantity: nearest(ml / QT_ML, [1, 0.5, 0.25]), unit: 'qt' };
}

// A teaspoon of ground spice, for small amounts of an ingredient we know no density for.
const SPICE_TSP_G = 2.5;

/** A weight in ounces under a pound, else pounds; ¼ oz steps under ½ oz, and spoons under ¼ oz (no scale reads it). */

function usWeight(g: number): Amount {
  const oz = g / OZ_G;
  // Under ¼ oz nobody weighs: a teaspoon of something ground.
  if (oz < 0.2) return usVolume((g / SPICE_TSP_G) * TSP_ML);
  if (oz < 0.5) return { quantity: nearest(oz, [0.25]), unit: 'oz' };
  if (oz < 15.5) return { quantity: nearest(oz, oz < 4 ? [1, 0.5] : [1]), unit: 'oz' };
  const lb = g / LB_G;
  return { quantity: nearest(lb, lb < 4 ? [1, 0.5, 0.25] : [1, 0.5]), unit: 'lb' };
}

/** Grams or millilitres in an amount of fixed size; null for pieces, cans, cloves... and units someone typed. */
function metricOf(quantity: number, unit: string | null): { value: number; kind: 'mass' | 'volume' } | null {
  const d = unitDef(unit);
  if (!d?.factor || (d.kind !== 'mass' && d.kind !== 'volume')) return null;
  return { value: quantity * d.factor, kind: d.kind };
}

/** Units of the US system; a US reader sees amounts in them as typed. */
export const US_UNITS: ReadonlySet<string> = new Set(['cup', 'oz', 'lb', 'floz', 'pt', 'qt', 'gal']);
/** Spoons and pinches, in both systems. */
const SPOONS: ReadonlySet<string> = new Set(['tbsp', 'tsp', 'pinch']);

/** Reads well as typed: a whole number or common fraction, and not too small for its spoon. */
function readable(q: number, u: string): boolean {
  if (fractionText(q) === null) return false;
  if (u === 'tbsp') return q >= 0.5;
  if (u === 'tsp') return q >= 0.125;
  if (u === 'pinch') return Number.isInteger(q);
  return true;
}

/**
 * An amount already in US measure: as typed when it reads well ("⅓ cup",
 * "4 tbsp", "12 oz"), else in the nearest measure a cook has, which is what
 * a scaled recipe needs (1.4 cups → 1⅓ cups, 0.1 cup → 1½ tbsp).
 */
function usTidy(q: number, u: string): Amount {
  if (readable(q, u)) return { quantity: q, unit: u };
  if (u === 'cup') return q < 0.25 ? usVolume(q * CUP_ML) : { quantity: nearestCupFraction(q), unit: 'cup' };
  if (u === 'tbsp') return usVolume(q * TBSP_ML);
  if (u === 'tsp') return usVolume(q * TSP_ML);
  if (u === 'pinch') return { quantity: Math.max(1, Math.round(q)), unit: 'pinch' };
  return { quantity: nearest(q, [1, 0.5, 0.25]), unit: u };
}

/**
 * A recipe amount as a US cook writes it: cups and spoons for liquids and for
 * solids measured by the cup (flour, rice, grated cheese, herbs...),
 * tablespoons of butter, ounces and pounds for the rest (meat, vegetables,
 * pasta). Under ½ oz, spoons: by the ingredient's density when we know it
 * (10 g grated ginger → 1½ tbsp), else ¼ oz, else teaspoons of a spice.
 * US measures and spoons stay as typed when they read well (usTidy); pieces,
 * cloves and cans as they are.
 */
export function usKitchenAmount(quantity: number | null, unit: string | null, name?: string | null): Amount {
  const u = unitKey(unit);
  if (quantity === null || !(quantity > 0) || !u) return { quantity, unit };
  // Already a US measure (or a spoon): as typed.
  if (US_UNITS.has(u) || SPOONS.has(u)) return usTidy(quantity, u);
  const m = metricOf(quantity, u);
  if (!m) return { quantity, unit };
  if (m.kind === 'volume') return usVolume(m.value);
  if (name === 'butter') {
    const tbsp = m.value / BUTTER_TBSP_G;
    if (tbsp >= 8) return { quantity: nearestCupFraction(tbsp / 16), unit: 'cup' };
    if (tbsp >= 1) return { quantity: nearest(tbsp, [1, 0.5]), unit: 'tbsp' };
    return { quantity: nearest(tbsp * 3, [1, 0.5, 0.25], 0.15), unit: 'tsp' };
  }
  // Cups for what a US cook measures by the cup; under ½ oz, spoons for anything we know the density of.
  const density = gramsPerCup(name);
  const perCup = density && (BY_CUP.has(name!) || m.value < OZ_G / 2) ? density : undefined;
  if (perCup) return usVolume((m.value / perCup) * CUP_ML);
  return usWeight(m.value);
}

/**
 * The conversion engine: a recipe amount in a reader's system, whatever it
 * was typed in. Stored amounts are never converted; this is how they read.
 * Metric: kitchenAmount (cups of flour in grams, 8 oz as 225 g); US:
 * usKitchenAmount. An amount already in the reader's system reads as typed.
 * Mirrored in SQL by public.amount_in() (migration 20270105000002_amounts.sql);
 * scripts/check-amounts.ts checks both give the same.
 */
export function amountIn(system: MeasureSystem, quantity: number | null, unit: string | null, name?: string | null): Amount {
  return system === 'us' ? usKitchenAmount(quantity, unit, name) : kitchenAmount(quantity, unit, name ? { name } : null);
}

/**
 * A list amount as a US shopper reads it: ounces under a pound, else pounds;
 * fluid ounces under a quart, quarts under a gallon, else gallons. Rounded to
 * what a person would write (unlike the metric list, which never rounds).
 * Pieces, packs, cans and units already in US measure stay as they are.
 */
export function usShopAmount(quantity: number | null, unit: string | null): Amount {
  const u = unitKey(unit);
  if (quantity === null || !(quantity > 0) || !u || unitDef(u)?.usShop) return { quantity, unit };
  const m = metricOf(quantity, u);
  if (!m) return { quantity, unit };
  if (m.kind === 'mass') {
    const oz = m.value / OZ_G;
    if (oz < 15.5) return { quantity: nearest(oz, oz < 4 ? [1, 0.5] : [1]), unit: 'oz' };
    // Close to what the recipe needs: 1 kg is 2¼ lb, not 2.
    return { quantity: nearest(m.value / LB_G, [1, 0.5, 0.25], 0.05), unit: 'lb' };
  }
  const floz = m.value / FLOZ_ML;
  if (floz < 31) return { quantity: nearest(floz, floz < 4 ? [1, 0.5] : [1]), unit: 'floz' };
  if (m.value < GAL_ML * 0.97) return { quantity: nearest(m.value / QT_ML, [1, 0.5]), unit: 'qt' };
  return { quantity: nearest(m.value / GAL_ML, [1, 0.5]), unit: 'gal' };
}

/** A list amount in the household's system (metric amounts are kept as they are). */
export function shopAmountIn(system: MeasureSystem, quantity: number | null, unit: string | null): Amount {
  return system === 'us' ? usShopAmount(quantity, unit) : { quantity, unit };
}

// ---------------------------------------------------------------------------
// Fractions
// ---------------------------------------------------------------------------

const GLYPHS: [number, string][] = [
  [1 / 8, '⅛'], [1 / 4, '¼'], [1 / 3, '⅓'], [3 / 8, '⅜'], [1 / 2, '½'], [5 / 8, '⅝'], [2 / 3, '⅔'], [3 / 4, '¾'], [7 / 8, '⅞'],
];

/** "1½", "¾", "2"; null when the amount isn't a whole number and a common fraction (0.4). */
export function fractionText(q: number): string | null {
  if (!(q > 0)) return null;
  const whole = Math.floor(q + 0.01);
  const part = q - whole;
  if (part < 0.01) return String(whole);
  const glyph = GLYPHS.find(([v]) => Math.abs(v - part) < 0.01)?.[1];
  return glyph ? `${whole || ''}${glyph}` : null;
}

// ---------------------------------------------------------------------------
// Temperatures and other measures in step text
// ---------------------------------------------------------------------------

/** The units a step token can hold. */
export type StepUnit = '°C' | '°F' | 'ml' | 'cl' | 'l' | 'g' | 'kg' | 'cm' | 'mm' | 'in' | 'cup' | 'oz' | 'lb' | 'fl oz';

/** Celsius → Fahrenheit: an oven or frying temperature to 25 °F (200 °C → 400 °F), a food's core to 5 °F (75 °C → 165 °F). */
export function toFahrenheit(c: number): number {
  const f = (c * 9) / 5 + 32;
  return c >= 100 ? Math.round(f / 25) * 25 : Math.round(f / 5) * 5;
}

/** Fahrenheit → Celsius: an oven to 10 °C (350 °F → 180 °C), a food's core to the degree (145 °F → 63 °C). */
export function toCelsius(f: number): number {
  const c = ((f - 32) * 5) / 9;
  return c >= 100 ? Math.round(c / 10) * 10 : Math.round(c);
}

const NUM = String.raw`\d+(?:[.,]\d+)?`;
const FRAC = String.raw`(?:\d+\s+)?\d+\/\d+|\d*[¼½¾⅓⅔⅛]`;
const QTY = `(?:${FRAC}|${NUM})`;
const RANGE_SEP = String.raw`\s*(?:-|–|—|to|à|a)\s*`;
const UNIT_WORDS: [string, StepUnit][] = [
  [String.raw`(?:°|º|˚)\s?C\b|degrees?\s?(?:C\b|celsius)|degrés?(?:\s?C\b|\s?celsius)?`, '°C'],
  [String.raw`(?:°|º|˚)\s?F\b|degrees?\s?(?:F\b|fahrenheit)`, '°F'],
  [String.raw`fl\.?\s?oz\b|fluid\s+ounces?`, 'fl oz'],
  [String.raw`ml\b|millilit(?:re|er)s?`, 'ml'],
  [String.raw`cl\b`, 'cl'],
  [String.raw`(?:l|L)(?![\p{L}'’])|lit(?:re|er)s?\b`, 'l'],
  [String.raw`kg\b|kilos?\b|kilograms?\b`, 'kg'],
  [String.raw`g(?![\p{L}])|grams?\b|grammes?\b`, 'g'],
  [String.raw`cm\b|centimet(?:re|er)s?\b`, 'cm'],
  [String.raw`mm\b|millimet(?:re|er)s?\b`, 'mm'],
  [String.raw`inch(?:es)?\b|″`, 'in'],
  [String.raw`cups?\b`, 'cup'],
  [String.raw`oz\b|ounces?\b`, 'oz'],
  [String.raw`lbs?\b|pounds?\b`, 'lb'],
];
const UNIT_RE = UNIT_WORDS.map(([re]) => `(${re})`).join('|');
// A number (or range) then a unit, not inside a word or a token already.
const MEASURE_RE = new RegExp(String.raw`(?<![\p{L}\d.,\/\[–−-])(${QTY})(?:${RANGE_SEP}(${QTY}))?(?:\s?-\s?|\s)?(?:${UNIT_RE})`, 'giu');
const TOKEN_RE = /\[\[([^\]]+)\]\]/g;
// Two sides of a dish or a tin: "9x13-inch", "20 x 30 cm".
const DIM_RE = new RegExp(String.raw`(?<![\p{L}\d.,\/\[–−-])(${NUM})\s?[x×]\s?(${NUM})(?:\s?-\s?|\s)?(?:(cm\b)|(inch(?:es)?\b|″))`, 'giu');

function parseQty(s: string): number {
  const glyph: Record<string, number> = { '¼': 0.25, '½': 0.5, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 0.125 };
  const t = s.trim();
  const g = t.match(/^(\d*)([¼½¾⅓⅔⅛])$/);
  if (g) return (g[1] ? Number(g[1]) : 0) + glyph[g[2]];
  const f = t.match(/^(?:(\d+)\s+)?(\d+)\/(\d+)$/);
  if (f) return (f[1] ? Number(f[1]) : 0) + Number(f[2]) / Number(f[3]);
  return Number(t.replace(',', '.'));
}

const tokenNum = (n: number) => String(clean(n));

/**
 * Wraps the measures in a step as tokens: "Heat the oven to 200 °C" → "Heat
 * the oven to [[200 °C]]", "a 20–22 cm tin" → "a [[20-22 cm]] tin". Text
 * already tokenised is left alone, so it can run again on the same text.
 */
export function tokeniseMeasures(text: string): string {
  const sides = text.replace(DIM_RE, (_, a: string, b: string, cm: string | undefined) => {
    const unit = cm ? 'cm' : 'in';
    return `[[${tokenNum(parseQty(a))} ${unit}]] × [[${tokenNum(parseQty(b))} ${unit}]]`;
  });
  // Keep existing tokens out of reach.
  const parts = sides.split(/(\[\[[^\]]+\]\])/);
  return parts.map((part, i) => (i % 2 ? part : part.replace(MEASURE_RE, (match, a: string, b: string | undefined, ...rest) => {
    const groups = rest.slice(0, UNIT_WORDS.length) as (string | undefined)[];
    const which = groups.findIndex((x) => x !== undefined);
    if (which < 0) return match;
    const unit = UNIT_WORDS[which][1];
    const from = parseQty(a);
    const to = b !== undefined ? parseQty(b) : undefined;
    if (!Number.isFinite(from) || (to !== undefined && !Number.isFinite(to))) return match;
    const range = to !== undefined ? `${tokenNum(from)}-${tokenNum(to)}` : tokenNum(from);
    // Whatever space or hyphen came after the unit stays in the text.
    return `[[${range} ${unit}]]`;
  }))).join('');
}

/** The measures in a step's tokens, for tests and tools. */
export function measuresIn(text: string): { from: number; to?: number; unit: StepUnit }[] {
  return [...text.matchAll(TOKEN_RE)].flatMap((m) => {
    const t = parseToken(m[1]);
    return t ? [t] : [];
  });
}

function parseToken(body: string): { from: number; to?: number; unit: StepUnit } | null {
  const m = body.trim().match(/^(\d+(?:\.\d+)?)(?:-(\d+(?:\.\d+)?))?\s+(.+)$/);
  if (!m) return null;
  const unit = m[3] as StepUnit;
  if (!UNIT_WORDS.some(([, u]) => u === unit)) return null;
  return { from: Number(m[1]), to: m[2] !== undefined ? Number(m[2]) : undefined, unit };
}

/** How a measure in a step reads: a number formatter and the unit's label. */
export interface MeasureFormat {
  system: MeasureSystem;
  /** A number in the reader's language ("1,5"); US measures try fractions first. */
  number: (n: number) => string;
  /** A unit's short label ("tbsp", "c. à s."); temperatures and lengths come as °C, °F, cm, mm, in. */
  unitLabel: (unit: string, quantity: number) => string;
}

/** One measure in the reader's system, as numbers and a unit. */
export function convertMeasure(
  m: { from: number; to?: number; unit: StepUnit },
  system: MeasureSystem,
  /** The catalogue ingredient the measure is of, when known ("[[10 g]] butter"): US weights then read like the ingredient list. */
  name?: string | null,
): { from: number; to?: number; unit: string } {
  const both = (f: (x: number) => number, unit: string) => ({ from: f(m.from), to: m.to !== undefined ? f(m.to) : undefined, unit });
  switch (m.unit) {
    case '°C': return system === 'us' ? both(toFahrenheit, '°F') : both((x) => x, '°C');
    case '°F': return system === 'us' ? both((x) => x, '°F') : both(toCelsius, '°C');
    case 'cm': case 'mm': case 'in': {
      const mm = (x: number) => x * (m.unit === 'cm' ? 10 : m.unit === 'in' ? IN_MM : 1);
      if (system === 'us') {
        const inch = (x: number) => { const v = mm(x) / IN_MM; return v >= 4 ? Math.round(v) : nearest(v, v >= 2 ? [1, 0.5] : [1, 0.5, 0.25, 0.125], 0.2); };
        return both(inch, 'in');
      }
      if (m.unit !== 'in') return both((x) => x, m.unit);
      const top = mm(m.to ?? m.from);
      return top < 10 ? both((x) => Math.max(1, Math.round(mm(x))), 'mm') : both((x) => Math.max(0.5, nearest(mm(x) / 10, [1, 0.5], 0.15)), 'cm');
    }
    default: {
      // Volumes and weights: the larger end picks the unit; both ends go in it.
      const factor: Record<string, number> = { ml: 1, cl: 10, l: 1000, cup: CUP_ML, 'fl oz': FLOZ_ML, g: 1, kg: 1000, oz: OZ_G, lb: LB_G };
      const kind = ['ml', 'cl', 'l', 'cup', 'fl oz'].includes(m.unit) ? 'volume' : 'mass';
      const metric = (x: number) => x * factor[m.unit];
      const top = metric(m.to ?? m.from);
      if (system === 'us') {
        if (['cup', 'fl oz', 'oz', 'lb'].includes(m.unit)) return { from: m.from, to: m.to, unit: m.unit === 'fl oz' ? 'floz' : m.unit };
        const conv = (x: number) => (kind === 'volume' ? usVolume(metric(x)) : usKitchenAmount(metric(x), 'g', name));
        const target = conv(m.to ?? m.from);
        // The smaller end in the larger end's unit: "2–3 cups", not "1½ cups–3 qt".
        const inTarget = (x: number) => {
          const own = conv(x);
          return own.unit === target.unit ? own.quantity! : nearest((metric(x) / top) * target.quantity!, [1, 0.5, 0.25, 0.125], 0.2);
        };
        return { from: inTarget(m.from), to: m.to !== undefined ? inTarget(m.to) : undefined, unit: target.unit! };
      }
      if (['ml', 'cl', 'l', 'g', 'kg'].includes(m.unit)) return { from: m.from, to: m.to, unit: m.unit };
      // US measures in metric: millilitres or grams, litres or kilos from 1000.
      const big = top >= 1000;
      const unit = kind === 'volume' ? (big ? 'l' : 'ml') : (big ? 'kg' : 'g');
      const r = (x: number) => { const v = metric(x) / (big ? 1000 : 1); return big ? nearest(v, [0.5, 0.25, 0.1, 0.05]) : nearest(v, [50, 25, 10, 5, 1], 0.075); };
      return both(r, unit);
    }
  }
}

/**
 * A step's text with its tokens written out in the reader's system: "[[200
 * °C]]" reads "200 °C", or "400 °F" for a US household; "[[150 ml]]" reads
 * "150 ml" or "⅔ cup". Untokenised measures are shown as they are.
 */
export function renderMeasures(text: string, fmt: MeasureFormat, ingredientAfter?: (rest: string) => string | undefined): string {
  return text.replace(TOKEN_RE, (whole: string, body: string, at: number) => {
    const m = parseToken(body);
    if (!m) return body;
    const name = ingredientAfter && (m.unit === 'g' || m.unit === 'kg') ? ingredientAfter(text.slice(at + whole.length)) : undefined;
    const c = convertMeasure(m, fmt.system, name);
    const value = c.to !== undefined && c.to !== c.from ? `${fmt.number(c.from)}–${fmt.number(c.to)}` : fmt.number(c.from);
    return `${value} ${fmt.unitLabel(c.unit, c.to ?? c.from)}`;
  });
}

// "of", "de", "d'", "du", "des", "di" between a measure and what it measures.
const OF_RE = /^\s*(?:of\s+|de\s+|d['’]\s*|du\s+|des\s+|di\s+|del\s+)?/i;

/**
 * Which of a recipe's ingredients a step's measure is of, from the words
 * after it: "[[10 g]] butter", "[[10 g]] de beurre", "[[100 g]] plain flour"
 * (one word allowed before the name). Each line gives its catalogue name and
 * the names it is written with; the longest match wins.
 */
export function stepIngredients(lines: { name: string; labels: (string | null | undefined)[] }[]): (rest: string) => string | undefined {
  const labels = lines
    .flatMap((l) => [l.name, ...l.labels].flatMap((x) => (x ? [{ label: x.toLocaleLowerCase(), name: l.name }] : [])))
    .sort((a, b) => b.label.length - a.label.length);
  return (rest) => {
    const words = rest.replace(OF_RE, '').toLocaleLowerCase();
    const skip = words.match(/^[\p{L}-]+\s+/u)?.[0].length ?? 0;
    const at = (start: number) => labels.find(({ label }) => words.startsWith(label, start) && !/[\p{L}\d]/u.test(words.charAt(start + label.length)))?.name;
    return at(0) ?? (skip ? at(skip) : undefined);
  };
}

/** Tokens back as plain text in their own units, for an editor or a search: "[[200 °C]]" → "200 °C". */
export function untokenise(text: string): string {
  return text.replace(TOKEN_RE, (_, body: string) => body.replace(/^(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)/, '$1–$2'));
}
