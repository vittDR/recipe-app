// "Your price" and price checks, for the screens (logic/prices.ts and
// logic/sightings.ts have the rules): the household's own prices, kept on the
// device and downloaded again when the Groceries tab opens, the price checks
// it sent, and the price-sightings function's calls. Platform-free.
//
// Like every price feature, hidden unless usePrices() returns something (the
// household's market has prices: France today, not the US).
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { HouseholdPrice, PriceUnit } from '@logic/prices.ts';
import type { ScannedProduct, Store } from '@logic/sightings.ts';
import { useSession } from '@platform/session';
import { supabase } from '@platform/supabase';
import { readCache, writeCache } from './cache.ts';
import { readLocalJson, writeLocalJson } from './storage.ts';

const cacheKey = (household: string) => `household:${household}:prices`;

export interface HouseholdPrices {
  /** By product id. */
  byProduct: Map<string, HouseholdPrice>;
  /** Sets the household's price for a product, or removes it (null). */
  set: (productId: string, unit: PriceUnit, price: number | null) => Promise<boolean>;
  /** Hides the "send a price check" card for a product, for good. */
  dismissNudge: (productId: string) => Promise<void>;
  reload: () => void;
}

/** The household's own prices: shown at once from the device, then from the server. */
export function useHouseholdPrices(enabled: boolean): HouseholdPrices {
  const hid = useSession().household?.id ?? null;
  const [rows, setRows] = useState<HouseholdPrice[]>(() => (hid ? readCache<HouseholdPrice[]>(cacheKey(hid)) ?? [] : []));
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!hid || !enabled) return;
    let alive = true;
    void supabase.from('household_prices').select('product_id, unit, price, nudge_dismissed').eq('household_id', hid)
      .then(({ data, error }) => {
        if (!alive || error || !data) return;
        const fresh = data.map((r) => ({ ...(r as HouseholdPrice), price: Number(r.price) }));
        setRows(fresh);
        writeCache(cacheKey(hid), fresh);
      });
    return () => {
      alive = false;
    };
  }, [hid, enabled, tick]);

  const keep = useCallback((next: HouseholdPrice[]) => {
    setRows(next);
    if (hid) writeCache(cacheKey(hid), next);
  }, [hid]);

  const set = useCallback(async (productId: string, unit: PriceUnit, price: number | null) => {
    if (!hid) return false;
    const before = rows;
    const old = rows.find((r) => r.product_id === productId);
    // At once on screen; put back if the server refuses.
    keep(price === null ? rows.filter((r) => r.product_id !== productId)
      : [...rows.filter((r) => r.product_id !== productId), { product_id: productId, unit, price, nudge_dismissed: old?.nudge_dismissed ?? false }]);
    const { error } = price === null
      ? await supabase.from('household_prices').delete().eq('household_id', hid).eq('product_id', productId)
      : await supabase.from('household_prices').upsert({ household_id: hid, product_id: productId, unit, price: Math.round(price * 10000) / 10000 },
        { onConflict: 'household_id,product_id' });
    if (error) keep(before);
    return !error;
  }, [hid, rows, keep]);

  const dismissNudge = useCallback(async (productId: string) => {
    if (!hid) return;
    keep(rows.map((r) => (r.product_id === productId ? { ...r, nudge_dismissed: true } : r)));
    await supabase.from('household_prices').update({ nudge_dismissed: true }).eq('household_id', hid).eq('product_id', productId);
  }, [hid, rows, keep]);

  const byProduct = useMemo(() => new Map(rows.map((r) => [r.product_id, r])), [rows]);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  return useMemo(() => ({ byProduct, set, dismissNudge, reload }), [byProduct, set, dismissNudge, reload]);
}

/** The household's latest price check for a product that reached Open Prices. */
export interface SentSighting {
  unit_price: number | null;
  unit: PriceUnit | null;
  price: number;
  created_at: string;
}

export function useLastSighting(productId: string | null, enabled: boolean, version = 0): SentSighting | null {
  const [found, setFound] = useState<{ id: string; row: SentSighting | null } | null>(null);
  useEffect(() => {
    if (!productId || !enabled) return;
    let alive = true;
    void supabase.from('price_sightings').select('unit_price, unit, price, created_at').eq('product_id', productId)
      .eq('status', 'sent').order('created_at', { ascending: false }).limit(1).maybeSingle()
      .then(({ data }) => {
        if (alive) setFound({ id: productId, row: data ? { ...(data as SentSighting), price: Number(data.price), unit_price: data.unit_price === null ? null : Number(data.unit_price) } : null });
      });
    return () => {
      alive = false;
    };
  }, [productId, enabled, version]);
  return found?.id === productId ? found.row : null;
}

// --- the price-sightings function ----------------------------------------------

/** Thrown when the person has sent their checks for the day (the function answers 429). */
export class SightingLimit extends Error {}

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke<T>('price-sightings', { body });
  if ((error as { context?: { status?: number } } | null)?.context?.status === 429) throw new SightingLimit('limit');
  if (error || !data) throw new Error(error?.message ?? 'price-sightings');
  return data;
}

/** How many checks this person sent in the last 24 hours; the flow stops at DAILY_SIGHTINGS. */
export async function sightingsToday(userId: string): Promise<number> {
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { count, error } = await supabase.from('price_sightings').select('id', { count: 'exact', head: true })
    .eq('user_id', userId).gte('created_at', since);
  if (error) throw error;
  return count ?? 0;
}

export const nearbyStores = (lat: number, lon: number) =>
  call<{ stores: Store[] }>({ action: 'stores', lat, lon }).then((r) => r.stores);

export const searchStores = (q: string, at: { lat: number; lon: number } | null) =>
  call<{ stores: Store[] }>({ action: 'search', q, ...(at ?? {}) }).then((r) => r.stores);

export const lookUpBarcode = (barcode: string) =>
  call<{ product: ScannedProduct }>({ action: 'product', barcode }).then((r) => r.product);

export interface SightingToSend {
  product_id: string;
  kind: 'packaged' | 'loose';
  barcode: string | null;
  price: number;
  price_per: 'kg' | 'piece' | null;
  unit_price: number | null;
  store: Store;
  /** YYYY-MM-DD */
  date: string;
  /** The photo as base64 JPEG. */
  photo: string;
  use_for_household: boolean;
}

/**
 * 'sent'; 'failed' when Open Prices refused it; 'held' when the price is far
 * from the reference and waits for a review instead of being published. The
 * household's price is saved in every case. Throws SightingLimit past the
 * day's checks, and an Error when unreachable.
 */
export const sendSighting = (s: SightingToSend) =>
  call<{ status: 'sent' | 'failed' | 'held' }>({ action: 'send', ...s }).then((r) => r.status);

// --- the last store used: at the top of the picker ------------------------------

const LAST_STORE = 'dineamite.lastStore';
export const lastStore = (): Store | null => readLocalJson<Store>(LAST_STORE);
export const rememberStore = (s: Store): void => {
  writeLocalJson(LAST_STORE, { ...s, distance: null });
};
