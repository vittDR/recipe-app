// Recipe import.
//   { action: 'preview', url }  -> reads the page's schema.org Recipe data and
//                                   returns it for review (nothing is saved).
//                                   Instagram and TikTok posts have none: their
//                                   caption is read instead (logic/social.ts); if it
//                                   holds no recipe but links to one ("full recipe:
//                                   myblog.com/pasta"), that page; and only if both
//                                   fail and ANTHROPIC_API_KEY is set, Claude (ai.ts).
//   { action: 'save', recipe }   -> normalises ingredients against the
//                                   catalogue, estimates macros from them and
//                                   saves the recipe to the caller's household.
// Pages without structured data return { error: 'no_recipe_data' }, posts whose
// caption holds no recipe { error: 'no_caption_recipe' }, and the app falls back
// to typing the recipe in. Every address fetched, share-link redirects included,
// goes through the same checks (fetchFinal).

import { json, requireMember, serve, serviceClient, type Caller } from '../_shared/http.ts';
import { classifyRecipe } from '../_shared/logic/classify.ts';
import { extractJsonLdRecipe, totalMinutes, type ExtractedRecipe } from '../_shared/logic/jsonld.ts';
import {
  captionTags, instagramEmbedUrl, instagramPostFromEmbed, linkedPagesFromCaption, recipeFromCaption, socialPlatform, tiktokPostFromPage,
  type SocialPlatform, type SocialPost,
} from '../_shared/logic/social.ts';
import { aiEnabled, aiRecipeFromCaption } from './ai.ts';
import { DIFFICULTIES, normaliseEquipment, type Difficulty, type Equipment } from '../_shared/logic/facets.ts';
import {
  Catalog, estimateMacros, parseIngredientLine, toMetric, type CatalogEntry, type NormalisedIngredient,
} from '../_shared/logic/ingredients.ts';
import { productKey } from '../_shared/logic/products.ts';
import { TagCatalog, type TagEntry } from '../_shared/logic/tags.ts';

const FETCH_TIMEOUT_MS = 10_000;
const MAX_HTML_BYTES = 3_000_000;
/** Redirects followed, each checked like the first address. */
const MAX_REDIRECTS = 5;
type Source = 'web' | 'instagram' | 'tiktok' | 'photo' | 'typed' | 'ai';

interface SaveBody {
  title: string;
  source_type?: Source;
  source_url?: string | null;
  image_url?: string | null;
  servings?: number | null;
  /** Start to plate, including marinating and resting. Defaults to prep + cook. */
  total_min?: number | null;
  /** Hands-on preparation. */
  prep_min?: number | null;
  /** On the hob, in the oven or on the grill; 0 for no-cook dishes. */
  cook_min?: number | null;
  steps?: string[];
  tags?: string[];
  language?: string | null;
  source_name?: string | null;
  /** Yield the source was written for, when `ingredients` were scaled to `servings`. */
  original_servings?: number | null;
  cuisine?: string | null;
  image_source_url?: string | null;
  difficulty?: Difficulty | null;
  /** { pots, oven, special }: see logic/facets.ts. */
  equipment?: Equipment | null;
  /** Written by an AI rather than taken from a source. */
  ai_generated_recipe?: boolean;
  /** Lines as typed or reviewed; `guessed` marks amounts the person was unsure about.
   *  `original_text` is the source's unscaled line, kept for reference only.
   *  `optional` marks a line the dish works without (a garnish, cheese on top).
   *  `product_id` is the item the person picked or accepted; `new_item` asks for a
   *  new household item even if a name matches. Neither: matched on save. */
  ingredients: {
    text: string; original_text?: string | null; guessed?: boolean; optional?: boolean;
    product_id?: string | null; new_item?: boolean;
  }[];
}

async function sha256(s: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** An IPv4 address written as one ("10.0.0.1"), as its four numbers. */
function ipv4(h: string): number[] | null {
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  return parts.every((n) => n <= 255) ? parts : null;
}

function isPrivateIpv4([a, b]: number[]): boolean {
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

/** An IPv6 address that isn't on the public internet: loopback, unspecified, unique-local, link-local, mapped/translated IPv4. */
function isPrivateIpv6(addr: string): boolean {
  const a = addr.toLowerCase();
  if (a === '::' || a === '::1') return true;
  const mapped = a.match(/^(?:::ffff:|64:ff9b::)(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) {
    const v4 = ipv4(mapped[1]);
    return !v4 || isPrivateIpv4(v4);
  }
  if (a.startsWith('::ffff:') || a.startsWith('64:ff9b:')) return true; // mapped, written in hex: refuse
  const first = parseInt(a.split(':')[0] || '0', 16);
  return (first & 0xfe00) === 0xfc00 // fc00::/7
    || (first & 0xffc0) === 0xfe80 // fe80::/10
    || (first & 0xff00) === 0xff00; // multicast
}

let dnsUnavailableLogged = false;

/**
 * Whether the host's addresses are all public, looked up before each request
 * (a public name can point at 10.0.0.1 or the cloud metadata address). An IP
 * literal was already checked by isPublicHttpUrl. When the runtime can't
 * resolve names at all, the request goes ahead (logged once) rather than
 * breaking every import; a name with no address here isn't fetched.
 * What remains is DNS rebinding between this lookup and fetch's own, which
 * needs an attacker-run DNS server with a near-zero TTL.
 */
async function resolvesPublic(hostname: string): Promise<boolean> {
  const h = hostname.toLowerCase().replace(/\.$/, '');
  if (ipv4(h)) return true;
  const resolve = (Deno as { resolveDns?: typeof Deno.resolveDns }).resolveDns;
  if (typeof resolve !== 'function') {
    if (!dnsUnavailableLogged) console.warn('import-recipe: Deno.resolveDns unavailable, host addresses not checked');
    dnsUnavailableLogged = true;
    return true;
  }
  const lookup = async (type: 'A' | 'AAAA'): Promise<string[] | null> => {
    try {
      return await resolve(h, type);
    } catch (e) {
      if (e instanceof Deno.errors.NotFound) return [];
      const name = (e as Error)?.name;
      if (name === 'PermissionDenied' || name === 'NotCapable' || name === 'NotSupported') return null;
      return []; // no such record, timeout…: nothing to check for this family
    }
  };
  const [a, aaaa] = await Promise.all([lookup('A'), lookup('AAAA')]);
  if (a === null && aaaa === null) {
    if (!dnsUnavailableLogged) console.warn('import-recipe: DNS lookups not permitted, host addresses not checked');
    dnsUnavailableLogged = true;
    return true;
  }
  // No address at all (or one family failing and the other empty): not fetched,
  // since fetch's own lookup could still find one this one didn't see.
  if (!(a ?? []).length && !(aaaa ?? []).length) return false;
  return (a ?? []).every((ip) => { const v4 = ipv4(ip); return !!v4 && !isPrivateIpv4(v4); })
    && (aaaa ?? []).every((ip) => !isPrivateIpv6(ip));
}

/**
 * Public http(s) pages only: no localhost, internal names or private-network
 * addresses (the URL parser has already turned "0x7f.1" or "2130706433" into
 * 127.0.0.1). The name's addresses are checked separately, before each
 * request (resolvesPublic).
 */
function isPublicHttpUrl(s: unknown): s is string {
  if (typeof s !== 'string') return false;
  try {
    const u = new URL(s.trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    if (u.username || u.password) return false;
    const h = u.hostname.toLowerCase().replace(/\.$/, '');
    // No IPv6 literals at all (::1, fc00::/7, fe80::/10, ::ffff:10.0.0.1…): recipe sites have names.
    if (h.startsWith('[') || h.includes(':')) return false;
    const v4 = ipv4(h);
    if (v4) return !isPrivateIpv4(v4);
    if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return false;
    return h.includes('.');
  } catch {
    return false;
  }
}

class FetchError extends Error {}

async function fetchPage(url: string): Promise<string> {
  return (await fetchFinal(url)).html;
}

/**
 * The page's HTML and the address it ended on (share links redirect to the
 * post): redirects followed by hand so every hop is checked, the body read up
 * to MAX_HTML_BYTES (the rest is never downloaded), HTML only.
 */
async function fetchFinal(start: string): Promise<{ html: string; url: string }> {
  const signal = AbortSignal.timeout(FETCH_TIMEOUT_MS);
  let url = start;
  let res: Response | null = null;
  for (let hop = 0; ; hop++) {
    if (!(await resolvesPublic(new URL(url).hostname))) throw new FetchError('private_address');
    res = await fetch(url, {
      redirect: 'manual',
      signal,
      headers: {
        // Some recipe sites serve JSON-LD only to browser-like agents.
        'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
        'Accept': 'text/html,application/xhtml+xml',
        'Accept-Language': 'fr-FR,fr;q=0.9,en;q=0.8',
      },
    });
    if (res.status < 300 || res.status >= 400) break;
    await res.body?.cancel();
    const location = res.headers.get('Location');
    if (!location || hop >= MAX_REDIRECTS) throw new FetchError('too_many_redirects');
    let next: string;
    try {
      next = new URL(location, url).href;
    } catch {
      throw new FetchError('bad_redirect');
    }
    if (!isPublicHttpUrl(next)) throw new FetchError('bad_redirect');
    url = next;
  }
  if (!res.ok) {
    await res.body?.cancel();
    throw new FetchError(`status_${res.status}`);
  }
  const type = (res.headers.get('Content-Type') ?? '').split(';')[0].trim().toLowerCase();
  if (type && type !== 'text/html' && type !== 'application/xhtml+xml') {
    await res.body?.cancel();
    throw new FetchError('not_html');
  }
  if (!res.body) return { html: '', url };
  // Up to the cap; a longer page is cut there (JSON-LD is in the head), not downloaded whole.
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  while (bytes < MAX_HTML_BYTES) {
    const { done, value } = await reader.read();
    if (done) break;
    const take = value.subarray(0, MAX_HTML_BYTES - bytes);
    chunks.push(take);
    bytes += take.length;
  }
  await reader.cancel().catch(() => {});
  const all = new Uint8Array(bytes);
  let at = 0;
  for (const c of chunks) { all.set(c, at); at += c.length; }
  return { html: new TextDecoder().decode(all), url };
}

/** The post's caption, picture and author, and the post's own address. */
async function readSocialPost(platform: SocialPlatform, url: string): Promise<{ post: SocialPost | null; url: string }> {
  if (platform === 'tiktok') {
    // vm.tiktok.com short links redirect to the video page, which carries the caption.
    const page = await fetchFinal(url);
    const canonical = page.url.split('?')[0];
    return { post: tiktokPostFromPage(page.html), url: socialPlatform(canonical) ? canonical : url };
  }
  // instagram.com/share/… links only say which post once followed.
  let embed = instagramEmbedUrl(url);
  if (!embed) embed = instagramEmbedUrl((await fetchFinal(url)).url);
  if (!embed) return { post: null, url };
  const post = instagramPostFromEmbed(await fetchPage(embed));
  return { post, url: embed.replace(/embed\/captioned\/$/, '') };
}

/** A code the app can show for a failed fetch, never the error's text (it can carry internal addresses). */
function fetchFailure(e: unknown, where: string): Response {
  const detail = e instanceof FetchError ? e.message : e instanceof DOMException && e.name === 'TimeoutError' ? 'timeout' : 'network';
  if (!(e instanceof FetchError)) console.warn(where, String(e));
  return json({ error: 'fetch_failed', detail }, 502);
}

/**
 * The recipe on a page the caption links to, and that page's address: the first
 * link with schema.org Recipe data. Each fetch goes through the same checks as
 * any import (fetchFinal); a link that fails is skipped, never an error.
 */
async function recipeFromLinkedPage(caption: string): Promise<{ recipe: ExtractedRecipe; url: string } | null> {
  for (const link of linkedPagesFromCaption(caption)) {
    if (!isPublicHttpUrl(link)) continue;
    try {
      const page = await fetchFinal(link);
      // A short link can land back on Instagram or TikTok: that's not a recipe page.
      if (socialPlatform(page.url)) continue;
      const recipe = extractJsonLdRecipe(page.html, page.url);
      if (recipe) return { recipe, url: page.url };
    } catch (e) {
      if (!(e instanceof FetchError)) console.warn('recipeFromLinkedPage', String(e));
    }
  }
  return null;
}

/** A post's recipe from its caption: the plain parser first, then a page the caption links to, then Claude if it's set up. */
async function previewSocial(platform: SocialPlatform, url: string, admin: ReturnType<typeof serviceClient>): Promise<Response> {
  const hash = await sha256(`social:${url}`);
  const { data: cached, error: cacheErr } = await admin.from('ai_cache').select('result').eq('input_hash', hash).maybeSingle();
  if (cacheErr) console.warn('ai_cache', cacheErr.message);
  if (cached) return json({ recipe: cached.result, cached: true });

  let read: Awaited<ReturnType<typeof readSocialPost>>;
  try {
    read = await readSocialPost(platform, url);
  } catch (e) {
    return fetchFailure(e, 'readSocialPost');
  }
  const { post } = read;
  if (!post) return json({ error: 'no_caption_recipe' }, 422);

  let extracted: ExtractedRecipe | null = null;
  let readBy: 'caption' | 'link' | 'ai' = 'caption';
  let check = false;
  let linkedUrl: string | null = null;
  const parsed = recipeFromCaption(post.caption, post.imageUrl);
  if (parsed) {
    const { loose, ...rest } = parsed;
    extracted = rest;
    check = loose;
  }
  // A caption that says where the recipe is: that page's structured data beats a
  // loose reading of the caption, and costs nothing, so it comes before Claude.
  if (!extracted || check) {
    const linked = await recipeFromLinkedPage(post.caption);
    if (linked) {
      const { recipe: page, url: pageUrl } = linked;
      // The post's cover when the page has no picture; the post's hashtags as well as the page's tags.
      extracted = {
        ...page,
        imageUrl: page.imageUrl ?? post.imageUrl,
        tags: [...new Set([...page.tags, ...captionTags(post.caption)])],
      };
      readBy = 'link';
      check = false;
      linkedUrl = pageUrl;
    }
  }
  // A caption the parser can't lay out, or one whose method it had to guess at.
  if ((!extracted || check) && aiEnabled()) {
    const ai = await aiRecipeFromCaption(post.caption, post.imageUrl, parsed?.tags ?? []);
    if (ai) {
      extracted = ai;
      readBy = 'ai';
      check = true;
    }
  }
  if (!extracted) return json({ error: 'no_caption_recipe' }, 422);

  // The post stays the source (sharing it again finds the same recipe); linked_url
  // says which page the recipe was read from.
  const recipe = {
    ...extracted, source_url: read.url, source_type: platform, source_name: post.author, read_by: readBy, check,
    linked_url: linkedUrl,
  };
  const kind = readBy === 'ai' ? 'social_ai' : readBy === 'link' ? 'social_link' : 'social';
  const { error: storeErr } = await admin.from('ai_cache').upsert({ input_hash: hash, kind, result: recipe });
  if (storeErr) console.warn('ai_cache upsert', storeErr.message);
  return json({ recipe, cached: false });
}

/** A household item named after the line, or the one it already has with that name. */
async function createItem(caller: Caller, name: string): Promise<string | null> {
  const { data, error } = await caller.db.from('products')
    .insert({ household_id: caller.householdId, name_fr: name, created_by: caller.userId })
    .select('id').single();
  if (!error) return data.id as string;
  // Same name already (any case or accents): use it.
  const { data: own, error: ownErr } = await caller.db.from('products').select('id, name_fr').eq('household_id', caller.householdId);
  if (ownErr) throw ownErr;
  return (own ?? []).find((p) => productKey(p.name_fr) === productKey(name))?.id ?? null;
}

/** The recipe's tags as catalogue names; words the catalogue doesn't know become
 *  the household's own tags, labelled in the language they were written in. */
async function saveTags(caller: Caller, raw: string[], language: string): Promise<string[] | null> {
  const { data, error } = await caller.db.from('tag_catalog').select('*'); // shared + the household's own (RLS)
  if (error) {
    console.error('tag_catalog', error.message);
    return null;
  }
  const { tags, unknown } = new TagCatalog((data ?? []) as TagEntry[]).normalise(raw);
  if (unknown.length) {
    const label = (n: string) => n.charAt(0).toUpperCase() + n.slice(1);
    const { error: upsertErr } = await caller.db.from('tag_catalog').upsert(unknown.map((name) => ({
      household_id: caller.householdId, name,
      name_en: language === 'en' ? label(name) : null,
      name_fr: language === 'fr' ? label(name) : null,
    })), { onConflict: 'household_id,name', ignoreDuplicates: true });
    if (upsertErr) {
      console.error('tag_catalog upsert', upsertErr.message);
      return null;
    }
  }
  return tags;
}

const SOURCES: Source[] = ['web', 'instagram', 'tiktok', 'photo', 'typed', 'ai'];
const isOptString = (v: unknown): v is string | null | undefined => v == null || typeof v === 'string';
const isOptNumber = (v: unknown): v is number | null | undefined => v == null || (typeof v === 'number' && Number.isFinite(v));
const isStringArray = (v: unknown): v is string[] | undefined => v === undefined || (Array.isArray(v) && v.every((x) => typeof x === 'string'));

/** Whether a save body has the shape SaveBody says: anything else is a 400, not a TypeError. */
function isSaveBody(r: unknown): r is SaveBody {
  if (!r || typeof r !== 'object') return false;
  const b = r as Record<string, unknown>;
  return typeof b.title === 'string'
    && Array.isArray(b.ingredients)
    && b.ingredients.every((i) => i && typeof i === 'object'
      && typeof (i as Record<string, unknown>).text === 'string'
      && isOptString((i as Record<string, unknown>).original_text)
      && isOptString((i as Record<string, unknown>).product_id))
    && (b.source_type === undefined || SOURCES.includes(b.source_type as Source))
    && ['source_url', 'image_url', 'language', 'source_name', 'cuisine', 'image_source_url', 'difficulty'].every((k) => isOptString(b[k]))
    && ['servings', 'total_min', 'prep_min', 'cook_min', 'original_servings'].every((k) => isOptNumber(b[k]))
    && isStringArray(b.steps) && isStringArray(b.tags);
}

async function preview(body: Record<string, unknown>): Promise<Response> {
  if (!isPublicHttpUrl(body.url)) return json({ error: 'bad_url' }, 400);
  const admin = serviceClient();
  const url = body.url.trim();
  const platform = socialPlatform(url);
  if (platform) return previewSocial(platform, url, admin);
  const hash = await sha256(`jsonld:${url}`);
  const { data: cached, error: cacheErr } = await admin.from('ai_cache').select('result').eq('input_hash', hash).maybeSingle();
  if (cacheErr) console.warn('ai_cache', cacheErr.message); // just read the page again
  if (cached) return json({ recipe: cached.result, cached: true });

  let html: string;
  try {
    html = await fetchPage(url);
  } catch (e) {
    return fetchFailure(e, 'fetchPage');
  }
  const extracted = extractJsonLdRecipe(html, url);
  if (!extracted) return json({ error: 'no_recipe_data' }, 422);
  const recipe = { ...extracted, source_url: url, source_type: 'web' };
  const { error: storeErr } = await admin.from('ai_cache').upsert({ input_hash: hash, kind: 'jsonld', result: recipe });
  if (storeErr) console.warn('ai_cache upsert', storeErr.message);
  return json({ recipe, cached: false });
}

async function save(caller: Caller, r: SaveBody): Promise<Response> {
  const admin = serviceClient();
  const { data: entries, error: catalogErr } = await admin.from('ingredient_catalog').select('*');
  if (catalogErr) {
    // Without the catalogue every line would be saved unmatched, with no macros.
    console.error('ingredient_catalog', catalogErr.message);
    return json({ error: 'unavailable' }, 503);
  }
  const catalog = new Catalog((entries ?? []) as CatalogEntry[]);
  const byName = new Map(((entries ?? []) as CatalogEntry[]).map((e) => [e.name, e]));
  const servings = r.servings && r.servings > 0 ? r.servings : 2;
  const lines = r.ingredients.filter((i) => i.text.trim());

  // Items picked in the app; RLS hides other households' items.
  const ids = [...new Set(lines.map((i) => i.product_id).filter(Boolean))] as string[];
  const { data: picked, error: pickedErr } = ids.length
    ? await caller.db.from('products').select('id, name_fr, ingredient, default_aisle').in('id', ids)
    : { data: [], error: null };
  if (pickedErr) {
    console.error('products', pickedErr.message);
    return json({ error: 'unavailable' }, 503);
  }
  const products = new Map((picked ?? []).map((p) => [p.id as string, p]));

  const ingredients: (NormalisedIngredient & {
    guessed: boolean; optional: boolean; original_text: string | null; product_id: string | null;
  })[] = [];
  for (const i of lines) {
    const parsed = parseIngredientLine(i.text);
    const product = i.product_id ? products.get(i.product_id) : undefined;
    let norm: NormalisedIngredient;
    let productId: string | null = product?.id ?? null;
    const entry = product?.ingredient ? byName.get(product.ingredient) : undefined;
    if (entry) {
      norm = { ...parsed, name: entry.name, aisle: entry.default_aisle, is_staple: entry.is_staple, catalog: entry };
    } else if (product) {
      norm = { ...parsed, name: product.name_fr, aisle: product.default_aisle, is_staple: false };
    } else if (i.new_item && parsed.name) {
      norm = { ...parsed, aisle: 'other', is_staple: false };
      productId = await createItem(caller, parsed.name);
    } else {
      norm = catalog.normalise(parsed); // the database links it to an item on insert
    }
    // Stored in metric, once the ingredient is known: "8 oz" as 225 g, "1 cup flour" as 125 g,
    // "1 cup milk" as 250 ml (the line as written stays in raw_text).
    norm = { ...norm, ...toMetric(norm.quantity, norm.unit, norm.catalog ?? entry) };
    ingredients.push({ ...norm, guessed: !!i.guessed, optional: !!i.optional, original_text: i.original_text?.trim() || null, product_id: productId });
  }
  const macros = estimateMacros(ingredients, servings);
  const language = r.language === 'fr' || r.language === 'it' ? r.language : 'en';
  const tags = await saveTags(caller, r.tags ?? [], language);
  if (!tags) return json({ error: 'unavailable' }, 503);
  const minutes = (v: number | null | undefined) => (typeof v === 'number' && v >= 0 ? Math.round(v) : null);
  const prepMin = minutes(r.prep_min);
  const cookMin = minutes(r.cook_min);
  const totalMin = totalMinutes(minutes(r.total_min), prepMin, cookMin);
  const steps = (r.steps ?? []).map((x) => x.trim()).filter(Boolean);
  const difficulty = r.difficulty && DIFFICULTIES.includes(r.difficulty) ? r.difficulty : null;
  const equipment = r.equipment ? normaliseEquipment(r.equipment) : null;

  const { data: saved, error } = await caller.db.from('recipes').insert({
    household_id: caller.householdId,
    title: r.title.trim().slice(0, 200),
    source_type: r.source_type ?? (r.source_url ? 'web' : 'typed'),
    source_url: r.source_url ?? null,
    image_path: r.image_url ?? null,
    servings,
    total_min: totalMin,
    prep_min: prepMin,
    cook_min: cookMin,
    steps,
    tags,
    kcal_per_serving: macros.kcalPerServing,
    protein_g_per_serving: macros.proteinGPerServing,
    macros_estimated: macros.estimated,
    language,
    source_name: r.source_name?.trim() || null,
    original_servings: r.original_servings && r.original_servings > 0 ? r.original_servings : null,
    cuisine: r.cuisine?.toLowerCase().trim() || null,
    image_source_url: r.image_source_url ?? null,
    difficulty,
    equipment,
    ai_generated_recipe: !!r.ai_generated_recipe,
    created_by: caller.userId,
  }).select('id').single();
  if (error) {
    if (error.code === '23505') return json({ error: 'already_imported' }, 409);
    console.error('recipes insert', error.message);
    return json({ error: 'save_failed' }, 500);
  }

  const { error: ingErr } = await caller.db.from('recipe_ingredients').insert(ingredients.map((i, position) => ({
    recipe_id: saved.id, position, name: i.name, quantity: i.quantity, unit: i.unit,
    aisle: i.aisle, is_staple: i.is_staple, guessed: i.guessed, optional: i.optional, raw_text: i.raw_text, original_text: i.original_text,
    product_id: i.product_id,
  })));
  if (ingErr) {
    console.error('recipe_ingredients insert', ingErr.message);
    const { error: cleanupErr } = await caller.db.from('recipes').delete().eq('id', saved.id);
    // Left behind with no ingredients: say so in the logs, someone has to remove it.
    if (cleanupErr) console.error('recipes cleanup', saved.id, cleanupErr.message);
    return json({ error: 'save_failed' }, 500);
  }
  // Nothing to store: the classification is worked out wherever it's used. It's returned so the
  // app can show what the recipe was understood as (logic/classify.ts).
  const classification = classifyRecipe({
    titles: [r.title], servings, tags, cuisine: r.cuisine ?? null, steps,
    prepMin, cookMin, totalMin, difficulty, equipment,
    ingredients,
  });
  return json({
    recipe_id: saved.id,
    macros_estimated: macros.estimated,
    unknown_ingredients: macros.unknown,
    classification,
  });
}

serve(async (req) => {
  const caller = await requireMember(req);
  if (caller instanceof Response) return caller;
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') return json({ error: 'bad_body' }, 400);

  if (body.action === 'preview') return await preview(body);
  if (body.action === 'save') {
    const r = body.recipe;
    if (!isSaveBody(r)) return json({ error: 'bad_fields' }, 400);
    if (!r.title.trim() || r.ingredients.length === 0) return json({ error: 'missing_fields' }, 400);
    return await save(caller, r);
  }
  return json({ error: 'unknown_action' }, 400);
});
