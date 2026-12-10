// Recipe import.
//   { action: 'preview', url }  -> reads the page's schema.org Recipe data and
//                                   returns it for review (nothing is saved).
//                                   Instagram and TikTok posts have none: their
//                                   caption is read instead (logic/social.ts), and
//                                   only if that fails and ANTHROPIC_API_KEY is set,
//                                   by Claude (ai.ts).
//   { action: 'save', recipe }   -> normalises ingredients against the
//                                   catalogue, estimates macros from them and
//                                   saves the recipe to the caller's household.
// Pages without structured data return { error: 'no_recipe_data' }, posts whose
// caption holds no recipe { error: 'no_caption_recipe' }, posts that can't be read
// (private, deleted, blocked) { error: 'post_unavailable' }, and the app falls back
// to typing the recipe in. A social link that isn't a post gives 'not_a_post', an
// address that isn't public 'bad_url', a site that doesn't answer 'fetch_failed'.
// Every fetch goes through logic/safeFetch.ts (see fetching.ts).

import { corsHeaders, json, requireMember, serviceClient, type Caller } from '../_shared/http.ts';
import { classifyRecipe } from '../_shared/logic/classify.ts';
import { extractJsonLdRecipe, type ExtractedRecipe } from '../_shared/logic/jsonld.ts';
import { isPublicHttpUrl } from '../_shared/logic/safeFetch.ts';
import { recipeFromCaption, socialPlatform, type SocialRef } from '../_shared/logic/social.ts';
import { aiEnabled, aiRecipeFromCaption } from './ai.ts';
import { isSocialImageUrl, keepSocialImage, readPage, readPost, ReadFailure, resolvePost } from './fetching.ts';
import { DIFFICULTIES, normaliseEquipment, type Difficulty, type Equipment } from '../_shared/logic/facets.ts';
import {
  Catalog, estimateMacros, parseIngredientLine, toMetric, type CatalogEntry, type NormalisedIngredient,
} from '../_shared/logic/ingredients.ts';
import { productKey } from '../_shared/logic/products.ts';
import { TagCatalog, type TagEntry } from '../_shared/logic/tags.ts';

/** How long a post's reading is reused: its picture link expires within days. */
const SOCIAL_CACHE_MS = 24 * 3_600_000;
/** Bumped when the caption parser changes, so older readings are read again. */
const SOCIAL_CACHE_VERSION = 'v2';
/** Claude reads at most this many captions a day, all households together (env AI_DAILY_LIMIT). */
const AI_DAILY_LIMIT = Number(Deno.env.get('AI_DAILY_LIMIT') ?? 200);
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

/** A household item named after the line, or the one it already has with that name. */
async function createItem(caller: Caller, name: string): Promise<string | null> {
  const { data, error } = await caller.db.from('products')
    .insert({ household_id: caller.householdId, name_fr: name, created_by: caller.userId })
    .select('id').single();
  if (!error) return data.id as string;
  // Same name already (any case or accents): use it.
  const { data: own } = await caller.db.from('products').select('id, name_fr').eq('household_id', caller.householdId);
  return (own ?? []).find((p) => productKey(p.name_fr) === productKey(name))?.id ?? null;
}

/** The recipe's tags as catalogue names; words the catalogue doesn't know become
 *  the household's own tags, labelled in the language they were written in. */
async function saveTags(caller: Caller, raw: string[], language: string): Promise<string[]> {
  const { data } = await caller.db.from('tag_catalog').select('*'); // shared + the household's own (RLS)
  const { tags, unknown } = new TagCatalog((data ?? []) as TagEntry[]).normalise(raw);
  if (unknown.length) {
    const label = (n: string) => n.charAt(0).toUpperCase() + n.slice(1);
    await caller.db.from('tag_catalog').upsert(unknown.map((name) => ({
      household_id: caller.householdId, name,
      name_en: language === 'en' ? label(name) : null,
      name_fr: language === 'fr' ? label(name) : null,
    })), { onConflict: 'household_id,name', ignoreDuplicates: true });
  }
  return tags;
}

/** The error the app is told, with the detail kept in the logs only. */
function failure(e: unknown): Response {
  const f = e instanceof ReadFailure ? e : new ReadFailure('fetch_failed', String(e));
  console.warn(`import-recipe: ${f.message}`);
  const status = { bad_url: 400, not_a_post: 422, post_unavailable: 422, fetch_failed: 502 }[f.code];
  return json({ error: f.code }, status);
}

/** Claude's readings in the last day, to keep its cost bounded. */
async function aiUsedToday(admin: ReturnType<typeof serviceClient>): Promise<number> {
  const { count } = await admin.from('ai_cache').select('input_hash', { count: 'exact', head: true })
    .in('kind', ['social_ai', 'social_ai_none'])
    .gte('created_at', new Date(Date.now() - 86_400_000).toISOString());
  return count ?? 0;
}

/** A post's recipe from its caption: the plain parser first, then Claude if it's set up. */
async function previewSocial(url: string, admin: ReturnType<typeof serviceClient>): Promise<Response> {
  let ref: SocialRef;
  try {
    ref = await resolvePost(url);
  } catch (e) {
    return failure(e);
  }
  // One reading per post, however it was shared, and only for a day.
  const hash = await sha256(`social:${SOCIAL_CACHE_VERSION}:${ref.platform}:${ref.id}`);
  const { data: cached } = await admin.from('ai_cache').select('result, created_at').eq('input_hash', hash).maybeSingle();
  if (cached && Date.now() - Date.parse(cached.created_at) < SOCIAL_CACHE_MS) {
    const result = cached.result as { error?: string };
    return result.error ? json({ error: result.error }, 422) : json({ recipe: result, cached: true });
  }
  const remember = (kind: string, result: unknown) =>
    admin.from('ai_cache').upsert({ input_hash: hash, kind, result, created_at: new Date().toISOString() });

  let post;
  try {
    post = await readPost(ref);
  } catch (e) {
    return failure(e); // not remembered: the next try may work
  }

  let extracted: ExtractedRecipe | null = null;
  let readBy: 'caption' | 'ai' = 'caption';
  let check = false;
  let aiTried = false;
  const parsed = recipeFromCaption(post.caption, post.imageUrl);
  if (parsed) {
    const { loose, ...rest } = parsed;
    extracted = rest;
    check = loose;
  }
  // A caption the parser can't lay out, or one whose method it had to guess at.
  if ((!extracted || check) && aiEnabled()) {
    if (await aiUsedToday(admin) < AI_DAILY_LIMIT) {
      aiTried = true;
      const ai = await aiRecipeFromCaption(post.caption, post.imageUrl, parsed?.tags ?? []);
      if (ai) {
        extracted = ai;
        readBy = 'ai';
        check = true;
      }
    } else {
      console.warn(`import-recipe: AI daily limit (${AI_DAILY_LIMIT}) reached, caption parser only`);
    }
  }
  if (!extracted) {
    // Remembered, so a post without a recipe isn't fetched (or sent to Claude) again today.
    await remember(aiTried ? 'social_ai_none' : 'social_none', { error: 'no_caption_recipe' });
    return json({ error: 'no_caption_recipe' }, 422);
  }

  const recipe = {
    ...extracted, source_url: ref.canonical, source_type: ref.platform, source_name: post.author, read_by: readBy, check,
  };
  await remember(readBy === 'ai' ? 'social_ai' : 'social', recipe);
  return json({ recipe, cached: false });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  const caller = await requireMember(req);
  if (caller instanceof Response) return caller;
  const admin = serviceClient();
  const body = await req.json().catch(() => ({}));

  if (body.action === 'preview') {
    const url = typeof body.url === 'string' ? body.url.trim() : '';
    if (url.length > 2048 || !isPublicHttpUrl(url)) return json({ error: 'bad_url' }, 400);
    if (socialPlatform(url)) return previewSocial(url, admin);
    const hash = await sha256(`jsonld:${url}`);
    const { data: cached } = await admin.from('ai_cache').select('result').eq('input_hash', hash).maybeSingle();
    if (cached) return json({ recipe: cached.result, cached: true });

    let html: string;
    try {
      html = await readPage(url);
    } catch (e) {
      return failure(e);
    }
    const extracted = extractJsonLdRecipe(html);
    if (!extracted) return json({ error: 'no_recipe_data' }, 422);
    const recipe = { ...extracted, source_url: url, source_type: 'web' };
    await admin.from('ai_cache').upsert({ input_hash: hash, kind: 'jsonld', result: recipe });
    return json({ recipe, cached: false });
  }

  if (body.action === 'save') {
    const r = body.recipe as SaveBody | undefined;
    if (!r?.title?.trim() || !Array.isArray(r.ingredients) || r.ingredients.length === 0) {
      return json({ error: 'missing_fields' }, 400);
    }
    const { data: entries } = await admin.from('ingredient_catalog').select('*');
    const catalog = new Catalog((entries ?? []) as CatalogEntry[]);
    const byName = new Map(((entries ?? []) as CatalogEntry[]).map((e) => [e.name, e]));
    const servings = r.servings && r.servings > 0 ? r.servings : 2;
    const lines = r.ingredients.filter((i) => i.text?.trim());

    // Items picked in the app; RLS hides other households' items.
    const ids = [...new Set(lines.map((i) => i.product_id).filter(Boolean))] as string[];
    const { data: picked } = ids.length
      ? await caller.db.from('products').select('id, name_fr, ingredient, default_aisle').in('id', ids)
      : { data: [] };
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
    const tags = await saveTags(caller, (r.tags ?? []).map(String), language);
    const minutes = (v: number | null | undefined) => (typeof v === 'number' && v >= 0 ? Math.round(v) : null);
    const prepMin = minutes(r.prep_min);
    const cookMin = minutes(r.cook_min);
    const totalMin = minutes(r.total_min) || (prepMin ?? 0) + (cookMin ?? 0) || null;

    // A post's picture link expires within days: it's copied once the recipe is saved (below).
    const socialImage = r.image_url && isSocialImageUrl(r.image_url) ? r.image_url : null;
    const imagePath = socialImage ? null : r.image_url ?? null;

    const { data: saved, error } = await caller.db.from('recipes').insert({
      household_id: caller.householdId,
      title: r.title.trim().slice(0, 200),
      source_type: r.source_type ?? (r.source_url ? 'web' : 'typed'),
      source_url: r.source_url ?? null,
      image_path: imagePath,
      servings,
      total_min: totalMin,
      prep_min: prepMin,
      cook_min: cookMin,
      steps: (r.steps ?? []).map((s) => String(s).trim()).filter(Boolean),
      tags,
      kcal_per_serving: macros.kcalPerServing,
      protein_g_per_serving: macros.proteinGPerServing,
      macros_estimated: macros.estimated,
      language,
      source_name: r.source_name?.trim() || null,
      original_servings: r.original_servings && r.original_servings > 0 ? r.original_servings : null,
      cuisine: r.cuisine?.toLowerCase().trim() || null,
      image_source_url: r.image_source_url ?? null,
      difficulty: r.difficulty && DIFFICULTIES.includes(r.difficulty) ? r.difficulty : null,
      equipment: r.equipment ? normaliseEquipment(r.equipment) : null,
      ai_generated_recipe: !!r.ai_generated_recipe,
      created_by: caller.userId,
    }).select('id').single();
    if (error) {
      const duplicate = error.code === '23505';
      return json({ error: duplicate ? 'already_imported' : error.message }, duplicate ? 409 : 500);
    }

    const { error: ingErr } = await caller.db.from('recipe_ingredients').insert(ingredients.map((i, position) => ({
      recipe_id: saved.id, position, name: i.name, quantity: i.quantity, unit: i.unit,
      aisle: i.aisle, is_staple: i.is_staple, guessed: i.guessed, optional: i.optional, raw_text: i.raw_text, original_text: i.original_text,
      product_id: i.product_id,
    })));
    if (ingErr) {
      await caller.db.from('recipes').delete().eq('id', saved.id);
      return json({ error: ingErr.message }, 500);
    }
    if (socialImage) {
      const kept = await keepSocialImage(admin, caller.householdId, socialImage);
      if (kept) await caller.db.from('recipes').update({ image_path: kept }).eq('id', saved.id);
    }
    // Nothing to store: the classification is worked out wherever it's used. It's returned so the
    // app can show what the recipe was understood as (logic/classify.ts).
    const steps = (r.steps ?? []).map((x) => String(x).trim()).filter(Boolean);
    const classification = classifyRecipe({
      titles: [r.title], servings, tags, cuisine: r.cuisine ?? null, steps,
      prepMin, cookMin, totalMin, difficulty: r.difficulty && DIFFICULTIES.includes(r.difficulty) ? r.difficulty : null, equipment: r.equipment ? normaliseEquipment(r.equipment) : null,
      ingredients,
    });
    return json({
      recipe_id: saved.id,
      macros_estimated: macros.estimated,
      unknown_ingredients: macros.unknown,
      classification,
    });
  }

  return json({ error: 'unknown_action' }, 400);
});
