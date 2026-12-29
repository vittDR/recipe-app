// Prices for the screens (logic/prices.ts has the rules): the household's
// market and its prices, kept on the device and downloaded again once per
// session, and the costs of the grocery list and of a recipe's pot.
//
// Everything price-related is hidden unless usePrices() returns something:
// the household has a market and that market has a usable price. A household
// with no market (or one with no prices yet, the US today) sees nothing,
// not even an empty state. Platform-free.
import { useEffect, useMemo, useState } from 'react';
import { gramsOf, type Catalog } from '@logic/ingredients.ts';
import {
  currencySign, formatPriceRange, linePrice, listCost, priceIndex, pricesShown, priceTier, recipeCost,
  type CostInput, type HouseholdPrice, type ListCost, type PriceRange, type ProductPrice, type RecipeCost,
} from '@logic/prices.ts';
import { isLiquid, type Product } from '@logic/products.ts';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { supabase } from '@platform/supabase';
import { selectAll } from './api.ts';
import { readCache, writeCache } from './cache.ts';
import type { Aisle, GroceryRow, RecipeIngredient } from './types.ts';

/** A row of public.markets, as the app reads it. */
export interface Market {
  code: string;
  currency: string;
  name_en: string;
  name_fr: string;
}

interface PriceData {
  market: Market;
  prices: ProductPrice[];
}

/** Where prices come from, credited wherever they show (ODbL). */
export const PRICES_SOURCE_URL = 'https://prices.openfoodfacts.org';

const PRICE_COLUMNS = 'product_id, market, unit, median, pack_size, sample_size, observed_to, source';
/** Not under the household prefix: the same for every household in a market. */
const cacheKey = (market: string) => `prices:${market}`;

async function download(code: string): Promise<PriceData | null> {
  const m = await supabase.from('markets').select('code, currency, name_en, name_fr').eq('code', code).maybeSingle();
  if (m.error) throw new Error(m.error.message);
  if (!m.data) return null;
  // Past PostgREST's row limit, a page at a time.
  const rows = await selectAll<ProductPrice>((from, to) => supabase.from('product_prices').select(PRICE_COLUMNS).eq('market', code)
    .order('product_id').range(from, to));
  // numeric columns can come back as strings.
  const prices = rows.map((p) => ({ ...p, median: Number(p.median), pack_size: p.pack_size === null ? null : Number(p.pack_size) }));
  return { market: m.data as Market, prices };
}

/** One download per market and session; tried again on next use after a failure. */
const loads = new Map<string, Promise<PriceData | null>>();
function loadPrices(code: string): Promise<PriceData | null> {
  let p = loads.get(code);
  if (!p) {
    p = download(code).then((data) => {
      writeCache(cacheKey(code), data);
      return data;
    }).catch((e) => {
      loads.delete(code);
      throw e;
    });
    loads.set(code, p);
  }
  return p;
}

/** What the screens need to show prices. */
export interface Prices {
  market: Market;
  /** Usable prices by product id. */
  index: Map<string, ProductPrice>;
  /** "€2.80–3.40", "2,80–3,40 €": in the market's currency, the app's language. */
  format: (r: PriceRange) => string;
  /** The currency's sign, as the app's language writes it: "€", "$". */
  symbol: string;
  /** The market's name in the app's language ("France"). */
  marketName: string;
  /** One price as money: "€0.45", "0,45 €". */
  formatOne: (value: number) => string;
}

/**
 * The household's prices, or null when prices are hidden: no market, no
 * usable price in it, or not loaded (offline the first time, an older server).
 */
export function usePrices(): Prices | null {
  const { locale } = useI18n();
  const code = useSession().household?.market ?? null;
  const [data, setData] = useState<{ code: string; data: PriceData | null } | null>(() =>
    code ? { code, data: readCache<PriceData>(cacheKey(code)) } : null);
  useEffect(() => {
    if (!code) return;
    let alive = true;
    // The stored copy at once, then this session's.
    setData((cur) => (cur?.code === code ? cur : { code, data: readCache<PriceData>(cacheKey(code)) }));
    loadPrices(code).then((fresh) => alive && setData({ code, data: fresh })).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [code]);
  const loaded = data?.code === code ? data?.data ?? null : null;
  return useMemo(() => {
    if (!code || !loaded || !pricesShown(code, loaded.prices)) return null;
    const { market } = loaded;
    return {
      market,
      index: priceIndex(loaded.prices),
      format: (r: PriceRange) => formatPriceRange(r, market.currency, locale),
      symbol: currencySign(market.currency, locale).symbol,
      marketName: locale === 'fr' ? market.name_fr : market.name_en,
      formatOne: (value: number) => new Intl.NumberFormat(locale, { style: 'currency', currency: market.currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value),
    };
  }, [code, loaded, locale]);
}

/**
 * Aisles with no reference price, on purpose: Open Prices has some of these
 * (shampoo, toothpaste) but too few of the rest to price the aisle. They don't
 * count towards a list's coverage, and take no price checks. The household can
 * still set its own price, which adds to the total.
 */
export const UNPRICED_AISLES: ReadonlySet<Aisle> = new Set<Aisle>(['hygiene', 'household']);

/**
 * The cost of the lines on the list (ticked or not, not cleared), each rounded
 * up to the packs the shop sells. Lines with no catalogue item, or in hygiene
 * and household, don't count towards coverage. The household's own price
 * ("Your price", `own`) replaces the reference where it has one that fits the
 * amount (linePrice).
 */
export function groceryListCost(
  items: (Pick<GroceryRow, 'id' | 'product_id' | 'name' | 'quantity' | 'unit' | 'aisle'> & { display: string })[],
  productOf: (id: string | null) => Product | undefined,
  ingredients: Catalog | null,
  prices: Prices,
  own?: ReadonlyMap<string, HouseholdPrice>,
): ListCost {
  const inputs: CostInput[] = items.map((i) => {
    const product = productOf(i.product_id);
    const entry = ingredients?.find(product?.ingredient ?? i.name);
    const amount = { quantity: i.quantity, unit: i.unit };
    const item = { name: entry?.name ?? null, liquid: isLiquid(entry, product?.default_unit ?? i.unit), gramsPerUnit: entry?.grams_per_unit };
    return {
      key: i.id,
      name: i.display,
      amount,
      item,
      price: i.product_id ? linePrice(amount, item, prices.index.get(i.product_id), own?.get(i.product_id)) : null,
      counts: !!i.product_id && !UNPRICED_AISLES.has(i.aisle),
    };
  });
  return listCost(inputs);
}

/**
 * The cost of a recipe's pot (the lines as scaled for the table), for
 * `servings`; null unless every line that counts has a price. Staples and
 * seasonings don't count; optional lines aren't costed at all (the dish as
 * written, without its extras).
 */
export function potCost(
  lines: RecipeIngredient[],
  servings: number,
  ingredients: Catalog,
  prices: Prices,
  name: (l: RecipeIngredient) => string = (l) => l.name,
): RecipeCost | null {
  const inputs: CostInput[] = lines.map((l) => {
    const entry = ingredients.find(l.name);
    return {
      key: l.id,
      name: name(l),
      amount: { quantity: l.quantity, unit: l.unit },
      item: { name: entry?.name ?? null, liquid: isLiquid(entry, l.product?.default_unit), gramsPerUnit: entry?.grams_per_unit },
      price: l.product_id && !l.optional ? prices.index.get(l.product_id) : null,
      counts: !l.optional && !l.is_staple && !entry?.is_staple && !entry?.seasoning,
      // Its weight decides whether it's minor (a sprig of parsley) or major.
      grams: gramsOf({ quantity: l.quantity, unit: l.unit }, entry),
    };
  });
  return recipeCost(inputs, servings);
}

/**
 * A recipe's price tier, 1 (€) to 4 (€€€€): its cost per serving as written
 * (its own servings, not scaled for anyone's table), so a recipe has the same
 * tier wherever it shows. Null when it has no cost.
 */
export function recipeTier(
  lines: RecipeIngredient[],
  servings: number,
  ingredients: Catalog,
  prices: Prices,
): 1 | 2 | 3 | 4 | null {
  return priceTier(potCost(lines, servings, ingredients, prices)?.perServing);
}
