// Prices: what a grocery list or a recipe typically costs.
//
// A product's price in a market is one figure (public.product_prices): the
// median of the prices seen in the last 12 months, per kg, litre or piece,
// with the size it's most often sold in. The app never shows that figure as
// exact: it shows a range around it (PRICE_SPREAD), since brands and quality
// vary (eggs from a basic box to organic).
//
// Two costs, kept apart:
// - a recipe's: what it uses, per serving (no rounding to packs);
// - a list's: what the shop sells, each line rounded up to whole packs
//   behind the scenes. The list itself still shows exactly what's needed.
//
// Prices are hidden rather than guessed: with no usable price in the
// household's market nothing shows, a recipe's cost only shows when every
// major ingredient has a price (a few grams of parsley don't hide it), and a
// list's when most of its lines do.

import { gramsPerCup } from './density.ts';
import { type Amount, gramsPerOne, normUnit, unitDef, UNITS } from './units.ts';

export type PriceUnit = 'kg' | 'l' | 'piece';
/** What a household's own price can also be per: a container the shop sells (household_prices.unit). */
export type ContainerUnit = 'pack' | 'jar' | 'bottle' | 'can' | 'bunch' | 'bag' | 'stalk';
export type OwnPriceUnit = PriceUnit | ContainerUnit;

/** A row of public.product_prices. */
export interface ProductPrice {
  product_id: string;
  market: string;
  /** A container only for the household's own price. */
  unit: OwnPriceUnit;
  /** Per `unit`, in the market's currency. */
  median: number;
  /** The usual pack, in `unit` (0.2 for 200 g). Null: bought loose. */
  pack_size: number | null;
  sample_size: number;
  /** Date (YYYY-MM-DD) of the latest price behind the median. */
  observed_to: string;
  /**
   * open_prices: from the import. manual: set by hand, never overwritten.
   * estimate: a typical price set where Open Prices has too little; the
   * import replaces it once it has enough. household: what the household
   * says it pays ("Your price", householdPrice()), exact rather than a range.
   */
  source: 'open_prices' | 'manual' | 'estimate' | 'household';
}

/** The range shown around a median: ±10 %. */
export const PRICE_SPREAD = 0.1;
/** Fewer prices than this behind a median and it isn't used (a price set by hand or an estimate always is). */
export const MIN_SAMPLES = 3;
/** A median whose latest price is older than this isn't used. */
export const MAX_AGE_DAYS = 365;
/** A list's total shows only when at least this share of its lines have a price. */
export const LIST_COVERAGE = 0.7;
/**
 * A recipe ingredient under this many grams per serving with no price doesn't
 * hide the recipe's cost: herbs, a spring onion, a stick of celery cost
 * little next to the rest. Over it, or of unknown weight, it does.
 */
export const MINOR_GRAMS_PER_SERVING = 15;
/** Up to this share of a pack over a whole number of packs stays that number (210 g of 200 g packs: 1). */
export const PACK_TOLERANCE = 0.1;

export interface PriceRange {
  low: number;
  high: number;
}

/** Whether a price is recent and well-founded enough to show. */
export function isUsable(p: ProductPrice | null | undefined, now: Date = new Date()): p is ProductPrice {
  if (!p || !(p.median > 0)) return false;
  if (p.source === 'open_prices' && p.sample_size < MIN_SAMPLES) return false;
  const seen = Date.parse(p.observed_to);
  if (Number.isNaN(seen)) return false;
  return now.getTime() - seen <= MAX_AGE_DAYS * 86_400_000;
}

/** The usable prices, by product id. */
export function priceIndex(prices: ProductPrice[], now: Date = new Date()): Map<string, ProductPrice> {
  const m = new Map<string, ProductPrice>();
  for (const p of prices) if (isUsable(p, now)) m.set(p.product_id, p);
  return m;
}

/**
 * Whether the household sees prices at all: it has a market, and that market
 * has at least one usable price. When false, every price feature is hidden.
 */
export function pricesShown(market: string | null | undefined, prices: ProductPrice[], now: Date = new Date()): boolean {
  return !!market && prices.some((p) => p.market === market && isUsable(p, now));
}

export const rangeOf = (value: number): PriceRange => ({ low: value * (1 - PRICE_SPREAD), high: value * (1 + PRICE_SPREAD) });

const addRanges = (a: PriceRange, b: PriceRange): PriceRange => ({ low: a.low + b.low, high: a.high + b.high });

/** What's needed for a conversion: whether it's a liquid, and the weight of one piece or clove. */
export interface PricedItem {
  name?: string | null;
  liquid?: boolean;
  gramsPerUnit?: number | null;
}

/** Spoons: weighed as water, whatever they hold (the error is a few cents). */
const SPOONS: ReadonlySet<string> = new Set(['tbsp', 'tsp']);

/**
 * Grams in one `unit` of an item, for costing: like gramsPerOne, but a volume
 * past a spoon (ml, l, a cup) weighs something only for a liquid, or for an
 * ingredient whose density is known (density.ts): a litre of flour is not a
 * kilo. A unit the app doesn't know (one typed on the list, "dozen") weighs
 * nothing. Undefined: unknown.
 */
function costingGrams(unit: string, item: PricedItem): number | undefined {
  const def = unitDef(unit);
  if (!def) return undefined;
  if (def.kind === 'volume' && def.factor && !SPOONS.has(unit) && !item.liquid) {
    const perCup = gramsPerCup(item.name);
    return perCup ? (def.factor * perCup) / UNITS.cup.factor : undefined;
  }
  return gramsPerOne(unit, item);
}

/**
 * An amount in the price's unit: 340 g is 0.34 kg, 2 tbsp of oil 0.03 l,
 * 3 onions 0.45 kg (by the catalogue's weight of one), 300 g of eggs 5 pieces.
 * A gram of a liquid counts as a millilitre, and a spoon of anything weighs
 * what water does. A can, a jar or a pack is one of the price's packs when it
 * has one. Null rather than a guess: no amount, a piece with no known weight,
 * a volume of a solid of unknown density (a litre of eggs), or a unit typed
 * on the list. A price per container (the household's, per bottle) only fits
 * an amount in that container.
 */
export function quantityIn(amount: Amount, price: Pick<ProductPrice, 'unit' | 'pack_size'>, item: PricedItem = {}): number | null {
  const q = amount.quantity;
  if (q === null || !(q > 0)) return null;
  const u = normUnit(amount.unit) ?? 'piece';
  const def = unitDef(u);
  if (!def) return null;
  if (unitDef(price.unit)?.kind === 'container') return u === price.unit ? q : null;
  if (def.kind === 'container' && price.pack_size) return q * price.pack_size;
  if (price.unit === 'piece') {
    if (u === 'piece' || def.kind === 'container') return q;
    const grams = costingGrams(u, item);
    return grams && item.gramsPerUnit ? (q * grams) / item.gramsPerUnit : null;
  }
  const grams = u === 'piece' ? item.gramsPerUnit : costingGrams(u, item);
  return grams ? (q * grams) / 1000 : null;
}

/**
 * A quantity as the shop sells it: rounded up to whole packs, unless it's
 * only a little over a whole number of them (PACK_TOLERANCE). Loose (no pack
 * size): as it is.
 */
export function packsFor(quantity: number, packSize: number | null | undefined): { packs: number | null; bought: number } {
  if (!packSize) return { packs: null, bought: quantity };
  const n = quantity / packSize;
  const whole = Math.floor(n + 1e-9);
  const packs = whole >= 1 && n - whole <= PACK_TOLERANCE ? whole : Math.ceil(n - 1e-9);
  return { packs, bought: packs * packSize };
}

/** A recipe or list line to cost. */
export interface CostInput {
  key: string;
  name: string;
  amount: Amount;
  item?: PricedItem;
  /** The product's usable price (from priceIndex), if any. */
  price?: ProductPrice | null;
  /**
   * Whether the line counts towards coverage: false for what has no reference
   * price (hygiene, household, a staple or seasoning in a recipe, an optional
   * ingredient). A line that doesn't count is still costed when it has a price.
   */
  counts: boolean;
  /** Its weight in grams, when known: a recipe line light enough is minor (MINOR_GRAMS_PER_SERVING). */
  grams?: number | null;
}

export interface CostLine extends CostInput {
  /** What's needed, in the price's unit. */
  quantity: number | null;
  /** Packs bought (list cost only; null when loose or not rounded). */
  packs: number | null;
  /** What's paid for, in the price's unit. */
  bought: number | null;
  cost: PriceRange | null;
}

function costLine(input: CostInput, rounded: boolean): CostLine {
  const p = input.price;
  const quantity = p ? quantityIn(input.amount, p, input.item) : null;
  if (!p || quantity === null) return { ...input, quantity, packs: null, bought: null, cost: null };
  const { packs, bought } = rounded ? packsFor(quantity, p.pack_size) : { packs: null, bought: quantity };
  const value = bought * p.median;
  return { ...input, quantity, packs, bought, cost: p.source === 'household' ? { low: value, high: value } : rangeOf(value) };
}

export interface ListCost {
  lines: CostLine[];
  total: PriceRange;
  /** Lines that count, with and without a cost. */
  priced: number;
  unpriced: number;
  /** Lines with a cost, counting or not (a shampoo the household priced): what the total adds up. */
  costed: number;
  /** Lines without a cost, counting or not: over 0, the total is incomplete (the pill's "!"). */
  left: number;
  /** Whether the total is shown: enough lines that count have a cost (LIST_COVERAGE). */
  shown: boolean;
}

/** A grocery list's cost, each line rounded up to the packs the shop sells. */
export function listCost(inputs: CostInput[]): ListCost {
  const lines = inputs.map((i) => costLine(i, true));
  let total: PriceRange = { low: 0, high: 0 };
  let priced = 0;
  let unpriced = 0;
  let costed = 0;
  for (const l of lines) {
    if (l.cost) {
      total = addRanges(total, l.cost);
      costed++;
    }
    if (!l.counts) continue;
    if (l.cost) priced++;
    else unpriced++;
  }
  const shown = priced > 0 && priced / (priced + unpriced) >= LIST_COVERAGE;
  return { lines, total, priced, unpriced, costed, left: lines.length - costed, shown };
}

export interface RecipeCost {
  lines: CostLine[];
  total: PriceRange;
  perServing: PriceRange;
}

/**
 * A recipe's cost: what it uses, not rounded to packs, for `servings`. Null
 * unless every major line that counts has a cost (and one line does): a line
 * without a price under MINOR_GRAMS_PER_SERVING is left out of the total.
 */
export function recipeCost(inputs: CostInput[], servings: number): RecipeCost | null {
  if (!(servings > 0)) return null;
  const lines = inputs.map((i) => costLine(i, false));
  const minor = (l: CostLine) => l.grams != null && l.grams / servings < MINOR_GRAMS_PER_SERVING;
  const counted = lines.filter((l) => l.counts);
  if (!counted.some((l) => l.cost) || counted.some((l) => !l.cost && !minor(l))) return null;
  const total = lines.reduce<PriceRange>((t, l) => (l.cost ? addRanges(t, l.cost) : t), { low: 0, high: 0 });
  return { lines, total, perServing: { low: total.low / servings, high: total.high / servings } };
}

/**
 * A recipe's price tier, 1 (€) to 4 (€€€€), from its cost per serving (the
 * middle of its range), in the market's currency: under 4, under 5, under 6,
 * then above. Fixed cut-offs, chosen from the French library's costs
 * (December 2026: a quarter of recipes in each). Null without a cost.
 */
export const PRICE_TIER_LIMITS = [4, 5, 6] as const;
export function priceTier(perServing: PriceRange | null | undefined): 1 | 2 | 3 | 4 | null {
  if (!perServing) return null;
  const mid = (perServing.low + perServing.high) / 2;
  const below = PRICE_TIER_LIMITS.findIndex((limit) => mid < limit);
  return (below === -1 ? 4 : below + 1) as 1 | 2 | 3 | 4;
}

/** A row of public.household_prices: what a household pays, per kg, litre, piece or container. */
export interface HouseholdPrice {
  product_id: string;
  unit: OwnPriceUnit;
  price: number;
  nudge_dismissed: boolean;
}

/**
 * The price a household's estimates use for a product: its own when it set
 * one (exact, no range), else the reference. The reference's pack size still
 * rounds a list line up to what the shop sells. A price per container is
 * brought to the reference's unit when its pack size is known (2 € a pack of
 * 500 g: 4 €/kg), so it costs an amount in grams too.
 */
export function householdPrice(
  reference: ProductPrice | null | undefined,
  own: HouseholdPrice | null | undefined,
): ProductPrice | null {
  if (!own) return reference ?? null;
  const container = unitDef(own.unit)?.kind === 'container';
  if (container && reference?.pack_size) {
    return { ...reference, median: own.price / reference.pack_size, sample_size: 1, source: 'household' };
  }
  return {
    product_id: own.product_id,
    market: reference?.market ?? '',
    unit: own.unit,
    median: own.price,
    // Containers are bought whole.
    pack_size: container ? 1 : reference && reference.unit === own.unit ? reference.pack_size : null,
    sample_size: 1,
    observed_to: reference?.observed_to ?? '',
    source: 'household',
  };
}

/**
 * The price for one line: the household's, unless it can't cost the amount as
 * written (a price per bottle, 200 ml on the list) and the reference can.
 */
export function linePrice(
  amount: Amount,
  item: PricedItem,
  reference: ProductPrice | null | undefined,
  own: HouseholdPrice | null | undefined,
): ProductPrice | null {
  const mine = householdPrice(reference, own);
  if (!own || !mine || !reference) return mine;
  return quantityIn(amount, mine, item) === null && quantityIn(amount, reference, item) !== null ? reference : mine;
}

/** Whether an amount can be costed at all, given a price in its unit: it has a quantity, in a unit the app knows. */
export const isMeasured = (a: Amount): boolean => a.quantity !== null && a.quantity > 0 && (!normUnit(a.unit) || !!unitDef(a.unit));

/**
 * What the household's price for an item is per: the unit it's on the list
 * in (1 bottle: per bottle; 200 g: per kg; 50 cl: per litre). With none, or
 * one typed by someone, what the product is priced by (priceUnitOf).
 */
export function ownPriceUnit(listUnit: string | null | undefined, productUnit: PriceUnit): OwnPriceUnit {
  const def = unitDef(listUnit);
  if (def?.kind === 'container') return normUnit(listUnit) as ContainerUnit;
  if (def?.kind === 'mass') return 'kg';
  if (def?.kind === 'volume') return 'l';
  return def?.kind === 'count' ? 'piece' : productUnit;
}

/**
 * Whether the household's price is far enough from the reference to ask for
 * a price check: outside the range the app shows around it (PRICE_SPREAD).
 * Prices in different units are never compared, unless a container's size
 * brings them to the same one (householdPrice).
 */
export function differsFromReference(own: HouseholdPrice, reference: ProductPrice): boolean {
  const mine = householdPrice(reference, own)!;
  if (mine.unit !== reference.unit) return false;
  const r = rangeOf(reference.median);
  return mine.median < r.low - 1e-9 || mine.median > r.high + 1e-9;
}

/**
 * What a product is priced by when it has no price unit of its own (a
 * household's item): by the litre or the kg when bought by volume or weight,
 * else by the piece.
 */
export function priceUnitOf(priceUnit: string | null | undefined, defaultUnit: string | null | undefined): PriceUnit {
  if (priceUnit === 'kg' || priceUnit === 'l' || priceUnit === 'piece') return priceUnit;
  const def = unitDef(normUnit(defaultUnit ?? '') ?? '');
  if (def?.kind === 'mass') return 'kg';
  if (def?.kind === 'volume') return 'l';
  return 'piece';
}

/**
 * A pack's price per kg, litre or piece, from its size as Open Food Facts
 * gives it (quantity 500, unit "g"; 6 pieces). Null when the size doesn't
 * measure the same thing as the unit.
 */
export function perUnitOfPack(packPrice: number, size: number | null | undefined, sizeUnit: string | null | undefined, unit: PriceUnit): number | null {
  if (!(packPrice > 0) || !(size && size > 0)) return null;
  const u = (sizeUnit ?? '').trim().toLowerCase();
  const mass: Record<string, number> = { g: 0.001, gr: 0.001, kg: 1, mg: 0.000001 };
  const volume: Record<string, number> = { ml: 0.001, cl: 0.01, dl: 0.1, l: 1 };
  if (unit === 'kg' && mass[u]) return packPrice / (size * mass[u]);
  if (unit === 'l' && volume[u]) return packPrice / (size * volume[u]);
  if (unit === 'piece' && (u === '' || u === 'piece' || u === 'pieces' || u === 'pce' || u === 'pcs' || u === 'unit' || u === 'units' || u === 'x')) {
    return packPrice / size;
  }
  return null;
}

/**
 * The price on a photo of a shelf tag or a receipt, from the lines on-device
 * text recognition read: the first amount written as money ("2,85 €",
 * "€2.85", "2€85", "2.85"). For a price by the kg or the piece (`per`), an
 * amount marked per kg ("/kg", "le kg") is taken first; for a pack, those
 * are left out (the tag's unit price, not what's paid). Null when none.
 */
export function priceFromText(lines: string[], per: 'pack' | 'kg' | 'piece' = 'pack'): number | null {
  const text = lines.join('\n');
  const re = /(?:€\s*)?(\d{1,4})\s*(?:[.,]\s*|€\s*)(\d{2})(?!\d)\s*(€|eur)?(\s*(?:\/|le|la|par)\s*(kg|kilo|l|litre|pce|pi[eè]ce|unit[eé]))?/gi;
  const found: { value: number; unit: string | null; money: boolean; at: number }[] = [];
  for (const m of text.matchAll(re)) {
    const value = Number(`${m[1]}.${m[2]}`);
    if (!(value > 0)) continue;
    const money = m[0].includes('€') || !!m[3];
    const u = m[5]?.toLowerCase() ?? null;
    const unit = u === null ? null : u.startsWith('k') ? 'kg' : u === 'l' || u.startsWith('li') ? 'l' : 'piece';
    found.push({ value, unit, money, at: m.index ?? 0 });
  }
  const best = (xs: typeof found) => (xs.find((x) => x.money) ?? xs[0])?.value ?? null;
  if (per === 'pack') return best(found.filter((x) => x.unit === null));
  return best(found.filter((x) => x.unit === per)) ?? best(found.filter((x) => x.unit === null));
}

/**
 * The sign a currency is written with in a language, and which side of the
 * amount it goes: "€" before in English ("€3"), after in French ("3 €").
 * Read off a formatted amount, not formatToParts: Hermes on iOS doesn't have
 * formatToParts for numbers, and calling it aborts the app.
 */
export function currencySign(currency: string, locale: string): { symbol: string; first: boolean } {
  const one = new Intl.NumberFormat(locale, { style: 'currency', currency, minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(1);
  const at = one.indexOf('1');
  if (at < 0) return { symbol: currency, first: true };
  const before = one.slice(0, at).trim();
  const after = one.slice(at + 1).trim();
  return before ? { symbol: before, first: true } : { symbol: after || currency, first: false };
}

/**
 * A range as money: "€2.80–3.40" under 10, whole amounts from 10 ("€42–51"),
 * the low end rounded down and the high end up. One figure when they meet.
 */
export function formatPriceRange(r: PriceRange, currency: string, locale: string): string {
  const whole = r.high >= 10;
  const step = whole ? 1 : 0.1;
  const low = Math.floor(r.low / step + 1e-9) * step;
  const high = Math.ceil(r.high / step - 1e-9) * step;
  const digits = { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 };
  const fmt = new Intl.NumberFormat(locale, { style: 'currency', currency, ...digits });
  if (fmt.format(low) === fmt.format(high)) return fmt.format(high);
  // The symbol once: "€2.80–3.40", "2,80–3,50 €".
  const number = new Intl.NumberFormat(locale, digits);
  const { symbol, first } = currencySign(currency, locale);
  const span = `${number.format(low)}–${number.format(high)}`;
  return first ? `${symbol}${span}` : `${span} ${symbol}`;
}
