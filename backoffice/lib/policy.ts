// What each table is, and what the back office may change in it.
//
// Every table is read-only unless it is listed here with `update`, `insert` or
// `delete`. A table added by a later migration therefore shows up, readable,
// but can't be changed until someone writes its rule here.
//
// Even where a table allows updates, some columns never change from here
// (LOCKED_ALWAYS, the primary key, identity and generated columns, and every
// foreign key unless the rule names it in `columns`): they tie rows to a
// household or a person, or are caches the database computes. Every write runs
// in a transaction with the table's triggers, is previewed first (the preview
// runs it and rolls back, so it shows what the triggers and cascades would
// touch), only lands if the row hasn't changed since it was loaded, and is
// logged to the audit file.

export interface TableRule {
  group: string;
  about: string;
  /** Column shown in place of an id when another table links here. */
  label?: string;
  /** Allowed operations. */
  update?: boolean;
  insert?: boolean;
  delete?: boolean;
  /** Columns that may be updated. Omitted: every column that isn't locked. */
  columns?: string[];
  /** More columns to lock on top of the defaults. */
  lock?: string[];
  /** SQL condition on the row (alias t): only rows that pass can be changed. */
  rows?: string;
  /** Why other rows can't be changed, shown in the editor. */
  rowsWhy?: string;
  /** Shown above the table: what to know before changing it. */
  note?: string;
}

export const GROUPS = [
  'Accounts & households',
  'Taste & goals',
  'Tonight',
  'Recipes',
  'Groceries',
  'Catalogue',
  'Notifications',
  'System',
] as const;

/** Never updated from the back office, in any table. */
export const LOCKED_ALWAYS = [
  'id', 'created_at', 'updated_at', 'household_id', 'user_id', 'owner_id', 'created_by',
  // Caches the database or deal-deck computes.
  'classification', 'classified_with', 'search_key', 'match_keys', 'steps_tokens', 'ingredient_id',
];

const SEED_NOTE =
  'Shared rows come from seed.sql. A change made here stays on this database only: copy it into seed.sql too, or a new project won\'t have it.';

export const RULES: Record<string, TableRule> = {
  // Accounts & households ----------------------------------------------------
  profiles: {
    group: 'Accounts & households', label: 'first_name',
    about: 'One per signed-up person (id = auth.users.id): first name, colour, language, onboarding.',
    update: true, columns: ['first_name', 'color', 'locale', 'push_enabled', 'push_muted', 'onboarded_at'],
    note: 'Clearing onboarded_at sends the person back through onboarding at their next launch.',
  },
  households: {
    group: 'Accounts & households', label: 'name',
    about: 'A household: name, owner, time zone, notification times, region, deck defaults, kitchen equipment.',
    update: true, columns: ['name', 'timezone', 'prompt_time', 'reminder_time', 'region', 'deck_defaults', 'equipment'],
    note: 'Ownership and membership change in the app (invites, leave, remove), not here.',
  },
  household_members: {
    group: 'Accounts & households',
    about: 'Who belongs to which household. One household per person; the server functions rely on it.',
  },
  household_eaters: {
    group: 'Accounts & households', label: 'name',
    about: 'People who eat with the household without an account (children, guests who come often).',
    update: true, columns: ['name', 'age_band', 'portion'], delete: true,
  },
  invites: {
    group: 'Accounts & households', label: 'code',
    about: '6-character invite codes, valid 48 hours, single use. Expired ones are purged nightly.',
    delete: true,
  },
  app_admins: {
    group: 'Accounts & households',
    about: 'Who edits the shared catalogue in the app (Us › Edit the catalog). Managed under Accounts, in dev.',
  },
  test_accounts: {
    group: 'Accounts & households',
    about: 'Accounts reset to a fresh onboarding at every sign-in. Managed under Accounts, in dev.',
  },

  // Taste & goals --------------------------------------------------------------
  member_goals: {
    group: 'Taste & goals',
    about: 'Each person\'s dinner goals: kind, calories, protein, carbs, fat, fibre, servings.',
    update: true,
  },
  taste_rules: {
    group: 'Taste & goals', label: 'value',
    about: 'Never / love rules on an ingredient, product, group or tag, and the diet rule.',
    delete: true,
  },
  member_allergies: {
    group: 'Taste & goals',
    about: 'Allergies: an allergen, an ingredient or a group, for a person or an eater.',
    delete: true,
  },
  taste_signals: {
    group: 'Taste & goals',
    about: 'Choices beyond deck swipes: quiz answers, pass reasons, ratings. They feed the taste profile.',
    delete: true,
    note: 'Deleting a signal changes the person\'s taste profile from their next deck.',
  },
  population_contributions: { group: 'Taste & goals', about: 'Each person\'s contribution to a recipe\'s popularity (computed).' },
  population_totals: { group: 'Taste & goals', about: 'Popularity per recipe across everyone (computed nightly).' },

  // Tonight --------------------------------------------------------------------
  decks: {
    group: 'Tonight', label: 'for_date',
    about: 'One deal of 15 cards for an evening: who eats, filters, mood, status, the matched recipe.',
    note: 'Written by deal-deck and the swipe rules. Read-only: editing a live deck would break matching.',
  },
  deck_cards: { group: 'Tonight', about: 'The cards of a deck, in order, with their scores.' },
  deck_members: { group: 'Tonight', about: 'Each person\'s progress through a deck (counts only).' },
  member_portions: { group: 'Tonight', about: 'Each person\'s plate for each card: calories, protein, servings, fits.' },
  swipes: { group: 'Tonight', about: 'Each person\'s verdict per card (pass / yes / must).' },
  meals: {
    group: 'Tonight', label: 'for_date',
    about: 'What is planned or cooked each evening (one per household and date).',
    update: true, columns: ['status', 'listed_at'], delete: true,
  },
  dinner_suggestions: {
    group: 'Tonight',
    about: 'Another match of a shared deck suggested for a decided evening, and its answer.',
  },
  plan_days: {
    group: 'Tonight',
    about: 'The usual week: cook at home or not, per weekday (1 = Monday).',
    update: true, columns: ['cook_at_home'],
  },
  plan_dates: {
    group: 'Tonight',
    about: 'This week: cook at home or not for one date. Wins over plan_days.',
    update: true, columns: ['cook_at_home'], delete: true,
  },

  // Recipes --------------------------------------------------------------------
  recipes: {
    group: 'Recipes', label: 'title',
    about: 'Every recipe. household_id null = the seed library everyone shares; otherwise a household\'s own.',
    update: true, delete: true,
    columns: ['title', 'servings', 'prep_min', 'cook_min', 'total_min', 'difficulty', 'cuisine', 'tags',
      'collection', 'image_path', 'source_name', 'source_url'],
    rows: 't.household_id is not null',
    rowsWhy: 'Seed library recipe: it is rewritten from supabase/seed/recipes.json on every seed run. Edit recipes.json and rebuild instead.',
  },
  recipe_ingredients: {
    group: 'Recipes', label: 'name',
    about: 'One row per ingredient line of a recipe.',
    update: true, delete: true, columns: ['quantity', 'unit', 'aisle', 'is_staple', 'optional'],
    rows: 't.household_id is not null',
    rowsWhy: 'Line of a seed library recipe: edit supabase/seed/recipes.json and rebuild instead.',
  },
  household_recipes: {
    group: 'Recipes',
    about: 'A household\'s rating (1–5 stars) and favourite heart per recipe.',
    update: true, columns: ['stars', 'favorite'], delete: true,
  },
  library_recipes: { group: 'Recipes', about: 'View: what a household sees on the Recipes tab.' },
  recipe_ingredient_amounts: { group: 'Recipes', about: 'View: every recipe line in metric and US measures.' },

  // Groceries --------------------------------------------------------------------
  grocery_items: {
    group: 'Groceries', label: 'name',
    about: 'The shared lists. Cleared items keep cleared_at and stay a year (usuals, "probably at home").',
    update: true, columns: ['name', 'quantity', 'unit', 'aisle', 'checked_at', 'cleared_at'], delete: true,
  },
  household_products: {
    group: 'Groceries',
    about: 'Per household and product: remembered aisle or store, how often added, pinned / hidden.',
    update: true, columns: ['aisle', 'pinned', 'hidden'], delete: true,
  },
  household_stores: {
    group: 'Groceries', label: 'name',
    about: 'Stores (Picard…), each a section of the list among the aisles.',
    update: true, columns: ['name', 'position'],
  },
  household_aisle_order: {
    group: 'Groceries', about: 'A household\'s aisle order.',
    update: true, columns: ['position'],
  },
  household_staples: { group: 'Groceries', about: 'What a household always has at home.', delete: true },
  household_staple_skips: { group: 'Groceries', about: 'Staples a household keeps unticking (learned).', delete: true },
  grocery_add_batches: { group: 'Groceries', about: 'Items added in the last minutes, for the "N items added" push.' },
  grocery_presence: { group: 'Groceries', about: 'Who is looking at the list right now (no push for them).' },

  // Catalogue --------------------------------------------------------------------
  ingredient_catalog: {
    group: 'Catalogue', label: 'name',
    about: 'Canonical ingredients: names, aisle, macros per 100 g, weights, diet class, seasons, traits.',
    update: true, note: `${SEED_NOTE} Changing macros or traits clears the recipes' classification, which deal-deck recomputes.`,
  },
  products: {
    group: 'Catalogue', label: 'name_fr',
    about: 'The real items behind list lines. household_id null = the shared catalogue; otherwise a household\'s own item.',
    update: true, columns: ['name_fr', 'name_en', 'aliases', 'default_aisle', 'default_unit', 'default_qty', 'suggested_units',
      'price_category', 'price_unit'],
    note: `${SEED_NOTE} price_category (an Open Food Facts category, "en:carrots") and price_unit (kg, l or piece) go together: set both or neither.`,
  },
  markets: {
    group: 'Catalogue', label: 'name_en',
    about: 'Where one price holds (a country). import_prices: whether the weekly import reads its prices (docs/PRICES.md).',
    update: true, columns: ['name_en', 'name_fr', 'import_prices', 'position'],
  },
  product_prices: {
    group: 'Catalogue',
    about: 'Typical price of a product in a market: the median per kg, l or piece, and its usual pack size.',
    update: true, insert: true, delete: true,
    note: 'The weekly import rewrites rows from Open Prices, and estimates once it has enough data; set source to manual for a price it must never overwrite. The app shows ±10 % around the median.',
  },
  product_regions: {
    group: 'Catalogue',
    about: 'What a region does differently for a product: pack size, units, or not sold there.',
    update: true, insert: true, delete: true, note: SEED_NOTE,
  },
  ingredient_groups: {
    group: 'Catalogue', label: 'name_en',
    about: 'Families of ingredients a "never" rule or an allergy can name (Pork (all), Dairy…).',
    update: true, columns: ['name_fr', 'name_en', 'name_it', 'aliases', 'position'], note: SEED_NOTE,
  },
  ingredient_group_members: {
    group: 'Catalogue', about: 'Which ingredients are in which group.',
    insert: true, delete: true, note: SEED_NOTE,
  },
  allergens: {
    group: 'Catalogue', label: 'name_en', about: 'Allergens people can pick.',
    update: true, columns: ['name_fr', 'name_en', 'position'], note: SEED_NOTE,
  },
  allergen_regions: {
    group: 'Catalogue', about: 'Each region\'s major allergens, in its order and words.',
    update: true, columns: ['position', 'name_fr', 'name_en'], note: SEED_NOTE,
  },
  allergen_ingredients: {
    group: 'Catalogue', about: 'Which catalogue ingredients contain which allergen.',
    insert: true, delete: true, note: SEED_NOTE,
  },
  tag_catalog: {
    group: 'Catalogue', label: 'name',
    about: 'Recipe tags. household_id null = shared; otherwise a household\'s own tag.',
    update: true, columns: ['kind', 'name_en', 'name_fr', 'aliases'],
    note: `${SEED_NOTE} The name is what recipes store, so it never changes here.`,
  },
  appliances: {
    group: 'Catalogue', label: 'name_en', about: 'The kitchen appliances onboarding asks about.',
    update: true, columns: ['name_fr', 'name_en', 'position'], note: SEED_NOTE,
  },
  measure_units: { group: 'Catalogue', about: 'Every unit: what it measures, its size and system. Conversions depend on it.' },
  regions: { group: 'Catalogue', label: 'name_en', about: 'Europe and the US: measuring system and order.' },
  locales: { group: 'Catalogue', label: 'name', about: 'Languages.' },
  catalog_meta: { group: 'Catalogue', about: 'Catalogue fingerprints the app checks to know when to re-download.' },

  // Notifications --------------------------------------------------------------------
  push_outbox: {
    group: 'Notifications', about: 'Notifications queued, sent or failed (push-dispatch drains it).',
    delete: true,
  },
  push_subscriptions: { group: 'Notifications', about: 'Web Push endpoints, one per browser.', delete: true },
  push_devices: { group: 'Notifications', about: 'Native push tokens (Expo), one per phone.', delete: true },

  // System --------------------------------------------------------------------
  ai_cache: {
    group: 'System', about: 'Cached link imports, so the same page is never fetched twice.',
    delete: true, note: 'Deleting an entry makes the next import of that link fetch it again.',
  },
  health_checks: {
    group: 'System',
    about: 'Results of the scheduled checks of the services the app depends on (Dashboard › System health).',
  },
  'audit.content_changes': {
    group: 'System',
    about: 'Who changed the shared catalogue and library from the app, and when (the database\'s own log).',
  },
};

export function ruleFor(tableId: string): TableRule {
  return RULES[tableId] ?? { group: 'System', about: '' };
}

/** Columns that never change in an update of this table, whatever the rule says. */
export function lockedColumns(
  table: { primaryKey: string[]; columns: { name: string; generated: boolean }[]; foreignKeys: { columns: string[] }[] },
  rule: TableRule,
): Set<string> {
  const locked = new Set([...LOCKED_ALWAYS, ...table.primaryKey, ...(rule.lock ?? [])]);
  for (const c of table.columns) if (c.generated) locked.add(c.name);
  for (const fk of table.foreignKeys) for (const c of fk.columns) if (!rule.columns?.includes(c)) locked.add(c);
  return locked;
}

/** The columns an update may set. */
export function updatableColumns(
  table: Parameters<typeof lockedColumns>[0],
  rule: TableRule,
): string[] {
  if (!rule.update) return [];
  const locked = lockedColumns(table, rule);
  return table.columns
    .map((c) => c.name)
    .filter((c) => !locked.has(c) && (!rule.columns || rule.columns.includes(c)));
}
