// Price checks ("relevés", docs/PRICES.md): the store picker, the barcode
// lookup, and sending a price to Open Prices under Dineamite's own Open Food
// Facts account, so people need no account of their own. One JSON body with
// an `action`:
//
// - stores { lat, lon }: food shops around the phone, from OpenStreetMap
//   (Overpass), the nearest first. Answers { stores }.
// - search { q, lat?, lon? }: shops by name or town (Nominatim, searched once
//   per submitted query, never as people type: its usage policy). { stores }.
// - product { barcode }: the packaged product on Open Food Facts. { product }.
// - send { product_id, kind, barcode?, price, price_per?, unit_price?, store,
//   date, photo (base64 JPEG of the shelf tag), use_for_household }: saves
//   the sighting, sets "Your price" when asked (whatever Open Prices
//   answers), uploads the photo as a price-tag proof and posts the price. The
//   photo is not kept here. Answers { status: 'sent' | 'failed' | 'held' }:
//   held when the price is far off the reference (OUTLIER_FACTOR), kept here
//   for review and not posted. At most DAILY_SIGHTINGS per person in 24
//   hours: past it, 429 { error: 'limit' } (the app offers Open Prices' own
//   app instead).
//
// Secrets: OPEN_PRICES_USERNAME and OPEN_PRICES_PASSWORD (an Open Food Facts
// account), OPEN_PRICES_URL (defaults to production; the test server is
// https://prices.openfoodfacts.net). Without them a sighting is saved as
// failed and the household's price is still set.

import { json, readObject, requireMember, serve, serviceClient } from '../_shared/http.ts';
import { priceUnitOf } from '../_shared/logic/prices.ts';
import {
  DAILY_SIGHTINGS, isBarcode, isOutlier, overpassQuery, productFromOff, type Store, storesFromNominatim, storesFromOverpass,
} from '../_shared/logic/sightings.ts';

/** OpenStreetMap's and Open Food Facts' services ask clients to say who they are. */
const USER_AGENT = 'Dineamite/1.0 (grocery price checks)';
const OVERPASS = 'https://overpass-api.de/api/interpreter';
const NOMINATIM = 'https://nominatim.openstreetmap.org/search';
const OFF_PRODUCT = 'https://world.openfoodfacts.org/api/v2/product/';
const MAX_PHOTO = 4 * 1024 * 1024;

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const point = (lat: unknown, lon: unknown) => {
  const a = num(lat);
  const o = num(lon);
  return a !== null && o !== null && Math.abs(a) <= 90 && Math.abs(o) <= 180 ? { lat: a, lon: o } : null;
};

async function getJson(url: string, init: RequestInit = {}): Promise<unknown> {
  const res = await fetch(url, { ...init, headers: { 'User-Agent': USER_AGENT, Accept: 'application/json', ...(init.headers ?? {}) }, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`${new URL(url).host} ${res.status}`);
  return res.json();
}

async function nearby(lat: number, lon: number): Promise<Store[]> {
  const body = await getJson(OVERPASS, { method: 'POST', body: new URLSearchParams({ data: overpassQuery(lat, lon) }) });
  return storesFromOverpass(body, { lat, lon });
}

async function search(q: string, country: string | null, from: { lat: number; lon: number } | null): Promise<Store[]> {
  const params = new URLSearchParams({ q, format: 'jsonv2', limit: '20', addressdetails: '0' });
  if (country) params.set('countrycodes', country.toLowerCase());
  if (from) {
    // Around the phone first, not only there.
    const d = 0.3;
    params.set('viewbox', `${from.lon - d},${from.lat + d},${from.lon + d},${from.lat - d}`);
  }
  return storesFromNominatim(await getJson(`${NOMINATIM}?${params}`), from);
}

// --- Open Prices -------------------------------------------------------------

const opBase = () => (Deno.env.get('OPEN_PRICES_URL') ?? 'https://prices.openfoodfacts.org').replace(/\/+$/, '');
let token: string | null = null;

async function opToken(fresh = false): Promise<string | null> {
  if (token && !fresh) return token;
  const username = Deno.env.get('OPEN_PRICES_USERNAME');
  const password = Deno.env.get('OPEN_PRICES_PASSWORD');
  if (!username || !password) return null;
  const res = await fetch(`${opBase()}/api/v1/auth`, {
    method: 'POST', headers: { 'User-Agent': USER_AGENT }, body: new URLSearchParams({ username, password }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`auth ${res.status}`);
  token = ((await res.json()) as { access_token?: string }).access_token ?? null;
  return token;
}

/** A call to Open Prices with the account's token, logging in again once if it expired. */
async function opFetch(path: string, init: () => RequestInit): Promise<Response> {
  for (const fresh of [false, true]) {
    const t = await opToken(fresh);
    if (!t) throw new Error('not_configured');
    const base = init();
    const res = await fetch(`${opBase()}${path}`, {
      ...base, headers: { ...(base.headers ?? {}), Authorization: `Bearer ${t}`, 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(30_000),
    });
    if (res.status !== 401 || fresh) return res;
  }
  throw new Error('unreachable');
}

interface Sighting {
  kind: 'packaged' | 'loose';
  barcode: string | null;
  category: string | null;
  price: number;
  pricePer: 'kg' | 'piece' | null;
  currency: string;
  store: Store;
  date: string;
  photo: Uint8Array<ArrayBuffer>;
}

/** Uploads the photo as the proof, then the price. Returns their ids. */
async function postToOpenPrices(s: Sighting): Promise<{ proof: number; price: number }> {
  const location = { location_osm_id: String(s.store.osm_id), location_osm_type: s.store.osm_type.toUpperCase() };
  const proofRes = await opFetch('/api/v1/proofs/upload', () => {
    const form = new FormData();
    form.set('file', new Blob([s.photo], { type: 'image/jpeg' }), 'price.jpg');
    form.set('type', 'PRICE_TAG');
    form.set('location_osm_id', location.location_osm_id);
    form.set('location_osm_type', location.location_osm_type);
    form.set('date', s.date);
    form.set('currency', s.currency);
    return { method: 'POST', body: form };
  });
  if (!proofRes.ok) throw new Error(`proof ${proofRes.status} ${(await proofRes.text()).slice(0, 300)}`);
  const proof = ((await proofRes.json()) as { id: number }).id;

  const body: Record<string, unknown> = {
    proof_id: proof, price: s.price, currency: s.currency, date: s.date,
    location_osm_id: s.store.osm_id, location_osm_type: location.location_osm_type, price_is_discounted: false,
  };
  if (s.kind === 'packaged') Object.assign(body, { type: 'PRODUCT', product_code: s.barcode });
  else Object.assign(body, { type: 'CATEGORY', category_tag: s.category, price_per: s.pricePer === 'kg' ? 'KILOGRAM' : 'UNIT' });
  const priceRes = await opFetch('/api/v1/prices', () => ({
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }));
  if (!priceRes.ok) throw new Error(`price ${priceRes.status} ${(await priceRes.text()).slice(0, 300)}`);
  return { proof, price: ((await priceRes.json()) as { id: number }).id };
}

function decodeBase64(b64: string): Uint8Array<ArrayBuffer> | null {
  try {
    const bin = atob(b64.replace(/^data:[^,]*,/, ''));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

const isJpeg = (b: Uint8Array) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

serve(async (req) => {
  const caller = await requireMember(req);
  if (caller instanceof Response) return caller;
  const body = await readObject(req);
  if (!body) return json({ error: 'bad_request' }, 400);

  // The household's market: its currency and country. No market, no prices.
  const { data: market } = await caller.db.from('households')
    .select('market, markets(currency, country_code)').eq('id', caller.householdId).maybeSingle();
  const m = (market as { markets?: { currency: string; country_code: string } | null } | null)?.markets ?? null;

  try {
    switch (body.action) {
      case 'stores': {
        const at = point(body.lat, body.lon);
        if (!at) return json({ error: 'bad_request' }, 400);
        return json({ stores: await nearby(at.lat, at.lon) });
      }
      case 'search': {
        const q = str(body.q);
        if (!q || q.length > 120) return json({ error: 'bad_request' }, 400);
        return json({ stores: await search(q, m?.country_code ?? null, point(body.lat, body.lon)) });
      }
      case 'product': {
        const code = str(body.barcode);
        if (!code || !isBarcode(code)) return json({ error: 'bad_request' }, 400);
        const fields = 'product_name,product_name_fr,generic_name,image_small_url,image_front_small_url,product_quantity,product_quantity_unit';
        const res = await fetch(`${OFF_PRODUCT}${code}?fields=${fields}`, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(15_000) });
        return json({ product: productFromOff(code, res.ok ? await res.json() : null) });
      }
      case 'send':
        break;
      default:
        return json({ error: 'bad_request' }, 400);
    }
  } catch (e) {
    console.error('price-sightings', body.action, e instanceof Error ? e.message : e);
    return json({ error: 'unavailable' }, 503);
  }

  // --- send ---
  if (!m) return json({ error: 'no_market' }, 409);
  const productId = str(body.product_id);
  const kind = body.kind === 'packaged' || body.kind === 'loose' ? body.kind : null;
  const price = num(body.price);
  const barcode = str(body.barcode);
  const pricePer = body.price_per === 'kg' || body.price_per === 'piece' ? body.price_per : null;
  const unitPrice = num(body.unit_price);
  const date = str(body.date);
  const s = body.store as Partial<Store> | null;
  const store = s && typeof s.osm_id === 'number' && s.osm_id > 0 && (s.osm_type === 'node' || s.osm_type === 'way' || s.osm_type === 'relation') && str(s.name)
    ? { osm_id: s.osm_id, osm_type: s.osm_type, name: str(s.name)!.slice(0, 200), address: null, distance: null } : null;
  const photo = typeof body.photo === 'string' && body.photo.length < MAX_PHOTO * 1.4 ? decodeBase64(body.photo) : null;
  if (!productId || !kind || !price || price <= 0 || price >= 100000 || !store || !date || !/^\d{4}-\d{2}-\d{2}$/.test(date)
    || (kind === 'packaged' && (!barcode || !isBarcode(barcode))) || (kind === 'loose' && !pricePer)) {
    return json({ error: 'bad_request' }, 400);
  }
  if (!photo || !isJpeg(photo)) return json({ error: 'not_a_photo' }, 415);

  // The product as the household sees it (RLS): shared or its own.
  const { data: product } = await caller.db.from('products')
    .select('id, household_id, price_category, price_unit, default_unit').eq('id', productId).maybeSingle();
  if (!product) return json({ error: 'not_found' }, 404);
  if (kind === 'loose' && !product.price_category) return json({ error: 'no_category' }, 409);
  const unit = priceUnitOf(product.price_unit, product.default_unit);

  const admin = serviceClient();
  // A few a day per person: the app's account is shared by everyone.
  const since = new Date(Date.now() - 24 * 3600_000).toISOString();
  const { count, error: countError } = await admin.from('price_sightings').select('id', { count: 'exact', head: true })
    .eq('user_id', caller.userId).gte('created_at', since);
  if (countError) {
    console.error('price-sightings count', countError.message);
    return json({ error: 'unavailable' }, 503);
  }
  if ((count ?? 0) >= DAILY_SIGHTINGS) return json({ error: 'limit' }, 429);

  // Far off the reference: held for review, not posted.
  const { data: reference } = await admin.from('product_prices').select('median, unit')
    .eq('product_id', productId).eq('market', (market as { market: string }).market).maybeSingle();
  const held = !!reference && reference.unit === unit && isOutlier(unitPrice, Number(reference.median));

  const { data: row, error } = await admin.from('price_sightings').insert({
    household_id: caller.householdId, product_id: productId, user_id: caller.userId, kind,
    barcode: kind === 'packaged' ? barcode : null, price, price_per: kind === 'loose' ? pricePer : null,
    currency: m.currency, unit_price: unitPrice && unitPrice > 0 ? unitPrice : null, unit: unitPrice && unitPrice > 0 ? unit : null,
    osm_id: store.osm_id, osm_type: store.osm_type, store_name: store.name, seen_on: date,
    status: held ? 'held' : 'sending',
  }).select('id').single();
  if (error || !row) {
    console.error('price-sightings insert', error?.message);
    return json({ error: 'unavailable' }, 503);
  }

  // "Use this price for my household": at once, whatever Open Prices says.
  if (body.use_for_household === true && unitPrice && unitPrice > 0) {
    const { error: own } = await caller.db.from('household_prices').upsert({
      household_id: caller.householdId, product_id: productId, unit, price: Math.round(unitPrice * 10000) / 10000,
    }, { onConflict: 'household_id,product_id' });
    if (own) console.error('price-sightings household price', own.message);
  }

  if (held) return json({ status: 'held' });

  try {
    const ids = await postToOpenPrices({
      kind, barcode, category: product.price_category, price, pricePer, currency: m.currency, store, date, photo,
    });
    await admin.from('price_sightings').update({ status: 'sent', off_proof_id: ids.proof, off_price_id: ids.price }).eq('id', row.id);
    return json({ status: 'sent' });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error('price-sightings open prices', message);
    await admin.from('price_sightings').update({ status: 'failed', error: message.slice(0, 500) }).eq('id', row.id);
    return json({ status: 'failed', error: message === 'not_configured' ? 'not_configured' : 'unavailable' });
  }
}, { methods: ['POST'] });
