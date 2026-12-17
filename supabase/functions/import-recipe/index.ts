// Recipe import.
//   { action: 'preview', url }  -> reads the page's schema.org Recipe data and
//                                   returns it for review (nothing is saved).
//                                   Instagram and TikTok posts have none: their
//                                   caption is read instead (logic/social.ts), and
//                                   only if that fails and the AI read is switched on
//                                   (ANTHROPIC_API_KEY and AI_IMPORT_ENABLED=true),
//                                   by Claude (ai.ts), within a daily limit per person.
//   { action: 'save', recipe }   -> normalises ingredients against the
//                                   catalogue, estimates macros from them and
//                                   saves the recipe to the caller's household.
// Pages without structured data return { error: 'no_recipe_data' }, posts whose
// caption holds no recipe { error: 'no_caption_recipe' }, and the app falls back
// to typing the recipe in. Every address fetched, share-link redirects included,
// goes through the same checks (fetchFinal).
// Previews are cached in ai_cache (per page, or per post for Instagram and
// TikTok); "no recipe here" is remembered for NEGATIVE_TTL_MS, so the same
// post isn't fetched or read by Claude again meanwhile.
//
// Secrets: IMPORT_ALLOW_UNCHECKED_DNS=true lets fetches go ahead when the
// runtime can't resolve host names (Deno.resolveDns missing or not permitted).
// Without it such fetches are refused (fetch_failed / dns_unavailable): the
// address check is what keeps imports off private networks.

import { json, readObject, requireMember, rollback, serve, serviceClient, type Caller } from '../_shared/http.ts';
import { classifyRecipe } from '../_shared/logic/classify.ts';
import { rolesOfRecipe } from '../_shared/logic/roles.ts';
import { extractJsonLdRecipe, totalMinutes, type ExtractedRecipe } from '../_shared/logic/jsonld.ts';
import {
  instagramEmbedUrl, instagramPostFromEmbed, recipeFromCaption, socialPlatform, tiktokPostFromPage,
  type SocialPlatform, type SocialPost,
} from '../_shared/logic/social.ts';
import { aiDailyLimit, aiEnabled, aiRecipeFromCaption } from './ai.ts';
import {
  decodeHtml, ipv4, isHttpUrl, isPrivateIpv4, isPrivateIpv6, isPublicHttpUrl, looksLikeHtml, photoPathAllowed, postKey,
} from './web.ts';
import { DIFFICULTIES, normaliseEquipment, type Difficulty, type Equipment } from '../_shared/logic/facets.ts';
import {
  Catalog, estimateMacros, parseIngredientLine, type CatalogEntry, type NormalisedIngredient,
} from '../_shared/logic/ingredients.ts';
import { TagCatalog, type TagEntry } from '../_shared/logic/tags.ts';

const FETCH_TIMEOUT_MS = 10_000;
const MAX_HTML_BYTES = 3_000_000;
/** Redirects followed, each checked like the first address. */
const MAX_REDIRECTS = 5;
/** How long a page or post known to hold no recipe is answered from the cache. */
const NEGATIVE_TTL_MS = 24 * 3_600_000;
/** Limits on a saved recipe (title: 200 characters). */
const MAX_LINES = 150;
const MAX_STEPS = 60;
const MAX_TAGS = 60;
const MAX_TEXT = 500;
const MAX_STEP_TEXT = 2000;
const MAX_URL = 2048;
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

class FetchError extends Error {}

let dnsUnavailableLogged = false;

/**
 * Whether the host's addresses are all public, looked up before each request
 * (a public name can point at 10.0.0.1 or the cloud metadata address). An IP
 * literal was already checked by isPublicHttpUrl. When the runtime can't
 * resolve names at all, nothing is fetched (FetchError dns_unavailable,
 * logged once) unless IMPORT_ALLOW_UNCHECKED_DNS=true; a name with no address
 * here isn't fetched.
 * What remains is DNS rebinding between this lookup and fetch's own, which
 * needs an attacker-run DNS server with a near-zero TTL.
 */
/** No lookup possible: refused, unless the owner opted out of the check. */
function unchecked(why: string): boolean {
  const allow = Deno.env.get('IMPORT_ALLOW_UNCHECKED_DNS') === 'true';
  if (!dnsUnavailableLogged) {
    console.error(`import-recipe: ${why}, host addresses can't be checked; ${allow ? 'fetching anyway (IMPORT_ALLOW_UNCHECKED_DNS)' : 'refusing to fetch'}`);
  }
  dnsUnavailableLogged = true;
  if (!allow) throw new FetchError('dns_unavailable');
  return true;
}

async function resolvesPublic(hostname: string): Promise<boolean> {
  const h = hostname.toLowerCase().replace(/\.$/, '');
  if (ipv4(h)) return true;
  const resolve = (Deno as { resolveDns?: typeof Deno.resolveDns }).resolveDns;
  if (typeof resolve !== 'function') return unchecked('Deno.resolveDns unavailable');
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
  if (a === null && aaaa === null) return unchecked('DNS lookups not permitted');
  // No address at all (or one family failing and the other empty): not fetched,
  // since fetch's own lookup could still find one this one didn't see.
  if (!(a ?? []).length && !(aaaa ?? []).length) return false;
  return (a ?? []).every((ip) => { const v4 = ipv4(ip); return !!v4 && !isPrivateIpv4(v4); })
    && (aaaa ?? []).every((ip) => !isPrivateIpv6(ip));
}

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
  const contentType = res.headers.get('Content-Type');
  const type = (contentType ?? '').split(';')[0].trim().toLowerCase();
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
  // No Content-Type at all: read only if it starts like an HTML page.
  if (!type && !looksLikeHtml(all)) throw new FetchError('not_html');
  return { html: decodeHtml(all, contentType), url };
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

type Admin = ReturnType<typeof serviceClient>;
/** A preview's cache kind when the page or post holds no recipe: kept NEGATIVE_TTL_MS, answered with this error. */
const NONE_KINDS: Record<string, string> = { jsonld_none: 'no_recipe_data', social_none: 'no_caption_recipe' };

/**
 * A preview read before (ai_cache), as the app gets it; null when there is
 * none, it is a "no recipe" older than NEGATIVE_TTL_MS, or the cache can't be read.
 */
async function fromCache(admin: Admin, hash: string): Promise<Response | null> {
  const { data, error } = await admin.from('ai_cache').select('result, kind, created_at').eq('input_hash', hash).maybeSingle();
  if (error) console.warn('ai_cache', error.message); // just read the page again
  if (!data) return null;
  const none = NONE_KINDS[data.kind as string];
  if (!none) return json({ recipe: data.result, cached: true });
  return Date.now() - Date.parse(data.created_at as string) < NEGATIVE_TTL_MS ? json({ error: none, cached: true }, 422) : null;
}

/** Keeps a preview (or a "no recipe") for next time under each key; a failed write only costs a second read. */
async function toCache(admin: Admin, hashes: string[], kind: string, result: unknown): Promise<void> {
  const rows = [...new Set(hashes)].map((input_hash) => ({ input_hash, kind, result, created_at: new Date().toISOString() }));
  const { error } = await admin.from('ai_cache').upsert(rows);
  if (error) console.warn('ai_cache upsert', error.message);
}

/** A post's recipe from its caption: the plain parser first, then Claude if it's switched on and the person has reads left today. */
async function previewSocial(platform: SocialPlatform, url: string, admin: Admin, userId: string): Promise<Response> {
  // Keyed on the post, not the link as typed: a query string can't make it a new one.
  const hashes = [await sha256(`post:${postKey(platform, url)}`)];
  const cached = await fromCache(admin, hashes[0]);
  if (cached) return cached;

  let read: Awaited<ReturnType<typeof readSocialPost>>;
  try {
    read = await readSocialPost(platform, url);
  } catch (e) {
    return fetchFailure(e, 'readSocialPost');
  }
  // A share link resolved to its post: that post's entry too, whichever link comes next.
  const resolved = await sha256(`post:${postKey(platform, read.url)}`);
  if (resolved !== hashes[0]) {
    const known = await fromCache(admin, resolved);
    if (known) {
      if (known.ok) await toCache(admin, hashes, 'social', (await known.clone().json()).recipe);
      return known;
    }
    hashes.push(resolved);
  }
  const none = async () => {
    await toCache(admin, hashes, 'social_none', { error: 'no_caption_recipe' });
    return json({ error: 'no_caption_recipe' }, 422);
  };
  const { post } = read;
  if (!post) return none();

  let extracted: ExtractedRecipe | null = null;
  let readBy: 'caption' | 'ai' = 'caption';
  let check = false;
  /** Whether "no recipe" is a settled answer worth remembering (not a failed or skipped AI read). */
  let settled = true;
  const parsed = recipeFromCaption(post.caption, post.imageUrl);
  if (parsed) {
    const { loose, ...rest } = parsed;
    extracted = rest;
    check = loose;
  }
  // A caption the parser can't lay out, or one whose method it had to guess at.
  if ((!extracted || check) && aiEnabled()) {
    const { data: allowed, error: quotaErr } = await admin.rpc('take_edge_quota', {
      p_subject: userId, p_kind: 'ai_import', p_limit: aiDailyLimit(),
    });
    if (quotaErr) console.error('take_edge_quota', quotaErr.message); // no AI rather than an unmetered one
    if (allowed === true) {
      const ai = await aiRecipeFromCaption(post.caption, post.imageUrl, parsed?.tags ?? []);
      if ('recipe' in ai) {
        extracted = ai.recipe;
        readBy = 'ai';
        check = true;
      } else if ('failed' in ai) settled = false;
    } else {
      settled = false;
      console.warn('import-recipe: AI read skipped (daily limit reached or quota unavailable)');
    }
  }
  if (!extracted) return settled ? none() : json({ error: 'no_caption_recipe' }, 422);

  const recipe = {
    ...extracted, source_url: read.url, source_type: platform, source_name: post.author, read_by: readBy, check,
  };
  await toCache(admin, hashes, readBy === 'ai' ? 'social_ai' : 'social', recipe);
  return json({ recipe, cached: false });
}

/**
 * The item for a line the person marked as new: as the app adds one
 * (create_household_product), so a name the catalogue or the household already
 * has (any case or accents, or an alias) lands on that item instead of a copy.
 */
async function createItem(caller: Caller, name: string): Promise<{ id: string | null; created: boolean }> {
  const proposed = crypto.randomUUID();
  const { data, error } = await caller.db.rpc('create_household_product', {
    p_id: proposed, p_name: name, p_aisle: 'other',
  });
  if (error) throw error;
  const id = (data as string | null) ?? null;
  // The id we proposed comes back only when a new item was made (else: the existing one's).
  return { id, created: id === proposed };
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

/** Whether a save body is within the limits (lines, steps, tags, address lengths): else a 400 too_large. */
function withinLimits(r: SaveBody): boolean {
  return r.ingredients.length <= MAX_LINES && (r.steps?.length ?? 0) <= MAX_STEPS && (r.tags?.length ?? 0) <= MAX_TAGS
    && [r.source_url, r.image_url, r.image_source_url].every((u) => !u || u.length <= MAX_URL);
}

/** Text cut to a length (whole characters, not UTF-16 halves). */
const cut = (s: string, max: number) => (s.length <= max ? s : [...s].slice(0, max).join(''));
const cutOpt = (s: string | null | undefined, max = MAX_TEXT) => (s == null ? s : cut(s, max));

/** Strings cut to their limits: a pasted novel is not a step. */
function trimmed(r: SaveBody): SaveBody {
  return {
    ...r,
    ingredients: r.ingredients.map((i) => ({ ...i, text: cut(i.text, MAX_TEXT), original_text: cutOpt(i.original_text) })),
    steps: r.steps?.map((x) => cut(x, MAX_STEP_TEXT)),
    tags: r.tags?.map((x) => cut(x, 80)),
    language: cutOpt(r.language, 8),
    source_name: cutOpt(r.source_name),
    cuisine: cutOpt(r.cuisine, 80),
  };
}

async function preview(body: Record<string, unknown>, caller: Caller): Promise<Response> {
  if (!isPublicHttpUrl(body.url)) return json({ error: 'bad_url' }, 400);
  if (body.url.length > MAX_URL) return json({ error: 'bad_url' }, 400);
  const admin = serviceClient();
  const url = body.url.trim();
  const platform = socialPlatform(url);
  if (platform) return previewSocial(platform, url, admin, caller.userId);
  // The fragment never reaches the site; the query can (?id=123), so it stays in the key.
  const hash = await sha256(`jsonld:${url.split('#')[0]}`);
  const cached = await fromCache(admin, hash);
  if (cached) return cached;

  let html: string;
  try {
    html = await fetchPage(url);
  } catch (e) {
    return fetchFailure(e, 'fetchPage');
  }
  const extracted = extractJsonLdRecipe(html, url);
  if (!extracted) {
    await toCache(admin, [hash], 'jsonld_none', { error: 'no_recipe_data' });
    return json({ error: 'no_recipe_data' }, 422);
  }
  const recipe = { ...extracted, source_url: url, source_type: 'web' };
  await toCache(admin, [hash], 'jsonld', recipe);
  return json({ recipe, cached: false });
}

async function save(caller: Caller, body: SaveBody): Promise<Response> {
  if (!withinLimits(body)) return json({ error: 'too_large' }, 400);
  // A photo someone added (photo-upload) sits under their household: never point at another's.
  if (!photoPathAllowed(body.image_url, caller.householdId)) return json({ error: 'invalid_photo' }, 400);
  if ([body.source_url, body.image_source_url].some((u) => u && !isHttpUrl(u))) return json({ error: 'bad_url' }, 400);
  const r = trimmed(body);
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

  // Items this save made, removed again if the recipe isn't saved after all.
  const createdItems: string[] = [];
  const undoItems = async () => {
    for (const id of createdItems) await rollback(caller.db, 'products', id);
  };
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
      let item: Awaited<ReturnType<typeof createItem>>;
      try {
        item = await createItem(caller, parsed.name);
      } catch (e) {
        await undoItems();
        throw e;
      }
      productId = item.id;
      if (item.created && item.id) createdItems.push(item.id);
    } else {
      norm = catalog.normalise(parsed); // the database links it to an item on insert
    }
    // Stored as typed ("1½ cups", "8 oz", "200 g"): each reader sees it in their own system
    // (amountIn in logic/measures.ts, public.amount_in() in the database).
    ingredients.push({ ...norm, guessed: !!i.guessed, optional: !!i.optional, original_text: i.original_text?.trim() || null, product_id: productId });
  }
  const macros = estimateMacros(ingredients, servings);
  const language = r.language === 'fr' || r.language === 'it' ? r.language : 'en';
  const tags = await saveTags(caller, r.tags ?? [], language);
  if (!tags) {
    await undoItems();
    return json({ error: 'unavailable' }, 503);
  }
  const minutes = (v: number | null | undefined) => (typeof v === 'number' && v >= 0 ? Math.round(v) : null);
  const prepMin = minutes(r.prep_min);
  const cookMin = minutes(r.cook_min);
  const totalMin = totalMinutes(minutes(r.total_min), prepMin, cookMin);
  const steps = (r.steps ?? []).map((x) => x.trim()).filter(Boolean);
  const difficulty = r.difficulty && DIFFICULTIES.includes(r.difficulty) ? r.difficulty : null;
  const equipment = r.equipment ? normaliseEquipment(r.equipment) : null;

  // Nothing to store: the classification is worked out wherever it's used. It's returned so the
  // app can show what the recipe was understood as (logic/classify.ts).
  const classification = classifyRecipe({
    titles: [r.title], servings, tags, cuisine: r.cuisine ?? null, steps,
    prepMin, cookMin, totalMin, difficulty, equipment,
    ingredients,
  });
  // What each line does in the dish, from the rules (logic/roles.ts): stored with role_source 'rule'.
  const roles = rolesOfRecipe({
    title: r.title, steps, servings, starchIsDish: classification.parts?.starch_is_dish, ingredients,
  });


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
    whole: roles.whole,
    whole_source: 'rule',
    created_by: caller.userId,
  }).select('id').single();
  if (error) {
    await undoItems();
    if (error.code === '23505') return json({ error: 'already_imported' }, 409);
    console.error('recipes insert', error.message);
    return json({ error: 'save_failed' }, 500);
  }

  const { error: ingErr } = await caller.db.from('recipe_ingredients').insert(ingredients.map((i, position) => ({
    recipe_id: saved.id, position, name: i.name, quantity: i.quantity, unit: i.unit,
    aisle: i.aisle, is_staple: i.is_staple, guessed: i.guessed, optional: i.optional, raw_text: i.raw_text, original_text: i.original_text,
    product_id: i.product_id, role: roles.roles[position], role_source: 'rule',
  })));
  if (ingErr) {
    console.error('recipe_ingredients insert', ingErr.message);
    await rollback(caller.db, 'recipes', saved.id);
    await undoItems();
    return json({ error: 'save_failed' }, 500);
  }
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
  const body = await readObject(req);
  if (!body) return json({ error: 'bad_body' }, 400);

  if (body.action === 'preview') return await preview(body, caller);
  if (body.action === 'save') {
    const r = body.recipe;
    if (!isSaveBody(r)) return json({ error: 'bad_fields' }, 400);
    if (!r.title.trim() || r.ingredients.length === 0) return json({ error: 'missing_fields' }, 400);
    return await save(caller, r);
  }
  return json({ error: 'unknown_action' }, 400);
}, { methods: ['POST'] });
