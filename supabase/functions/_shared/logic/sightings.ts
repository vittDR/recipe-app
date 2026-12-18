// Price checks ("relevés"): what the app and the price-sightings function
// share. Stores come from OpenStreetMap (Overpass around the phone,
// Nominatim by name), as Open Prices knows stores by their OSM id; a
// packaged product from its barcode on Open Food Facts. Pure, no network.

/**
 * Price checks one person can send in 24 hours. They're offered only for
 * items without a reference price (or whose price clearly differs), so a few
 * a day is plenty; past it, people can go on in Open Prices' own app with
 * their own account. Also keeps a misuse of the app's shared account small.
 */
export const DAILY_SIGHTINGS = 5;
/** A price this many times above or below the reference is held for review rather than posted. */
export const OUTLIER_FACTOR = 5;
/** Where people can go on contributing with their own Open Food Facts account. */
export const OPEN_PRICES_APP_URL = 'https://prices.openfoodfacts.org';
/** Open Food Facts' terms, which cover the licences contributions are published under. */
export const OPEN_FOOD_FACTS_TERMS_URL = 'https://world.openfoodfacts.org/terms-of-use';

/** Whether a price per unit is far enough off the reference's to hold it back. */
export function isOutlier(unitPrice: number | null | undefined, referenceMedian: number | null | undefined): boolean {
  if (!(unitPrice && unitPrice > 0) || !(referenceMedian && referenceMedian > 0)) return false;
  return unitPrice > referenceMedian * OUTLIER_FACTOR || unitPrice < referenceMedian / OUTLIER_FACTOR;
}

/** A shop from OpenStreetMap, as the store picker lists it. */
export interface Store {
  osm_id: number;
  osm_type: 'node' | 'way' | 'relation';
  name: string;
  /** Street and town, when OSM has them. */
  address: string | null;
  /** From the phone, in metres; null without a position. */
  distance: number | null;
}

/** Shops where food is priced: what Overpass is asked for around the phone. */
export const FOOD_SHOPS = [
  'supermarket', 'convenience', 'greengrocer', 'butcher', 'bakery', 'deli', 'cheese', 'seafood',
  'organic', 'farm', 'health_food', 'frozen_food', 'department_store', 'general', 'wholesale', 'pastry', 'beverages',
] as const;

/** How far around the phone stores are looked for, in metres. */
export const NEARBY_RADIUS = 2000;
/** At most this many stores in the list. */
export const MAX_STORES = 30;

/** Distance in metres between two points (haversine). */
export function distanceM(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** The Overpass query for food shops within `radius` metres of a point. */
export function overpassQuery(lat: number, lon: number, radius = NEARBY_RADIUS): string {
  const shops = FOOD_SHOPS.join('|');
  return `[out:json][timeout:15];nwr(around:${radius},${lat.toFixed(5)},${lon.toFixed(5)})[shop~"^(${shops})$"][name];out center tags 200;`;
}

const isType = (t: unknown): t is Store['osm_type'] => t === 'node' || t === 'way' || t === 'relation';

function addressOf(tags: Record<string, string>): string | null {
  const street = [tags['addr:housenumber'], tags['addr:street']].filter(Boolean).join(' ');
  const parts = [street, tags['addr:city']].filter(Boolean);
  return parts.length ? parts.join(', ') : null;
}

/** Overpass's answer as stores, the nearest first. */
export function storesFromOverpass(body: unknown, from: { lat: number; lon: number }): Store[] {
  const elements = (body as { elements?: unknown[] } | null)?.elements;
  if (!Array.isArray(elements)) return [];
  const out: Store[] = [];
  for (const raw of elements) {
    const e = raw as { type?: unknown; id?: unknown; lat?: number; lon?: number; center?: { lat: number; lon: number }; tags?: Record<string, string> };
    const at = e.center ?? (typeof e.lat === 'number' && typeof e.lon === 'number' ? { lat: e.lat, lon: e.lon } : null);
    const name = e.tags?.name?.trim();
    if (!isType(e.type) || typeof e.id !== 'number' || !name || !at) continue;
    out.push({ osm_id: e.id, osm_type: e.type, name, address: addressOf(e.tags ?? {}), distance: Math.round(distanceM(from, at)) });
  }
  return out.sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0)).slice(0, MAX_STORES);
}

/** Nominatim's search answer as stores: shops only, the nearest first when there's a position. */
export function storesFromNominatim(body: unknown, from: { lat: number; lon: number } | null): Store[] {
  if (!Array.isArray(body)) return [];
  const out: Store[] = [];
  for (const raw of body) {
    const r = raw as { osm_type?: unknown; osm_id?: unknown; class?: string; category?: string; lat?: string; lon?: string; name?: string; display_name?: string };
    const kind = r.category ?? r.class;
    if (kind !== 'shop' || !isType(r.osm_type) || typeof r.osm_id !== 'number') continue;
    const name = (r.name || r.display_name?.split(',')[0] || '').trim();
    if (!name) continue;
    // "Carrefour City, 12, Rue …, Paris, …": what follows the name, shortened.
    const rest = (r.display_name ?? '').split(',').slice(1, 4).map((s) => s.trim()).filter(Boolean).join(', ');
    const at = r.lat && r.lon ? { lat: Number(r.lat), lon: Number(r.lon) } : null;
    out.push({ osm_id: r.osm_id, osm_type: r.osm_type, name, address: rest || null, distance: from && at ? Math.round(distanceM(from, at)) : null });
  }
  return from ? out.sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0)) : out;
}

/** A packaged product from Open Food Facts, as the price check shows it. */
export interface ScannedProduct {
  barcode: string;
  name: string | null;
  image: string | null;
  /** Its pack's size: 500 and "g", 6 and "" for six pieces. */
  quantity: number | null;
  quantityUnit: string | null;
  /**
   * Its Open Food Facts categories, parents included ("en:dairies",
   * "en:skyrs"); empty when it has none. Optional: an older function's answer.
   */
  categories?: string[];
}

/**
 * Whether a scanned product looks like another item than the one priced: its
 * Open Food Facts categories don't include the item's price category. Not
 * when it has no categories, or the item none: nothing to tell from.
 */
export function otherProduct(scanned: Pick<ScannedProduct, 'categories'> | null, priceCategory: string | null | undefined): boolean {
  const cats = scanned?.categories ?? [];
  return !!priceCategory && cats.length > 0 && !cats.includes(priceCategory);
}

/** A barcode as Open Prices takes it: 8 to 14 digits. */
export const isBarcode = (code: string): boolean => /^[0-9]{8,14}$/.test(code);

/** Open Food Facts' product answer (API v2), or a bare barcode when it doesn't know it. */
export function productFromOff(barcode: string, body: unknown): ScannedProduct {
  const p = (body as { status?: number; product?: Record<string, unknown> } | null)?.product;
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  if (!p) return { barcode, name: null, image: null, quantity: null, quantityUnit: null, categories: [] };
  const q = Number(p.product_quantity);
  return {
    barcode,
    name: str(p.product_name_fr) ?? str(p.product_name) ?? str(p.generic_name),
    image: str(p.image_small_url) ?? str(p.image_front_small_url),
    quantity: q > 0 ? q : null,
    quantityUnit: str(p.product_quantity_unit),
    categories: Array.isArray(p.categories_tags) ? p.categories_tags.filter((c): c is string => typeof c === 'string') : [],
  };
}

/** A distance as the store picker writes it: "350 m", "1,2 km". */
export function formatDistance(m: number, locale: string): string {
  if (m < 1000) return `${Math.max(10, Math.round(m / 10) * 10)} m`;
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(m / 1000)} km`;
}
