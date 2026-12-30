// Deals tonight's deck for the household: filters on everyone's hard rules,
// scores the library and stores 15 cards plus each eater's private plate.
// Body: { who_eating: uuid[], extra_eaters?: uuid[], guests?: number, max_minutes?: number, mood?: Mood, filters?: DeckFilters, for_date?: 'YYYY-MM-DD' }
// extra_eaters: household_eaters at the table (absent: all of them).
// guests: people eating here exceptionally, one plain portion each (0 to portions.ts MAX_GUESTS; absent: none).

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.118.0';
import { json, readAll, readObject, requireMember, rollback, serve, serviceClient } from '../_shared/http.ts';
import {
  allergyLinesOf, allergyNames, buildDeck, OCCASIONAL_DAYS, ROTATION_DAYS,
  type CandidateRecipe, type DeckMember, type Diet, type Mood, type RecipeHistory,
} from '../_shared/logic/deck.ts';
import { deckFacets, normaliseFilters } from '../_shared/logic/deckFilters.ts';
import { normaliseEquipment } from '../_shared/logic/facets.ts';
import {
  CLASSIFICATION_VERSION, classifyColumns, classifyForStore, completeClassification, hasOptionalPart, isHealthy, seasonOfMonth,
  TEXT_COLUMNS, type ClassifiableRow, type RecipeClassification,
} from '../_shared/logic/classify.ts';
import { Catalog, type CatalogEntry, dietClassOf } from '../_shared/logic/ingredients.ts';
import { recipeFeatures } from '../_shared/logic/preferences.ts';
import { macrosOf, type RecipeMacros, splitPot, tableGuests, targetsOf } from '../_shared/logic/portions.ts';
import {
  buildProfile, signalsFor, weightsOf, type HouseholdRatingRow, type MealRow, type PortionRow, type SwipeRow, type TasteSignalRow, kindKeys, occasionalKinds } from '../_shared/logic/profile.ts';
import { dietAdherence } from '../_shared/logic/recommend.ts';
import { type Plate, rowPlates } from '../_shared/logic/plate.ts';
import { styleModelFor } from '../_shared/logic/style.ts';
import { effectsFromSums, populationMean } from '../_shared/logic/population.ts';
import { groupsFrom, ruleProductIds } from '../_shared/logic/products.ts';
import { addDays, DAY_MS, daysBetween, isIsoDate } from '../_shared/logic/time.ts';

const MOODS: Mood[] = ['any', 'comfort', 'light', 'healthy', 'quick', 'fancy'];
const RECENT_COOK_DAYS = 10;
const PANTRY_DAYS = 7;
/**
 * Built from classify.ts's columns (the client can't type a built select: RecipeRow says what comes back).
 * Without the steps and translations, most of a row: only a recipe classified
 * again needs them, and they are fetched for those alone (TEXT_COLUMNS).
 */
const RECIPE_COLUMNS = `id, kcal_per_serving, protein_g_per_serving, household_id, copied_from, ${classifyColumns('product_id', { text: false })}`;
/** Rows of text fetched at a time for the recipes classified again. */
const TEXT_BATCH = 200;
/**
 * Recipes classified again in one deal, at most (after a catalogue change
 * every recipe is stale; without a cap the first deal, and every concurrent
 * one, would redo the whole library). The others are dealt on their stored
 * classification until a later deal gets to them; one never classified is
 * left out of this deal. Allergies and diets never depend on it: they read
 * the lines themselves.
 */
const RECLASSIFY_PER_DEAL = 200;
/** Signals read per eater set (quiz answers, pass reasons, ratings), newest first. */
const SIGNAL_ROWS = 2000;
type RecipeRow = Omit<ClassifiableRow, 'recipe_ingredients'> & {
  id: string; kcal_per_serving: number | null; protein_g_per_serving: number | null;
  household_id: string | null; copied_from: string | null;
  recipe_ingredients: (ClassifiableRow['recipe_ingredients'][number] & { product_id: string | null })[];
};

/** An embedded to-one row, which PostgREST may give as an object or a one-item array. */
const one = <T>(v: unknown): T | null => ((Array.isArray(v) ? v[0] : v) ?? null) as T | null;

/**
 * The ingredient catalogue and the shared items' ingredients change only with
 * a content release (catalog_version()): kept between requests while their
 * version holds, so a warm instance doesn't download and index them again.
 */
let catalogCache: { version: string; entries: CatalogEntry[]; catalog: Catalog } | null = null;
let sharedItemsCache: { version: string; ingredientOf: Map<string, string> } | null = null;

type Versions = { ingredients?: string; products?: string } | null;

/** The catalogue, from the cache when its version is unchanged. */
async function loadCatalog(admin: SupabaseClient, version: string | null): Promise<{ entries: CatalogEntry[]; catalog: Catalog } | { error: { message: string } }> {
  if (version && catalogCache?.version === version) return catalogCache;
  const { data, error } = await readAll<CatalogEntry>((from, to) => admin.from('ingredient_catalog').select('*').order('name').range(from, to));
  if (error) return { error };
  const loaded = { entries: data, catalog: new Catalog(data, version) };
  if (version) catalogCache = { version, ...loaded };
  return loaded;
}

/** Each shared item's catalogue ingredient (item id -> ingredient), from the cache when the items' version is unchanged. */
async function loadSharedItems(admin: SupabaseClient, version: string | null): Promise<Map<string, string> | { error: { message: string } }> {
  if (version && sharedItemsCache?.version === version) return sharedItemsCache.ingredientOf;
  const { data, error } = await readAll<{ id: string; ingredient: string }>((from, to) => admin.from('products')
    .select('id, ingredient').is('household_id', null).not('ingredient', 'is', null).order('id').range(from, to));
  if (error) return { error };
  const ingredientOf = new Map(data.map((p) => [p.id, p.ingredient]));
  if (version) sharedItemsCache = { version, ingredientOf };
  return ingredientOf;
}

/**
 * A stored classification worked out with an older catalogue but by the
 * current rules, complete: good enough to deal on while the recipe waits for
 * its turn to be classified again (RECLASSIFY_PER_DEAL). Null otherwise.
 */
function usableStale(row: ClassifiableRow): RecipeClassification | null {
  const c = row.classification as RecipeClassification | null | undefined;
  return c && c.version === CLASSIFICATION_VERSION && (c.without_optional !== undefined || !hasOptionalPart(row)) ? c : null;
}

/** A query that changes what is dealt failed: no deck rather than a wrong one (e.g. one that ignores allergies). */
function failed(what: string, error: { message: string }): Response {
  console.error(what, error.message);
  return json({ error: 'unavailable' }, 503);
}

/** Today in the household's time zone (YYYY-MM-DD). */
function todayIn(timeZone: string | null | undefined): string {
  const format = (tz: string) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());
  try {
    return format(timeZone || 'Europe/Paris');
  } catch {
    return format('Europe/Paris'); // an unknown zone name
  }
}

serve(async (req) => {
  const caller = await requireMember(req);
  if (caller instanceof Response) return caller;
  const { userId, householdId } = caller;
  const admin = serviceClient();
  // Asked now, answered by the time the catalogue is needed (it decides whether the cached one still holds).
  const versionsAsked = admin.rpc('catalog_version');

  const body = (await readObject(req)) ?? {};
  const mood: Mood = MOODS.includes(body.mood as Mood) ? body.mood as Mood : 'any';
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const maxMinutes = (num(body.max_minutes) ?? 0) > 0 ? Math.round(num(body.max_minutes)!) : null;
  const filters = normaliseFilters(body.filters);
  // Guests only add portions: no goals, no exclusions, they never swipe.
  const guests = tableGuests(num(body.guests));

  if (body.for_date != null && !isIsoDate(body.for_date)) return json({ error: 'bad_date' }, 400);

  const { data: household, error: householdErr } = await admin.from('households').select('timezone, equipment').eq('id', householdId).single();
  if (householdErr) return failed('households', householdErr);
  // The household's today: what's past (eaten) and what's tonight are both told by it.
  const today = todayIn(household.timezone as string | null);
  const forDate: string = isIsoDate(body.for_date) ? body.for_date : today;

  // Someone already dealt tonight: join that deck instead of dealing a second one.
  const openDeck = () => admin.from('decks').select('id')
    .eq('household_id', householdId).eq('for_date', forDate).eq('status', 'open')
    .order('created_at', { ascending: false }).limit(1).maybeSingle();
  const { data: open, error: openErr } = await openDeck();
  if (openErr) return failed('open deck', openErr);
  if (open) return json({ deck_id: open.id, existing: true });

  const { data: memberRows, error: membersErr } = await admin.from('household_members').select('user_id').eq('household_id', householdId);
  if (membersErr) return failed('household_members', membersErr);
  const householdUsers = (memberRows ?? []).map((m) => m.user_id as string);
  const requested = Array.isArray(body.who_eating) ? body.who_eating as unknown[] : householdUsers;
  const eaters = [...new Set([userId, ...requested])].filter((u): u is string => typeof u === 'string' && householdUsers.includes(u));
  // People who eat but don't choose: only this household's, and all of them when not said.
  const { data: eaterRows, error: eatersErr } = await admin.from('household_eaters')
    .select('id, member_allergies(allergen, group_key), taste_rules(kind, product_id)').eq('household_id', householdId);
  if (eatersErr) return failed('household_eaters', eatersErr);
  const extraEaters = (eaterRows ?? []).filter((e) => !Array.isArray(body.extra_eaters) || (body.extra_eaters as unknown[]).includes(e.id));

  // Tonight's decks that ended without a match: the new deck leaves their cards
  // out and leans towards what anyone said yes to in them.
  const { data: failedDecks, error: failedErr } = await admin.from('decks').select('id, deck_cards(recipe_id), swipes(recipe_id, verdict)')
    .eq('household_id', householdId).eq('for_date', forDate).eq('status', 'no_match');
  if (failedErr) return failed('no_match decks', failedErr);
  const exclude = new Set((failedDecks ?? []).flatMap((d) => ((d.deck_cards ?? []) as { recipe_id: string }[]).map((c) => c.recipe_id)));
  const likedBefore = new Set((failedDecks ?? []).flatMap((d) => ((d.swipes ?? []) as { recipe_id: string; verdict: string }[])
    .filter((x) => x.verdict !== 'pass').map((x) => x.recipe_id)));

  // A timestamp, not an evening: what was bought in the last few days is at home now.
  const since = (days: number) => new Date(Date.now() - days * DAY_MS).toISOString();
  const { data: versions, error: versionErr } = await versionsAsked;
  if (versionErr) return failed('catalog_version', versionErr);
  const ingredientsVersion = (versions as Versions)?.ingredients ?? null;
  const productsVersion = (versions as Versions)?.products ?? null;
  // Tables that can pass PostgREST's 1,000-row cut are read page by page (readAll), in a stable order.
  const [goals, rules, swipes, recipes, meals, pantry, catalogLoad, signals, allergies, allergenLinks, groupRows, groupLinks, sharedItems, ownItems, population, ratings] = await Promise.all([
    admin.from('member_goals').select('*').in('user_id', eaters),
    admin.from('taste_rules').select('user_id, kind, value, product_id, group_key').in('user_id', eaters),
    admin.from('swipes').select('user_id, deck_id, recipe_id, verdict, created_at, decks!inner(household_id, mood, filters)')
      .eq('decks.household_id', householdId).order('created_at', { ascending: false }).limit(1000),
    readAll<RecipeRow>((from, to) => admin.from('recipes')
      .select(RECIPE_COLUMNS)
      // Our own seed recipes and the household's; recipes taken from sites (collection 'web') are hidden.
      .or(`and(household_id.is.null,collection.neq.web),household_id.eq.${householdId}`)
      .order('id').range(from, to)
      .returns<RecipeRow[]>()),
    // Every meal: a dish cooked once stays "known" (history), and eaten meals stay signals (faded with age).
    readAll<{ id: string; recipe_id: string; for_date: string; status: string; deck: unknown }>((from, to) => admin.from('meals')
      .select('id, recipe_id, for_date, status, deck:decks(who_eating)').eq('household_id', householdId)
      .order('for_date').order('id').range(from, to)),
    admin.from('grocery_items').select('name, product:products(ingredient)').eq('household_id', householdId)
      .gte('checked_at', since(PANTRY_DAYS)),
    loadCatalog(admin, ingredientsVersion),
    // Quiz answers and pairs, pass reasons and ratings (logic/profile.ts).
    readAll<TasteSignalRow>((from, to) => admin.from('taste_signals')
      .select('user_id, recipe_id, other_recipe_id, kind, value, deck_id, meal_id, created_at')
      .in('user_id', eaters).order('created_at', { ascending: false }).order('id').range(from, to), { limit: SIGNAL_ROWS }),
    admin.from('member_allergies').select('user_id, allergen, ingredient, group_key').in('user_id', eaters),
    readAll<{ allergen: string; ingredient: string }>((from, to) => admin.from('allergen_ingredients')
      .select('allergen, ingredient').order('allergen').order('ingredient').range(from, to)),
    // Rules on a group ("Pork (all)") stand for the shared products of its ingredients.
    admin.from('ingredient_groups').select('key, name_fr, name_en, aliases, position'),
    readAll<{ group_key: string; ingredient: string }>((from, to) => admin.from('ingredient_group_members')
      .select('group_key, ingredient').order('group_key').order('ingredient').range(from, to)),
    loadSharedItems(admin, productsVersion),
    // The household's own items with an ingredient: what their recipe lines are, for allergies.
    admin.from('products').select('id, ingredient').eq('household_id', householdId).not('ingredient', 'is', null),
    // What other households thought of each library dish, the eaters left out (logic/population.ts).
    admin.rpc('population_answers', { p_exclude: eaters }),
    // The household's stars and favourites (never another household's).
    readAll<HouseholdRatingRow & { favorite: boolean }>((from, to) => admin.from('household_recipes')
      .select('recipe_id, stars, rated_at, favorite').eq('household_id', householdId).order('recipe_id').range(from, to)),
  ]);
  if ('error' in catalogLoad) return failed('ingredient_catalog', catalogLoad.error);
  if ('error' in sharedItems) return failed('products', sharedItems.error);
  const queries = { goals, rules, swipes, recipes, meals, pantry, signals, allergies, allergenLinks, groupRows, groupLinks, ownItems, ratings };
  for (const [what, r] of Object.entries(queries)) {
    if (r.error) return failed(what, r.error);
  }
  // Whether each swiped card fit each eater when it was dealt: what lets the diet explain a pass away.
  const swipedDecks = [...new Set((swipes.data ?? []).filter((s) => eaters.includes(s.user_id)).map((s) => s.deck_id as string))];
  const portions = swipedDecks.length
    ? await readAll<PortionRow>((from, to) => admin.from('member_portions').select('deck_id, recipe_id, user_id, fits')
      .in('deck_id', swipedDecks).in('user_id', eaters).order('deck_id').order('recipe_id').order('user_id').range(from, to))
    : { data: [], error: null };
  if (portions.error) return failed('member_portions', portions.error);

  // A nice-to-have: without it (the migration not applied yet), every dish starts from its features alone.
  if (population.error) console.warn('population_answers', population.error.message);
  const effects = effectsFromSums(population.error ? null : population.data as Record<string, [number, number]> | null);
  // A household's copy of a library dish starts where the dish does.
  for (const r of recipes.data) {
    const e = r.copied_from ? effects.get(r.copied_from as string) : undefined;
    if (e !== undefined) effects.set(r.id, e);
  }
  const featureMean = populationMean(effects);

  const groups = groupsFrom(groupRows.data ?? [], groupLinks.data);
  const productOfIngredient = new Map<string, string>();
  for (const [id, ingredient] of sharedItems) productOfIngredient.set(ingredient, id);
  const productIdsOf = (rs: { product_id: string | null; group_key: string | null }[]) =>
    ruleProductIds(rs, groups, (i) => productOfIngredient.get(i));
  // Each item's ingredient, shared items and the household's own: how a line saved under an item's name is read for allergies.
  const ownIngredientOf = new Map((ownItems.data ?? []).map((p) => [p.id as string, p.ingredient as string]));
  const ingredientOfItem = (id: string | null) => (id ? sharedItems.get(id) ?? ownIngredientOf.get(id) ?? null : null);

  const ingredientCatalog = catalogLoad.catalog;
  // The recipes to classify again (rules or catalogue changed, never classified):
  // their steps and translations, which the rest never needs. One with nothing
  // usable stored (never classified, or under older rules) is always classified,
  // so no deal leaves recipes out; refreshing one whose stored classification
  // is still usable waits, at most RECLASSIFY_PER_DEAL a deal, the household's first.
  const stale = recipes.data.filter((r) => !completeClassification(r as unknown as ClassifiableRow, ingredientCatalog));
  const usable = (r: RecipeRow) => usableStale(r as unknown as ClassifiableRow) !== null;
  stale.sort((a, b) => Number(usable(a)) - Number(usable(b)) || Number(a.household_id === null) - Number(b.household_id === null));
  const mustClassify = stale.filter((r) => !usable(r)).length;
  const reclassify = stale.slice(0, Math.max(mustClassify, RECLASSIFY_PER_DEAL));
  const reclassified = new Set(reclassify.map((r) => r.id));
  const staleIds = new Set(stale.map((r) => r.id));
  if (stale.length > reclassify.length) {
    console.warn(`deal-deck: ${stale.length - reclassify.length} stale classifications left for later deals`);
  }
  for (let i = 0; i < reclassify.length; i += TEXT_BATCH) {
    const batch = reclassify.slice(i, i + TEXT_BATCH);
    const { data: texts, error: textErr } = await admin.from('recipes').select(`id, ${TEXT_COLUMNS}`).in('id', batch.map((r) => r.id));
    if (textErr) return failed('recipe text', textErr);
    const byId = new Map((texts ?? []).map((t) => [t.id as string, t]));
    for (const r of batch) Object.assign(r, { steps: byId.get(r.id)?.steps ?? [], translations: byId.get(r.id)?.translations ?? null });
  }
  // Classifications worked out now, to store for next time.
  const fresh: { id: string; classification: unknown; classified_with: string }[] = [];

  // Seed recipes the household copied are replaced by their copy.
  const copied = new Set(recipes.data.filter((r) => r.copied_from).map((r) => r.copied_from as string));
  // Every recipe is either classified now or has a usable classification stored.
  const library = recipes.data.filter((r) => !(r.household_id === null && copied.has(r.id))
    && (reclassified.has(r.id) || !staleIds.has(r.id) || usable(r)));
  // Each allergy list with every name its ingredients go by (French, aliases): lines are written in any of them.
  const allergyEntry = (name: string) => ingredientCatalog.exact(name);

  const featuresById = new Map<string, string[]>();
  // Plates (logic/plate.ts): what each eater's style model scores, and reads their signals on.
  const platesById = new Map<string, Plate[]>();
  const candidates: CandidateRecipe[] = library.map((r) => {
    const ings = (r.recipe_ingredients ?? []) as { name: string; is_staple: boolean; product_id: string | null; optional: boolean }[];
    const names = ings.filter((i) => !i.is_staple).map((i) => i.name.toLowerCase());
    const required = ings.filter((i) => !i.optional);
    const optional = ings.filter((i) => i.optional);
    // What the dish is, from its ingredients, steps and tags (logic/classify.ts): stored when fresh,
    // worked out again for the stale ones this deal takes on, the stored one for the others.
    const row = r as unknown as ClassifiableRow;
    const stored = completeClassification(row, ingredientCatalog);
    const classification = stored ?? (reclassified.has(r.id) ? classifyForStore(row, ingredientCatalog) : usableStale(row)!);
    if (ingredientCatalog.version && !stored && reclassified.has(r.id)) {
      fresh.push({ id: r.id, classification, classified_with: ingredientCatalog.version });
    }
    const features = recipeFeatures(r.tags ?? [], ings, classification);
    featuresById.set(r.id, features);
    const plates = rowPlates(row, ingredientCatalog, classification);
    platesById.set(r.id, plates);
    // Swipes and ratings made on the seed recipe before the household copied it count for the copy.
    if (r.copied_from) {
      featuresById.set(r.copied_from as string, features);
      platesById.set(r.copied_from as string, plates);
    }
    return {
      // Every line as allergies read it: as written, as the catalogue reads it, and its item's ingredient.
      ...allergyLinesOf(ings.map((i) => ({ name: i.name, productIngredient: ingredientOfItem(i.product_id) })), ingredientCatalog),
      id: r.id,
      title: r.title,
      tags: r.tags ?? [],
      ingredientNames: names,
      productIds: ings.flatMap((i) => (i.product_id ? [i.product_id] : [])),
      optionalProductIds: optional.flatMap((i) => (i.product_id && !required.some((x) => x.product_id === i.product_id) ? [i.product_id] : [])),
      // As the app reads it (plurals, accents, contained names), not by exact catalogue name.
      dietClass: dietClassOf(ings.map((i) => ingredientCatalog.find(i.name))),
      totalMin: r.total_min ?? null,
      equipment: normaliseEquipment(r.equipment),
      ...macrosOf(r, classification.nutrition, classification.parts),
      features,
      healthy: isHealthy(r.tags ?? [], classification),
      facets: {
        ...deckFacets(classification), kcal: r.kcal_per_serving, proteinG: r.protein_g_per_serving,
        difficulty: (r as { difficulty?: 'easy' | 'medium' | 'hard' | null }).difficulty ?? null,
      },
      intents: classification.meal_intents,
      seasons: classification.seasons,
      plates,
    };
  });

  const signalRows = {
    swipes: (swipes.data ?? []).map((s) => {
      const d = one<{ mood: Mood | null; filters: unknown }>(s.decks);
      return { ...s, mood: d?.mood ?? null, filters: normaliseFilters(d?.filters) };
    }) as SwipeRow[],
    tasteSignals: (signals.data ?? []) as TasteSignalRow[],
    meals: (meals.data ?? []).map((m) => ({ ...m, who_eating: one<{ who_eating: string[] }>(m.deck)?.who_eating ?? null })) as MealRow[],
    portions: (portions.data ?? []) as PortionRow[],
    // An unrated meal says nothing; a rated dish teaches everyone who ate it (logic/profile.ts).
    ratings: (ratings.data ?? []) as HouseholdRatingRow[],
    today,
  };
  // Favourites come up more often; a favourite seed dish the household copied, as its copy.
  const favorites = new Set((ratings.data ?? []).filter((r) => r.favorite).map((r) => r.recipe_id as string));
  for (const r of recipes.data ?? []) if (r.copied_from && favorites.has(r.copied_from as string)) favorites.add(r.id);
  // Per-serving macros, carbs, fat and fibre from each recipe's classification (worked out above).
  const macrosById = new Map<string, RecipeMacros>(candidates.map((c) => [c.id, c]));
  for (const r of recipes.data ?? []) if (r.copied_from) macrosById.set(r.copied_from as string, macrosById.get(r.id)!);

  // An allergy stands for catalogue ingredients: an allergen for every ingredient and preparation
  // linked to it, a group for its ingredients, an ingredient for itself. Members and extra eaters alike.
  const linkedTo = new Map<string, string[]>();
  for (const l of allergenLinks.data ?? []) {
    const list = linkedTo.get(l.allergen);
    if (list) list.push(l.ingredient as string);
    else linkedTo.set(l.allergen, [l.ingredient as string]);
  }
  const allergyIngredients = (a: { allergen?: string | null; ingredient?: string | null; group_key?: string | null }): string[] =>
    a.ingredient ? [a.ingredient]
      : a.group_key ? groups.find((x) => x.key === a.group_key)?.ingredients ?? []
        : a.allergen ? linkedTo.get(a.allergen) ?? [] : [];

  const members: DeckMember[] = eaters.map((uid) => {
    const g = (goals.data ?? []).find((x) => x.user_id === uid);
    const mine = (rules.data ?? []).filter((x) => x.user_id === uid);
    const diet = (mine.find((x) => x.kind === 'diet')?.value ?? 'everything') as Diet;
    // Quiz answers have no deck: whether the dish fits this person's goals now.
    const fitsNow = (id: string) => {
      const macros = macrosById.get(id);
      const plate = macros && splitPot(macros, [targetsOf(uid, g)]);
      return plate ? plate.plates[0].fits : null;
    };
    // Everything this person chose, weighed by what it says, with the diet explained away (logic/profile.ts).
    const memberSignals = signalsFor(uid, signalRows, (id) => featuresById.get(id), fitsNow);
    const profile = buildProfile(memberSignals);
    const weights = weightsOf(profile);
    return {
      ...targetsOf(uid, g),
      never: productIdsOf(mine.filter((x) => x.kind === 'never')),
      loves: productIdsOf(mine.filter((x) => x.kind === 'love')),
      diet,
      allergies: allergyNames((allergies.data ?? []).filter((a) => a.user_id === uid).flatMap(allergyIngredients), allergyEntry),
      weights,
      profile,
      // How often they want each dish (logic/style.ts): what the deck scores on.
      style: styleModelFor(memberSignals, (id) => platesById.get(id), Date.now(), { featureMean }),
      adherence: dietAdherence(memberSignals),
      occasional: occasionalKinds(memberSignals),
    };
  });

  const history = new Map<string, RecipeHistory>();
  for (const s of swipes.data ?? []) {
    const h = history.get(s.recipe_id) ?? { yes: 0, pass: 0, cooked: 0 };
    if (s.verdict === 'pass') h.pass += 1;
    else h.yes += 1;
    history.set(s.recipe_id, h);
  }
  // Every window is counted from the evening dealt for, in the household's calendar days.
  const recentCutoff = addDays(forDate, -RECENT_COOK_DAYS);
  const recentlyCooked = new Set<string>();
  for (const m of meals.data ?? []) {
    if (m.status === 'skipped') continue;
    const h = history.get(m.recipe_id) ?? { yes: 0, pass: 0, cooked: 0 };
    if (m.status === 'cooked') h.cooked += 1;
    history.set(m.recipe_id, h);
    if (m.for_date >= recentCutoff && m.for_date < forDate) recentlyCooked.add(m.recipe_id);
  }

  // Specific features only (protein, dish, cuisine…): "dinner" or a staple says nothing about taste.
  // Effort ("quick", "a long list") is shared by too many dishes to lean on.
  const lean = new Set([...likedBefore].flatMap((id) => featuresById.get(id) ?? []).filter((f) => f.includes(':') && !f.startsWith('effort:')));
  // Kept on the recipes; cleared by the database when a recipe or its ingredients change.
  if (fresh.length) {
    const { error: storeErr } = await admin.rpc('store_classifications', { p_rows: fresh });
    if (storeErr) console.warn('store_classifications', storeErr.message); // worked out again next time
  }

  // "Not often" dishes wait while one of their kind was eaten, or is planned, within two weeks.
  const recentKinds = new Set((meals.data ?? [])
    .filter((m) => m.status !== 'skipped' && m.for_date !== forDate && Math.abs(daysBetween(m.for_date, forDate)) < OCCASIONAL_DAYS)
    .flatMap((m) => kindKeys(m.recipe_id, featuresById.get(m.recipe_id))));

  // Rotation: what recent decks dealt without it being chosen gives way to other recipes.
  const rotationCutoff = addDays(forDate, -ROTATION_DAYS);
  const dealt = await admin.from('deck_cards').select('recipe_id, decks!inner(household_id, for_date, matched_recipe_id)')
    .eq('decks.household_id', householdId).gte('decks.for_date', rotationCutoff);
  if (dealt.error) return failed('deck_cards', dealt.error);
  const recentlyDealt = new Map<string, number>();
  // Days to the closest of those decks (before or after tonight): under REST_DAYS a recipe sits out.
  const dealtDaysAgo = new Map<string, number>();
  for (const c of dealt.data ?? []) {
    const deck = one<{ for_date: string; matched_recipe_id: string | null }>(c.decks);
    if (deck?.matched_recipe_id === c.recipe_id) continue;
    const id = c.recipe_id as string;
    recentlyDealt.set(id, (recentlyDealt.get(id) ?? 0) + 1);
    if (deck?.for_date) {
      const days = Math.abs(daysBetween(deck.for_date, forDate));
      dealtDaysAgo.set(id, Math.min(days, dealtDaysAgo.get(id) ?? Infinity));
    }
  }

  const cards = buildDeck(candidates, members, history, {
    mood,
    maxMinutes,
    filters,
    recentlyCooked,
    exclude,
    lean,
    recentKinds,
    recentlyDealt,
    dealtDaysAgo,
    favorites,
    // The evening's season (from its month, in the household's time zone): dishes of the season come first.
    season: seasonOfMonth(Number(forDate.slice(5, 7))),
    // Recipes needing an appliance the household lacks are never dealt (null: never asked).
    appliances: (household?.equipment as string[] | null | undefined) ?? null,
    // What the extra eaters at the table don't eat rules recipes out, like a member's.
    // Stored like a member's: allergies in member_allergies, "never" items in taste_rules.
    extraEaters: extraEaters.map((e) => ({
      never: ((e.taste_rules ?? []) as { kind: string; product_id: string | null }[])
        .flatMap((r) => (r.kind === 'never' && r.product_id ? [r.product_id] : [])),
      allergies: allergyNames(((e.member_allergies ?? []) as { allergen: string | null; group_key: string | null }[])
        .flatMap((a) => allergyIngredients(a)), allergyEntry),
    })),
    // Recipe lines are named by catalogue ingredient ("chicken breast"); list
    // lines by their French product name, so compare on the product's ingredient.
    pantry: (pantry.data ?? []).map((p) => one<{ ingredient: string | null }>(p.product)?.ingredient ?? p.name),
  });
  if (cards.length === 0) return json({ error: 'no_recipes' }, 422);

  const { data: deck, error: deckErr } = await admin.from('decks').insert({
    household_id: householdId, for_date: forDate, started_by: userId, who_eating: eaters,
    extra_eaters: extraEaters.map((e) => e.id), guests,
    max_minutes: maxMinutes, mood, filters,
  }).select('id').single();
  if (deckErr) {
    // Someone else dealt this evening while we were scoring (one open deck per evening,
    // decks_one_open): join theirs, as when it was there from the start.
    if (deckErr.code === '23505') {
      const { data: theirs, error: theirsErr } = await openDeck();
      if (theirsErr) return failed('open deck', theirsErr);
      if (theirs) return json({ deck_id: theirs.id, existing: true });
    }
    return failed('decks insert', deckErr);
  }

  const inserts = await Promise.all([
    admin.from('deck_cards').insert(cards.map((c) => ({
      deck_id: deck.id, recipe_id: c.recipeId, position: c.position, score: c.score, match_score: c.matchScore,
      fit_score: c.fitScore, fits_all: c.fitsAll, reason: c.reason,
    }))),
    admin.from('member_portions').insert(cards.flatMap((c) => (c.split?.plates ?? []).map((p) => ({
      deck_id: deck.id, recipe_id: c.recipeId, user_id: p.userId,
      kcal: Math.round(p.kcal), protein_g: Math.round(p.proteinG), servings: Math.round(p.servings * 100) / 100, fits: p.fits,
    })))),
    admin.from('deck_members').insert(eaters.map((u) => ({ deck_id: deck.id, user_id: u }))),
  ]);
  const insertFailed = inserts.find((r) => r.error);
  if (insertFailed) {
    // Left open, it would block the evening (one open deck per evening).
    await rollback(admin, 'decks', deck.id);
    return failed('deck rows insert', insertFailed.error!);
  }

  const others = eaters.filter((u) => u !== userId);
  if (others.length) {
    // A nice-to-have: the deck is dealt whether or not the others are told. Through
    // enqueue_push, which skips people who turned this kind off and adds the dealer's name.
    const { error: pushErr } = await admin.rpc('enqueue_push', {
      p_users: others, p_kind: 'deck_dealt', p_payload: { deck_id: deck.id }, p_from: userId, p_household: householdId,
    });
    if (pushErr) console.warn('enqueue_push', pushErr.message);
  }
  return json({ deck_id: deck.id, existing: false, cards: cards.length });
}, { methods: ['POST'] });
