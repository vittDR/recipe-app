// Amounts: a value and a unit, the one structure for recipe lines, list
// lines and product defaults. Every unit the app knows is defined once here:
// what it measures, its size, and whether the list and recipes write in it.
// Unit lists, conversions and adding amounts up are derived from that.
// Spellings people type are read in ingredients.ts (parseIngredientLine) and
// labels come from i18n (groceries.units).

import { gramsPerCup } from './density.ts';

export interface Amount {
  quantity: number | null;
  unit: string | null;
}

/**
 * mass and volume: a fixed size, `factor` grams or millilitres.
 * count: whole items (piece). portion: part of an item (a clove, a slice),
 * weighed through the catalogue's grams per unit. container: what something
 * is bought in (a can, a bunch); its weight, where known, is the catalogue's.
 */
export type UnitKind = 'mass' | 'volume' | 'count' | 'portion' | 'container';

interface UnitDef {
  kind: UnitKind;
  /** Grams (mass) or millilitres (volume) in one. */
  factor?: number;
  /** The grocery list writes in it. */
  shop?: boolean;
  /** Recipe lines write in it. Neither: only read, from imported recipes (cups, ounces, pounds). */
  cook?: boolean;
  /** A US household's list writes in it (shop is the metric list's). */
  usShop?: boolean;
}

export const UNITS = {
  piece: { kind: 'count', shop: true, cook: true, usShop: true },
  g: { kind: 'mass', factor: 1, shop: true, cook: true },
  kg: { kind: 'mass', factor: 1000, shop: true, cook: true },
  ml: { kind: 'volume', factor: 1, shop: true, cook: true },
  cl: { kind: 'volume', factor: 10, shop: true, cook: true },
  l: { kind: 'volume', factor: 1000, shop: true, cook: true },
  tbsp: { kind: 'volume', factor: 15, cook: true },
  tsp: { kind: 'volume', factor: 5, cook: true },
  pinch: { kind: 'mass', factor: 0.5, cook: true },
  clove: { kind: 'portion', cook: true },
  slice: { kind: 'portion', cook: true },
  pack: { kind: 'container', shop: true, usShop: true, cook: true },
  jar: { kind: 'container', shop: true, usShop: true },
  bottle: { kind: 'container', shop: true, usShop: true },
  can: { kind: 'container', shop: true, usShop: true, cook: true },
  bunch: { kind: 'container', shop: true, usShop: true, cook: true },
  bag: { kind: 'container', shop: true, usShop: true },
  stalk: { kind: 'container', shop: true, usShop: true },
  // US customary: read from imports, and written for a US household
  // (measures.ts); the metric list and recipes never write them.
  cup: { kind: 'volume', factor: 240 },
  oz: { kind: 'mass', factor: 28.35, usShop: true },
  lb: { kind: 'mass', factor: 453.6, usShop: true },
  floz: { kind: 'volume', factor: 29.57, usShop: true },
  pt: { kind: 'volume', factor: 473.2 },
  qt: { kind: 'volume', factor: 946.4, usShop: true },
  gal: { kind: 'volume', factor: 3785, usShop: true },
} as const satisfies Record<string, UnitDef>;

export type Unit = keyof typeof UNITS;
const DEFS: Record<string, UnitDef> = UNITS;
const keysWhere = (f: (d: UnitDef) => boolean | undefined) => (Object.keys(UNITS) as Unit[]).filter((u) => f(DEFS[u]));

/** Every unit the app knows. */
export const KNOWN_UNITS = Object.keys(UNITS) as Unit[];
/** Units the grocery list writes in. */
export const SHOP_UNITS = keysWhere((d) => d.shop);
/** Units recipe lines write in. */
export const COOK_UNITS = keysWhere((d) => d.cook);
/** Units a US household's list writes in. */
export const US_SHOP_UNITS = keysWhere((d) => d.usShop);
/** Units the list writes in, for a household's measure system. */
export const shopUnitsFor = (system: 'metric' | 'us'): Unit[] => (system === 'us' ? US_SHOP_UNITS : SHOP_UNITS);

/** A unit as written, trimmed and lowercased ("G " → "g"), known or typed; null for none. Units compare on this. */
export const normUnit = (unit: string | null | undefined): string | null => unit?.trim().toLowerCase() || null;

/** A unit as the app keys it ("G " → "g"); null for none or one it doesn't know (as typed by someone). */
export function unitKey(unit: string | null | undefined): Unit | null {
  const u = normUnit(unit);
  return u && u in UNITS ? (u as Unit) : null;
}

export const unitDef = (unit: string | null | undefined): UnitDef | undefined => {
  const u = unitKey(unit);
  return u ? DEFS[u] : undefined;
};

export const isShopUnit = (unit: string | null | undefined) => !!unitDef(unit)?.shop;
/** A list unit in either system (g or lb, a can...). */
export const isAnyShopUnit = (unit: string | null | undefined) => { const d = unitDef(unit); return !!(d?.shop || d?.usShop); };

/** Grams or millilitres in one of a unit of fixed size (g, kg, ml, l, tbsp, tsp, pinch, cup, oz, lb); undefined otherwise. */
export const unitFactor = (unit: string | null | undefined): number | undefined => unitDef(unit)?.factor;

/**
 * An amount in another unit measuring the same thing (g ↔ kg, ml ↔ cl ↔ l,
 * tbsp ↔ ml): 300 g is 0.3 kg. Null when they don't (g and ml, pieces and
 * grams): those take a weight that only the catalogue knows.
 */
export function convertAmount(quantity: number, from: string | null, to: string | null): number | null {
  if (normUnit(from) === normUnit(to)) return quantity;
  const a = unitDef(from);
  const b = unitDef(to);
  if (!a?.factor || !b?.factor || a.kind !== b.kind) return null;
  return clean((quantity * a.factor) / b.factor);
}

/** Two amounts that can be added up into one (same unit, or g and kg, ml and l...). */
export const sameMeasure = (a: string | null, b: string | null) => convertAmount(1, a, b) !== null;

/** A key that's the same for units that add up (g and kg; ml, cl and l; else the unit itself). */
export function measureKey(unit: string | null): string {
  const d = unitDef(unit);
  if (d?.factor && (d.shop || d.usShop)) return d.kind;
  return normUnit(unit) ?? '';
}

/** Binary noise out (0.30000000000000004), never a rounding. */
const clean = (n: number) => Number(n.toFixed(6));

/**
 * Grams (or millilitres) in one `unit` of an item: a cup of a solid by what the
 * ingredient weighs (density.ts), a unit of fixed size by its size (a volume
 * weighs what water does), else the catalogue's weight of one (a clove, a
 * piece). Undefined when none is known.
 */
export function gramsPerOne(
  unit: string | null,
  item: { name?: string | null; liquid?: boolean; gramsPerUnit?: number | null } = {},
): number | undefined {
  const perCup = unit === 'cup' && !item.liquid ? gramsPerCup(item.name) : undefined;
  return perCup || unitFactor(unit) || item.gramsPerUnit || undefined;
}

/**
 * An amount as the grocery list writes it (a shop unit), as if typed on the
 * list, never rounded: spoons, pinches, cups and ounces as grams, or as
 * millilitres for a liquid (2 tbsp of olive oil is 30 ml, of curry paste
 * 30 g); a clove or a slice as grams through the catalogue's weight of one
 * (`gramsPerUnit`). Amounts already in a shop unit (g, kg, ml, pieces, cans,
 * bunches...) or with no unit are kept as they are; one that can't be
 * converted stays as it was written.
 */
export function toShopAmount(
  quantity: number | null,
  unit: string | null,
  item: { liquid?: boolean; gramsPerUnit?: number | null; name?: string } = {},
): Amount {
  const u = normUnit(unit);
  const d = unitDef(u);
  if (u === null || d?.shop) return { quantity, unit: u };
  const to = item.liquid ? 'ml' : 'g';
  if (!d) return { quantity, unit }; // a unit someone typed: as it is
  if (quantity === null || !(quantity > 0)) return { quantity, unit: to };
  // A gram of a liquid is taken as a millilitre (a tablespoon is 15 of either).
  // Past the shop units, every unit has a size or is a portion (a clove, a slice).
  const size = gramsPerOne(u, item);
  return size ? { quantity: clean(quantity * size), unit: to } : { quantity, unit };
}

/**
 * Adds an amount into another of the same thing, in the other's unit: 300 g
 * into 1 kg is 1.3 kg. Null when they don't add up (different measures). No
 * amount on one side keeps the other's.
 */
export function addAmounts(into: Amount, add: Amount): Amount | null {
  if (!sameMeasure(add.unit, into.unit)) return null;
  if (add.quantity === null) return into;
  const q = convertAmount(add.quantity, add.unit, into.unit)!;
  return { quantity: into.quantity === null ? q : clean(into.quantity + q), unit: into.unit };
}
