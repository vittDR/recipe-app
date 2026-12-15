// Builds supabase/seed_library.sql from supabase/seed/recipes.json.
// Every ingredient line goes through the same parser and catalogue match as
// the import-recipe function, and macros are estimated the same way, so seed
// recipes behave exactly like imported ones.
//
// The catalogue is read from a database that has the migrations and seed.sql
// applied (npm run test:sql leaves one behind as dineamite_test):
//   node scripts/build-seed-library.ts          # check, report, write the SQL
//   node scripts/build-seed-library.ts --check  # check and report only
//   node scripts/build-seed-library.ts --file drafts.json [--rules]
//     # check a draft file on its own (never writes); --rules also holds each
//     # recipe to the batch rules (BATCH_RULES, docs/recipe-batch-2026-12.md);
//     # --rules=20 uses the 20-minute batch's (docs/recipe-batch-2027-01-20min.md);
//     # --allow-exotic accepts specialty-shop ingredients (supabase/seed/specialty-jars.json)
// Exits 1 when a line doesn't match the catalogue or a recipe is malformed.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import {
  Catalog, estimateMacros, gramsOf, parseIngredientLine, type CatalogEntry,
} from '../supabase/functions/_shared/logic/ingredients.ts';
import { DIFFICULTIES, SPECIAL_EQUIPMENT, normaliseEquipment, type Difficulty, type Equipment } from '../supabase/functions/_shared/logic/facets.ts';
import { MAX_TAGS, TagCatalog, type TagEntry } from '../supabase/functions/_shared/logic/tags.ts';
import { classifyRecipe, isHealthy, type RecipeClassification } from '../supabase/functions/_shared/logic/classify.ts';
import { isRole, rolesOfRecipe, type Role, type RoleSource } from '../supabase/functions/_shared/logic/roles.ts';
import { tokeniseMeasures } from '../supabase/functions/_shared/logic/measures.ts';

/**
 * The seed photos in the photo bucket: file name in supabase/seed/recipe-photos → content hash
 * (scripts/upload-photos.ts writes it). A recipe stores the photo's key, "seed/<name>.<hash>.webp"
 * (shared/lib/photoUrl.ts), so a changed photo gets a new address and caches never go stale.
 */
const PHOTOS_FILE = new URL('../supabase/seed/photos.json', import.meta.url);
const photoHashes: Record<string, string> = existsSync(PHOTOS_FILE) ? JSON.parse(readFileSync(PHOTOS_FILE, 'utf8')) : {};

/** The bucket key of one of our photos ("/recipe-photos/<name>.webp"), or null before it's uploaded. */
function photoKey(imageUrl: string): string | null {
  const name = imageUrl.slice('/recipe-photos/'.length);
  const hash = photoHashes[name];
  return hash ? `seed/${name.replace(/\.webp$/, '')}.${hash}.webp` : null;
}

/** What recipes.image_path stores: the key for our photos, a photo elsewhere as its URL. */
function imagePath(imageUrl: string | null | undefined): string | null {
  if (!imageUrl) return null;
  return imageUrl.startsWith('/recipe-photos/') ? photoKey(imageUrl) : imageUrl;
}

interface SeedIngredient {
  id: string; text: string; original_text?: string; guessed?: boolean; optional?: boolean;
  /** The part of the dish it ends up in: an index into components. Absent for salt, pepper, water. */
  component?: number;
  /** How it scales in this dish (logic/roles.ts), reviewed against the steps. Required on our own recipes. */
  role?: Role;
}
interface SeedRecipe {
  /** Fixed uuid: the recipe has this id in every database. */
  id: string;
  title: string;
  language: 'en' | 'fr' | 'it';
  servings: number;
  original_servings?: number;
  /** Start to plate. Only when there's waiting time too (marinating, rising, resting); otherwise prep + cook. */
  total_min?: number;
  prep_min: number;
  cook_min: number;
  source_type?: string;
  source_name?: string;
  /** Required, except for AI-generated recipes, which have no source. */
  source_url?: string | null;
  ai_generated_recipe?: boolean;
  image_url?: string | null;
  image_source_url?: string | null;
  cuisine?: string;
  tags: string[];
  difficulty: Difficulty;
  equipment: Equipment;
  ingredients: SeedIngredient[];
  steps: string[];
  /** Title and steps in each of the other two languages, step for step. */
  translations: Partial<Record<'en' | 'fr' | 'it', { title: string; steps: string[] }>>;
  /** The parts of the dish as served (the turkey in its sauce, the purée, the broccoli), main first, named in each language. */
  components?: Record<'en' | 'fr' | 'it', string>[];
  /** Made as one unit (quiche, lasagne, filled pasta): scales with servings only. Reviewed with the roles. */
  whole?: boolean;
  /** Every line's role and whole were reviewed against the steps: stored as role_source 'confirmed'. */
  roles_confirmed?: boolean;
}

const LANGUAGES = ['en', 'fr', 'it'] as const;

const root = new URL('..', import.meta.url).pathname;
const fileArg = process.argv.includes('--file') ? process.argv[process.argv.indexOf('--file') + 1] : null;
const checkRules = process.argv.some((a) => a === '--rules' || a.startsWith('--rules='));
/** --rules=20: the 20-minute batch (docs/recipe-batch-2027-01-20min.md); up to 24 min is accepted. */
const twentyMin = process.argv.includes('--rules=20');
/** --allow-exotic: specialty-shop ingredients are fine (supabase/seed/specialty-jars.json). */
const allowExotic = process.argv.includes('--allow-exotic');
const checkOnly = process.argv.includes('--check') || !!fileArg;
/** The weeknight rules plus "almost no effort" (docs/recipe-batch-2026-12.md), per serving. */
const BATCH_RULES = twentyMin
  ? { maxMin: 24, minProteinG: 30, minProteinShare: 0.25, kcal: [450, 750], maxLines: 7, minVegG: 100, maxEffort: 2 } as const
  : { maxMin: 30, minProteinG: 30, minProteinShare: 0.25, kcal: [480, 750], maxLines: 8, minVegG: 100, maxEffort: 1 } as const;
const rules: string[] = [];
const db = process.env.PGDATABASE ?? 'dineamite_test';

const entries = JSON.parse(execFileSync('psql', ['-At', '-d', db, '-c',
  'select coalesce(json_agg(c), \'[]\') from public.ingredient_catalog c'], { encoding: 'utf8' })) as CatalogEntry[];
if (entries.length === 0) throw new Error(`no catalogue in database ${db}: run npm run test:sql first`);
const catalog = new Catalog(entries);
const tagCatalog = new TagCatalog(JSON.parse(execFileSync('psql', ['-At', '-d', db, '-c',
  'select coalesce(json_agg(t), \'[]\') from public.tag_catalog t where t.household_id is null'], { encoding: 'utf8' })) as TagEntry[]);
const seenIdsLibrary = new Set<string>();
const seenTitlesLibrary = new Set<string>();
const recipes = JSON.parse(readFileSync(fileArg ?? `${root}supabase/seed/recipes.json`, 'utf8')) as SeedRecipe[];
if (fileArg) {
  // Ids and titles must be new to the library too.
  for (const r of JSON.parse(readFileSync(`${root}supabase/seed/recipes.json`, 'utf8')) as SeedRecipe[]) {
    seenIdsLibrary.add(r.id);
    for (const i of r.ingredients) seenIdsLibrary.add(i.id);
    seenTitlesLibrary.add(r.title.trim().toLowerCase());
  }
}

const errors: string[] = [];
const warnings: string[] = [];
const seenKeys = new Set<string>();
const seenIds = new Set<string>();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
function checkId(id: string, what: string) {
  if (!UUID.test(id ?? '')) errors.push(`${what} needs an id (a lowercase uuid)`);
  else if (seenIds.has(id) || seenIdsLibrary.has(id)) errors.push(`${what} has the duplicate id ${id}`);
  else seenIds.add(id);
}

// How seed recipes loaded before they had fixed ids are recognised: their
// source_url, or language and title for AI-generated recipes without one.
const keyOf = (r: SeedRecipe) => r.source_url ?? `${r.language}:${r.title.trim().slice(0, 200)}`;
const keySql = (alias: string) => `coalesce(${alias}.source_url, ${alias}.language || ':' || ${alias}.title)`;

function lit(v: unknown): string {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'number') return String(v);
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  return `'${String(v).replace(/'/g, "''")}'`;
}

const out: string[] = [
  '-- Generated by scripts/build-seed-library.ts from supabase/seed/recipes.json. Do not edit.',
  '-- Seed recipes (household_id null), with the fixed ids from recipes.json. Re-running skips',
  '-- recipes already loaded and brings the ones loaded earlier up to date.',
  'begin;',
];
const inserts: string[] = [];
const adoptRecipes: string[] = [];
const adoptLines: string[] = [];
const summary: string[] = [];
const facets: string[] = [];
const times: string[] = [];
const translationRows: string[] = [];
const componentRows: string[] = [];
const partLines: string[] = [];
const photoRows: string[] = [];
const names: string[] = [];
const macroRows: string[] = [];
const contentRows: string[] = [];
const wholeRows: string[] = [];
const roleRows: string[] = [];
const lineRows: string[][] = [];
const classified: RecipeClassification[] = [];

for (const r of recipes) {
  const where = `${r.title}:`;
  checkId(r.id, where);
  if (seenTitlesLibrary.has(r.title.trim().toLowerCase())) errors.push(`${where} a recipe of this title is already in the library`);
  r.ingredients.forEach((i, n) => checkId(i.id, `${where} line ${n + 1}`));
  if (!['en', 'fr', 'it'].includes(r.language)) errors.push(`${where} language ${r.language}`);
  if (!(r.servings > 0)) errors.push(`${where} servings ${r.servings}`);
  if (!r.source_url && !r.ai_generated_recipe) errors.push(`${where} no source_url`);
  if (r.source_url && !/^https?:\/\//.test(r.source_url)) errors.push(`${where} source_url must be a link`);
  const key = keyOf(r);
  if (seenKeys.has(key)) errors.push(`${where} duplicate ${r.source_url ? 'source_url' : 'language and title'}`);
  seenKeys.add(key);
  if (r.tags.length > MAX_TAGS) errors.push(`${where} ${r.tags.length} tags (max ${MAX_TAGS})`);
  for (const tag of r.tags) {
    // Seed tags are catalogue names; ingredients are in the ingredient list, not tags.
    const entry = tagCatalog.find(tag);
    if (entry?.name !== tag || entry.kind !== 'tag') {
      errors.push(`${where} tag "${tag}" ${entry?.kind === 'tag' ? `should be "${entry.name}"` : entry ? `is ${entry.kind === 'ingredient' ? 'an ingredient' : 'noise'}` : 'is not in tag_catalog'}`);
    }
  }
  if (r.cuisine && !r.tags.includes(r.cuisine)) warnings.push(`${where} cuisine "${r.cuisine}" missing from tags`);
  if (!r.steps.length) errors.push(`${where} no steps`);
  for (const lang of LANGUAGES) {
    const tr = r.translations?.[lang];
    if (lang === r.language) {
      if (tr) errors.push(`${where} translation into its own language (${lang})`);
    } else if (!tr?.title?.trim()) errors.push(`${where} no ${lang} title`);
    else if (tr.steps?.length !== r.steps.length || tr.steps.some((x) => !x?.trim())) {
      errors.push(`${where} ${lang} has ${tr.steps?.length ?? 0} steps, not ${r.steps.length}`);
    }
  }
  const translations = Object.fromEntries(LANGUAGES.filter((l) => l !== r.language && r.translations?.[l])
    .map((l) => [l, { title: r.translations[l]!.title.trim(), steps: r.translations[l]!.steps.map((x) => x.trim()) }]));
  // Stored with their measures as tokens ("[[200 °C]]", logic/measures.ts), read in either system.
  const storedSteps = r.steps.map(tokeniseMeasures);
  const storedTranslations = Object.fromEntries(Object.entries(translations)
    .map(([l, x]) => [l, { title: x.title, steps: x.steps.map(tokeniseMeasures) }]));
  if (!DIFFICULTIES.includes(r.difficulty)) errors.push(`${where} difficulty ${r.difficulty}`);
  const equipment = normaliseEquipment(r.equipment);
  if (JSON.stringify(equipment) !== JSON.stringify(r.equipment)) {
    errors.push(`${where} equipment must be { pots: whole number, oven: true/false, special: [...] } in display order`);
  }
  if (!equipment.pots && !equipment.special.includes('barbecue')) errors.push(`${where} no pots, pans or barbecue`);
  for (const k of equipment.special) {
    if (!(SPECIAL_EQUIPMENT as readonly string[]).includes(k)) errors.push(`${where} unknown special equipment "${k}"`);
  }
  if (r.image_url?.startsWith('/recipe-photos/')) {
    // Our photos go to the photo bucket (scripts/upload-photos.ts, which records each in
    // supabase/seed/photos.json); before that they live in supabase/seed/recipe-photos, with the small copy
    // lists and grids show (scripts/make_thumbnails.py).
    if (!photoKey(r.image_url)) {
      if (!existsSync(`${root}supabase/seed${r.image_url}`)) errors.push(`${where} photo ${r.image_url} not found in supabase/seed/recipe-photos`);
      const thumb = r.image_url.replace('/recipe-photos/', '/recipe-photos/thumb/');
      if (!existsSync(`${root}supabase/seed${thumb}`)) errors.push(`${where} thumbnail ${thumb} not found: run python3 scripts/make_thumbnails.py supabase/seed/recipe-photos`);
      errors.push(`${where} photo ${r.image_url} isn't in the photo bucket yet: run node scripts/upload-photos.ts`);
    }
  } else if (r.image_url && !r.image_url.startsWith('https://')) errors.push(`${where} image_url must be https:// or /recipe-photos/…`);
  for (const k of ['prep_min', 'cook_min'] as const) {
    if (!Number.isInteger(r[k]) || r[k] < 0) errors.push(`${where} ${k} must be a whole number of minutes`);
  }
  const totalMin = r.total_min ?? r.prep_min + r.cook_min;
  if (r.total_min !== undefined && r.total_min <= r.prep_min + r.cook_min) {
    errors.push(`${where} total_min ${r.total_min} isn't more than prep + cook: leave it out`);
  }
  if (!(totalMin > 0)) errors.push(`${where} no time`);
  const ratio = r.original_servings ? r.servings / r.original_servings : 1;
  const components = r.components?.length ? r.components.map((c) => Object.fromEntries(LANGUAGES.map((l) => [l, c[l]?.trim() ?? '']))) : null;
  if (r.components && !components) errors.push(`${where} components is empty: leave it out`);
  components?.forEach((c, k) => {
    for (const l of LANGUAGES) if (!c[l]) errors.push(`${where} part ${k + 1} has no ${l} name`);
    if (!r.ingredients.some((i) => i.component === k)) errors.push(`${where} part ${k + 1} (${c.en}) has no lines`);
  });
  for (const i of r.ingredients) {
    if (i.component === undefined) continue;
    if (!components || !Number.isInteger(i.component) || i.component < 0 || i.component >= components.length) {
      errors.push(`${where} "${i.text}" is in part ${i.component}, which doesn't exist`);
    }
  }

  const ingredients = r.ingredients.map((i, position) => {
    const ing = { ...catalog.normalise(parseIngredientLine(i.text)), guessed: !!i.guessed };
    const line = `${where} "${i.text}"`;
    if (!ing.catalog) errors.push(`${line} matches no catalogue ingredient (parsed name "${ing.name}")`);
    else if (ing.quantity === null && !ing.is_staple) warnings.push(`${line} has no amount`);
    else if (ing.quantity !== null && gramsOf(ing, ing.catalog) === null) {
      warnings.push(`${line} can't be weighed (${ing.unit} of ${ing.name} has no grams_per_unit): left out of macros`);
    }
    if (i.original_text) {
      const orig = catalog.normalise(parseIngredientLine(i.original_text));
      const [g, og] = [gramsOf(ing, ing.catalog), gramsOf(orig, orig.catalog)];
      if (orig.name !== ing.name) {
        errors.push(`${line} is ${ing.name} but original "${i.original_text}" is ${orig.name}`);
      } else if (g && og && !ing.is_staple) {
        // Scaled amounts are rounded (and small ones kept whole), so only flag a clearly wrong scale.
        const scale = g / og / ratio;
        if (scale < 0.6 || scale > 1.6) warnings.push(`${line} isn't ${r.servings}/${r.original_servings} of "${i.original_text}"`);
      }
    }
    return { ...ing, id: i.id, position, original_text: i.original_text ?? null, optional: !!i.optional, component: i.component ?? null };
  });
  const macros = estimateMacros(ingredients, r.servings);
  classified.push(classifyRecipe({
    titles: [r.title, ...Object.values(translations).map((x) => x.title)],
    servings: r.servings, tags: r.tags, cuisine: r.cuisine ?? null,
    steps: [...r.steps, ...Object.values(translations).flatMap((x) => x.steps)],
    prepMin: r.prep_min, cookMin: r.cook_min, totalMin, difficulty: r.difficulty, equipment,
    ingredients,
  }));
  // Roles: our own recipes carry reviewed ones (roles_confirmed); recipes from sites get the rules'.
  const rule = rolesOfRecipe({ title: r.title, steps: r.steps, servings: r.servings, starchIsDish: classified[classified.length - 1].parts?.starch_is_dish, ingredients });
  let roles: Role[] = rule.roles;
  let whole = rule.whole;
  let roleSource: RoleSource = 'rule';
  if (r.roles_confirmed) {
    const missing = r.ingredients.filter((i) => !isRole(i.role));
    if (missing.length) errors.push(`${where} roles_confirmed, but ${missing.length} lines have no role ("${missing[0].text}")`);
    if (typeof r.whole !== 'boolean') errors.push(`${where} roles_confirmed, but whole is not set`);
    roles = r.ingredients.map((i, k) => (isRole(i.role) ? i.role : rule.roles[k]));
    whole = r.whole ?? rule.whole;
    roleSource = 'confirmed';
  } else if (r.ingredients.some((i) => i.role !== undefined) || r.whole !== undefined) {
    errors.push(`${where} has roles but not roles_confirmed`);
  } else if (!r.source_url) {
    // Our own recipes ship only with reviewed roles (design doc: "Confirmed roles for our own library").
    (fileArg ? warnings : errors).push(`${where} has no reviewed roles (roles_confirmed)`);
  }
  wholeRows.push(`  (${lit(r.id)}::uuid, ${lit(whole)}, ${lit(roleSource)})`);
  ingredients.forEach((i, k) => roleRows.push(`  (${lit(i.id)}::uuid, ${lit(r.id)}::uuid, ${i.position}, ${lit(roles[k])}, ${lit(roleSource)})`));
  summary.push(`${r.language}  ${String(macros.proteinGPerServing ?? '?').padStart(5)} g  ${String(macros.kcalPerServing ?? '?').padStart(5)} kcal  ${r.title}`);
  if (checkRules) {
    const c = classified[classified.length - 1];
    const kcal = macros.kcalPerServing ?? 0;
    const protein = macros.proteinGPerServing ?? 0;
    const lines = ingredients.filter((i) => !i.optional && !(i.is_staple || i.catalog?.is_staple) && !i.catalog?.seasoning).length;
    const exotic = ingredients.filter((i) => i.catalog?.exotic).map((i) => i.name);
    const miss: string[] = [];
    if (!isHealthy(r.tags, c)) miss.push('not healthy (a protein, a base, 75 g+ vegetables, nothing fried, creamy or cheesy, fat ≤ the limit)');
    if (totalMin > BATCH_RULES.maxMin) miss.push(`${totalMin} min (max ${BATCH_RULES.maxMin})`);
    if (protein < BATCH_RULES.minProteinG) miss.push(`${protein} g protein (min ${BATCH_RULES.minProteinG})`);
    if (kcal && (protein * 4) / kcal < BATCH_RULES.minProteinShare) miss.push(`${Math.round((protein * 400) / kcal)} % of kcal from protein (min 25)`);
    if (kcal < BATCH_RULES.kcal[0] || kcal > BATCH_RULES.kcal[1]) miss.push(`${kcal} kcal (${BATCH_RULES.kcal.join('–')})`);
    if (lines > BATCH_RULES.maxLines) miss.push(`${lines} lines that aren't staples or optional (max ${BATCH_RULES.maxLines})`);
    if ((c.veg_g ?? 0) < BATCH_RULES.minVegG) miss.push(`${c.veg_g ?? 0} g vegetables (min ${BATCH_RULES.minVegG})`);
    if (exotic.length && !allowExotic) miss.push(`exotic: ${exotic.join(', ')}`);
    if (r.difficulty !== 'easy') miss.push(`difficulty ${r.difficulty}`);
    if ((c.effort_level ?? 3) > BATCH_RULES.maxEffort) miss.push(`effort level ${c.effort_level} (max ${BATCH_RULES.maxEffort})`);
    // In the 20-minute batch a soup's broth carries it: the classifier always reads a soup as brothy, never as having a condiment.
    if (!c.condiment && !(twentyMin && c.dish_families?.includes('soup'))) miss.push(`no condiment read (sauces: ${c.sauce_families?.join(', ') || 'none'}, texture ${c.sauce_level})`);
    rules.push(`${miss.length ? 'FAIL' : 'ok  '}  ${kcal} kcal ${protein} g ${c.veg_g} g veg ${lines} lines L${c.effort_level}  ${r.title}${miss.length ? `\n        ${miss.join('\n        ')}` : ''}`);
    if (miss.length) errors.push(`${where} breaks the batch rules (see above)`);
  }

  adoptRecipes.push(`  (${lit(r.id)}::uuid, ${lit(key)})`);
  for (const i of ingredients) adoptLines.push(`  (${lit(i.id)}::uuid, ${lit(r.id)}::uuid, ${i.position})`);
  inserts.push('', `-- ${r.title.replace(/\n/g, ' ')}`, 'with r as (',
    '  insert into public.recipes (id, household_id, title, source_type, source_url, source_name, image_path, image_source_url,',
    '    servings, original_servings, total_min, prep_min, cook_min, steps, tags, cuisine, kcal_per_serving, protein_g_per_serving,',
    '    macros_estimated, language, difficulty, equipment, ai_generated_recipe, translations, components)',
    `  select ${lit(r.id)}::uuid, null, ${lit(r.title.trim().slice(0, 200))}, 'seed', ${lit(r.source_url)}, ${lit(r.source_name)}, ${lit(imagePath(r.image_url))}, ${lit(r.image_source_url ?? imagePath(r.image_url))},`,
    `    ${r.servings}, ${lit(r.original_servings)}, ${lit(totalMin)}, ${lit(r.prep_min)}, ${lit(r.cook_min)}, ${lit(JSON.stringify(storedSteps))}::jsonb,`,
    `    array[${r.tags.map(lit).join(', ')}]::text[], ${lit(r.cuisine)}, ${lit(macros.kcalPerServing)}, ${lit(macros.proteinGPerServing)},`,
    `    ${lit(macros.estimated)}, ${lit(r.language)}, ${lit(r.difficulty)}, ${lit(JSON.stringify(equipment))}::jsonb, ${lit(!!r.ai_generated_recipe)},`,
    `    ${lit(JSON.stringify(storedTranslations))}::jsonb, ${components ? `${lit(JSON.stringify(components))}::jsonb` : 'null'}`,
    `  where not exists (select 1 from public.recipes x where x.id = ${lit(r.id)})`,
    '  returning id',
    ')',
    'insert into public.recipe_ingredients (id, recipe_id, position, name, quantity, unit, aisle, is_staple, guessed, raw_text, original_text, optional, component)',
    'select v.id, r.id, v.position, v.name, v.quantity, v.unit, v.aisle, v.is_staple, v.guessed, v.raw_text, v.original_text, v.optional, v.component',
    'from r, (values',
    ingredients.map((i) => `  (${lit(i.id)}::uuid, ${i.position}, ${lit(i.name)}, ${lit(i.quantity)}::real, ${lit(i.unit)}, ${lit(i.aisle)}::public.aisle, ${lit(i.is_staple)}, ${lit(i.guessed)}, ${lit(i.raw_text)}, ${lit(i.original_text)}, ${lit(i.optional)}, ${lit(i.component)}::smallint)`).join(',\n'),
    ') as v(id, position, name, quantity, unit, aisle, is_staple, guessed, raw_text, original_text, optional, component);');
  // Recipes loaded before difficulty and equipment existed, and households' copies of them, get them now.
  translationRows.push(`  (${lit(r.id)}::uuid, ${lit(JSON.stringify(storedTranslations))}::jsonb)`);
  componentRows.push(`  (${lit(r.id)}::uuid, ${components ? `${lit(JSON.stringify(components))}::jsonb` : 'null::jsonb'})`);
  for (const i of ingredients) partLines.push(`  (${lit(i.id)}::uuid, ${lit(r.id)}::uuid, ${i.position}, ${lit(i.component)}::smallint)`);
  photoRows.push(`  (${lit(r.id)}::uuid, ${lit(imagePath(r.image_url))}, ${lit(r.image_source_url ?? imagePath(r.image_url))})`);
  times.push(`  (${lit(r.id)}::uuid, ${lit(totalMin)}, ${lit(r.prep_min)}, ${lit(r.cook_min)})`);
  facets.push(`  (${lit(r.id)}::uuid, ${lit(r.difficulty)}, ${lit(JSON.stringify(equipment))}::jsonb)`);
  for (const i of ingredients) {
    names.push(`  (${lit(i.id)}::uuid, ${lit(r.id)}::uuid, ${i.position}, ${lit(i.name)}, ${lit(i.aisle)}::public.aisle, ${lit(i.is_staple)}, ${lit(i.optional)})`);
  }
  macroRows.push(`  (${lit(r.id)}::uuid, ${lit(macros.kcalPerServing)}::real, ${lit(macros.proteinGPerServing)}::real, ${lit(macros.estimated)})`);
  contentRows.push(`  (${lit(r.id)}::uuid, ${lit(r.title.trim().slice(0, 200))}, ${r.servings}, ${lit(r.original_servings)}::int, ${lit(totalMin)}::int, `
    + `${lit(r.prep_min)}::int, ${lit(r.cook_min)}::int, ${lit(JSON.stringify(storedSteps))}::jsonb, array[${r.tags.map(lit).join(', ')}]::text[], `
    + `${lit(r.cuisine)}, ${lit(r.difficulty)}, ${lit(JSON.stringify(equipment))}::jsonb, ${lit(r.source_name)}, ${lit(r.source_url)})`);
  lineRows.push([]);
  for (const i of ingredients) {
    lineRows[lineRows.length - 1].push(`  (${lit(i.id)}::uuid, ${lit(r.id)}::uuid, ${i.position}, ${lit(i.name)}, ${lit(i.quantity)}::real, ${lit(i.unit)}, ${lit(i.aisle)}::public.aisle, ${lit(i.is_staple)}, ${lit(i.guessed)}, ${lit(i.raw_text)}, ${lit(i.original_text)}, ${lit(i.optional)}, ${lit(i.component)}::smallint)`);
  }
}
// Recipes loaded before they had fixed ids take theirs first; whatever points at them follows
// (on update cascade). Lines are matched by position.
out.push('', '-- Fixed ids for seed recipes loaded before they had them.',
  'update public.recipes s set id = v.id',
  'from (values', adoptRecipes.join(',\n'), ') as v(id, key)',
  `where s.household_id is null and ${keySql('s')} = v.key and s.id <> v.id`,
  '  and not exists (select 1 from public.recipes x where x.id = v.id);',
  'update public.recipe_ingredients i set id = v.id',
  'from (values', adoptLines.join(',\n'), ') as v(id, recipe_id, position)',
  'where i.recipe_id = v.recipe_id and i.position = v.position and i.id <> v.id',
  '  and not exists (select 1 from public.recipe_ingredients x where x.id = v.id);');
out.push(...inserts);
// Fresh statistics after the inserts: on a table just emptied and refilled, the
// planner otherwise picks plans that take minutes for the updates below.
out.push('', 'analyze public.recipes, public.recipe_ingredients;');
// A seed line by its id; a household's copy of it by position. The lines are
// resolved first and joined on id: an OR in the join made Postgres compare
// every line with every line (tens of seconds per statement).
const lineOrCopy = 'cross join lateral (select v.id union all select c.id from public.recipes x'
  + ' join public.recipe_ingredients c on c.recipe_id = x.id and c.position = v.position'
  + ' where x.copied_from = v.recipe_id) as t(id)\nwhere i.id = t.id';
out.push('', '-- Difficulty and equipment for seed recipes (and copies) loaded before those fields existed.',
  'update public.recipes x set difficulty = v.difficulty, equipment = v.equipment',
  'from (values', facets.join(',\n'), ') as v(id, difficulty, equipment)',
  "where (x.id = v.id or x.copied_from = v.id) and x.difficulty is null and x.equipment is null;");
out.push('', '-- Prep, cook and total time for seed recipes (and copies) loaded before prep and cook existed.',
  'update public.recipes x set total_min = v.total_min, prep_min = v.prep_min, cook_min = v.cook_min',
  'from (values', times.join(',\n'), ') as v(id, total_min, prep_min, cook_min)',
  'where (x.id = v.id or x.copied_from = v.id) and x.prep_min is null and x.cook_min is null;');
// When the catalogue gets finer (vegetable stock split from chicken stock),
// recipes already loaded follow: renamed lines find their product again.
out.push('', '-- Ingredient names for seed recipes (and copies) loaded before the catalogue last changed.',
  'update public.recipe_ingredients i set name = v.name, aisle = v.aisle, is_staple = v.is_staple',
  'from (values', names.join(',\n'), ') as v(id, recipe_id, position, name, aisle, is_staple, optional)',
  `${lineOrCopy} and i.name is distinct from v.name;`);
// Optional lines are decided per recipe and can change as the library is reviewed.
out.push('', '-- Optional lines for seed recipes (and copies).',
  'update public.recipe_ingredients i set optional = v.optional',
  'from (values', names.join(',\n'), ') as v(id, recipe_id, position, name, aisle, is_staple, optional)',
  `${lineOrCopy} and i.optional is distinct from v.optional;`);
// Copies a household edited keep their own text: only untouched ones (same title) follow.
out.push('', '-- Translations for seed recipes and copies of them.',
  'update public.recipes x set translations = v.translations',
  'from (values', translationRows.join(',\n'), ') as v(id, translations)',
  'where (x.id = v.id or (x.copied_from = v.id and x.title = (select s.title from public.recipes s where s.id = v.id)))',
  '  and x.translations is distinct from v.translations;');
// Parts of the dish: seed recipes, and copies that haven't been given their own.
out.push('', '-- Parts of the dish for seed recipes, and copies without parts of their own.',
  'update public.recipes x set components = v.components',
  'from (values', componentRows.join(',\n'), ') as v(id, components)',
  'where (x.id = v.id or (x.copied_from = v.id and x.components is null)) and x.components is distinct from v.components;',
  'update public.recipe_ingredients i set component = v.component',
  'from (values', partLines.join(',\n'), ') as v(id, recipe_id, position, component)',
  `${lineOrCopy} and i.component is distinct from v.component`,
  '  and (i.id = v.id or i.component is null);');
// Photos can be added or replaced later. Copies follow only while they still show the seed's
// photo (the subquery reads the rows as they were before this update).
out.push('', '-- Photos for seed recipes and copies that still use the seed photo.',
  'update public.recipes x set image_path = v.image_path, image_source_url = v.image_source_url',
  'from (values', photoRows.join(',\n'), ') as v(id, image_path, image_source_url)',
  'where (x.id = v.id or (x.copied_from = v.id and x.image_path is not distinct from (select s.image_path from public.recipes s where s.id = v.id)))',
  '  and (x.image_path, x.image_source_url) is distinct from (v.image_path, v.image_source_url);');
out.push('', '-- Their macros follow the catalogue too.',
  'update public.recipes x set kcal_per_serving = v.kcal, protein_g_per_serving = v.protein, macros_estimated = v.estimated',
  'from (values', macroRows.join(',\n'), ') as v(id, kcal, protein, estimated)',
  'where (x.id = v.id or x.copied_from = v.id)',
  '  and (x.kcal_per_serving, x.protein_g_per_serving) is distinct from (v.kcal, v.protein);');
// Seed recipes follow recipes.json: a recipe loaded earlier takes the current title, times,
// steps, tags and ingredient lines (households' copies are their own and stay as they are).
// Nothing references a recipe line, so lines are replaced by id.
out.push('', '-- Content of seed recipes loaded earlier, as in recipes.json.',
  'update public.recipes x set title = v.title, servings = v.servings, original_servings = v.original_servings,',
  '  total_min = v.total_min, prep_min = v.prep_min, cook_min = v.cook_min, steps = v.steps, tags = v.tags,',
  '  cuisine = v.cuisine, difficulty = v.difficulty, equipment = v.equipment, source_name = v.source_name, source_url = v.source_url',
  'from (values', contentRows.join(',\n'),
  ') as v(id, title, servings, original_servings, total_min, prep_min, cook_min, steps, tags, cuisine, difficulty, equipment, source_name, source_url)',
  'where x.id = v.id and x.household_id is null',
  '  and (x.title, x.servings, x.original_servings, x.total_min, x.prep_min, x.cook_min, x.steps, x.tags, x.cuisine, x.difficulty, x.equipment, x.source_name, x.source_url)',
  '  is distinct from (v.title, v.servings, v.original_servings, v.total_min, v.prep_min, v.cook_min, v.steps, v.tags, v.cuisine, v.difficulty, v.equipment, v.source_name, v.source_url);');
// In groups of recipes, so no statement is too big to send on its own.
const LINE_GROUP = 100;
for (let g = 0; g < recipes.length; g += LINE_GROUP) {
  const ids = recipes.slice(g, g + LINE_GROUP).map((r) => `${lit(r.id)}::uuid`).join(', ');
  const rows = lineRows.slice(g, g + LINE_GROUP).flat();
  out.push('', `-- Ingredient lines of seed recipes ${g + 1}-${Math.min(g + LINE_GROUP, recipes.length)}, as in recipes.json: gone lines removed.`,
    'delete from public.recipe_ingredients i using public.recipes r',
    `where i.recipe_id = r.id and r.household_id is null and r.id in (${ids})`,
    `  and i.id not in (${rows.map((l) => l.replace(/^  \((.*?), .*$/, '$1')).join(', ')});`,
    '', `-- Ingredient lines of seed recipes ${g + 1}-${Math.min(g + LINE_GROUP, recipes.length)}: added or brought up to date.`,
    'insert into public.recipe_ingredients (id, recipe_id, position, name, quantity, unit, aisle, is_staple, guessed, raw_text, original_text, optional, component)',
    'select v.id, v.recipe_id, v.position, v.name, v.quantity, v.unit, v.aisle, v.is_staple, v.guessed, v.raw_text, v.original_text, v.optional, v.component',
    'from (values', rows.join(',\n'),
    ') as v(id, recipe_id, position, name, quantity, unit, aisle, is_staple, guessed, raw_text, original_text, optional, component)',
    'join public.recipes r on r.id = v.recipe_id and r.household_id is null',
    'on conflict (id) do update set position = excluded.position, name = excluded.name, quantity = excluded.quantity, unit = excluded.unit,',
    '  aisle = excluded.aisle, is_staple = excluded.is_staple, guessed = excluded.guessed, raw_text = excluded.raw_text,',
    '  original_text = excluded.original_text, optional = excluded.optional, component = excluded.component',
    'where (recipe_ingredients.position, recipe_ingredients.name, recipe_ingredients.quantity, recipe_ingredients.unit, recipe_ingredients.aisle,',
    '  recipe_ingredients.is_staple, recipe_ingredients.guessed, recipe_ingredients.raw_text, recipe_ingredients.original_text, recipe_ingredients.optional,',
    '  recipe_ingredients.component)',
    '  is distinct from (excluded.position, excluded.name, excluded.quantity, excluded.unit, excluded.aisle,',
    '  excluded.is_staple, excluded.guessed, excluded.raw_text, excluded.original_text, excluded.optional, excluded.component);');
}
// Roles (migrations/20261231000001_ingredient_roles.sql): seed recipes and households' copies of them,
// except a role a person set themselves.
out.push('', '-- Ingredient roles and whole dishes for seed recipes and copies of them.',
  'update public.recipes x set whole = v.whole, whole_source = v.source',
  'from (values', wholeRows.join(',\n'), ') as v(id, whole, source)',
  "where (x.id = v.id or x.copied_from = v.id) and x.whole_source is distinct from 'user'",
  '  and (x.whole, x.whole_source) is distinct from (v.whole, v.source);',
  'update public.recipe_ingredients i set role = v.role, role_source = v.source',
  'from (values', roleRows.join(',\n'), ') as v(id, recipe_id, position, role, source)',
  `${lineOrCopy} and i.role_source is distinct from 'user'`,
  '  and (i.role, i.role_source) is distinct from (v.role, v.source);');
out.push('', '-- Staples are strict (migrations/20261210000001_learned_staples.sql).', 'select public.narrow_staples();');
out.push('', 'commit;', '');

console.log(`${recipes.length} recipes, ${recipes.reduce((n, r) => n + r.ingredients.length, 0)} ingredient lines\n`);
console.log('lang  protein   kcal  (per serving, estimated from the catalogue)');
console.log(summary.join('\n'));
// Coverage of the classification (docs/recipe-classification.md): combinations,
// not counts. A gap or a pile-up here is a reason to add or vary recipes.
const count = (values: string[]) => {
  const m = new Map<string, number>();
  for (const v of values) m.set(v, (m.get(v) ?? 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ');
};
console.log('\nCoverage (classification, derived from ingredients and steps)');
console.log(`  dish families: ${count(classified.flatMap((c) => c.dish_families))}`);
console.log(`  proteins:      ${count(classified.flatMap((c) => c.protein_groups ?? ['unknown']))}`);
console.log(`  sauces:        ${count(classified.flatMap((c) => (c.sauce_families?.length ? c.sauce_families : ['none'])))}`);
console.log(`  heat:          ${count(classified.map((c) => `${c.heat_level ?? '?'}`))}`);
console.log(`  goals:         ${count(classified.flatMap((c) => c.nutrition_goals))}`);
console.log(`  intents:       ${count(classified.flatMap((c) => c.meal_intents))}`);
console.log(`  protein × dish: ${count(classified.flatMap((c) => (c.protein_groups ?? []).flatMap((p) => c.dish_families.map((d) => `${p}/${d}`))))}`);
console.log(`  lean × comfort: ${classified.filter((c) => c.nutrition_goals.includes('lean') && c.meal_intents.includes('comfort')).length}`);
if (rules.length) console.log(`\nBatch rules (per serving)\n${rules.join('\n')}`);
if (warnings.length) console.log(`\n${warnings.length} warnings:\n  ${warnings.join('\n  ')}`);
if (errors.length) {
  console.error(`\n${errors.length} errors:\n  ${errors.join('\n  ')}`);
  process.exit(1);
}
if (!checkOnly) {
  writeFileSync(`${root}supabase/seed_library.sql`, out.join('\n'));
  console.log('\nwrote supabase/seed_library.sql');
}
