# Database audit — December 2026

Scope: whether the database is structured correctly, easy to maintain, logical and fast enough to grow, in **number of households** and **number of countries**. I read the live development project directly (schema, constraints, indexes, RLS, functions, cron, `pg_stat_statements`, Supabase advisors) and the migrations up to `20270105000002_amounts.sql`. Nothing was changed. One write test ran inside a transaction and was rolled back.

Severity: **P0** = fix before production, **P1** = fix before growth (≈1k households or a second market), **P2** = cleanup / when convenient.

## Status (done on this branch)

`migrations/20270107000001_db_audit_fixes.sql`, tested by `tests/db_audit_fixes_test.sql`, covers the fixes that need no app change. What the apps and edge functions read keeps its shape.

| Finding | Done |
| --- | --- |
| S1 | Time zones are checked on save (`invalid_timezone`). |
| S2 | Prompts are worked out in one set-based statement, with the same rules and the same tests as before. Overlapping runs skip. `next_prompt_at` wasn't needed at this point. |
| S3 | `population_answers` reads an hourly snapshot (`population_totals` / `population_contributions`, cron `dineamite-population-stats`). Leaving the eaters out subtracts their part, which gives the same numbers as the old query, at most an hour old. |
| S5 | `catalog_version()` reads stored fingerprints (`catalog_meta`). They are the same md5s, recomputed only when a statement changes a shared row, so stored classifications stay valid. Delta sync is still to do. |
| S6, S7 | Every policy wraps `auth.uid()` / `my_household_id()` in a select, there is one permissive policy per action, and `library_recipes` is wrapped too. `recipe_ingredients` now carries `household_id`, which a trigger fills from the recipe, so its policies compare a column. The deck child tables still join `decks` by primary key. |
| S8, S10 | 28 indexes on foreign keys and on `grocery_add_batches.last_add_at`. |
| S9 | Recipe lines clear their recipe's classification once per statement, not once per line. Changes to the derived columns alone leave it. The seed's slow bulk updates had two more causes: an `OR` join (each line compared with every other line), now an id join through the copies' lines (`build-seed-library.ts`), and stale statistics right after the reload, now an `analyze`. The SQL test suite went from 17 min to 4 min. |
| L1, L2 | `purge_stale_rows()` runs daily: sent pushes go after 14 days, the AI cache after 90 days, and cards and portions of decks after 180 days. Swipes and decks are kept. Partitioning isn't done. |
| L3 | `updated_at` is maintained on `recipes` (ignoring classification) and on `member_goals`. |
| G2, G4 (first step) | `locales` (`ui` marks the languages the app's interface is translated into) and `regions` (measurement system) are reference tables. FKs replace the `CHECK` lists on `profiles.locale`, `recipes.language`, `households.region` and `allergen_regions.region`. `markets` / `product_markets` aren't done. |
| M1 (first step) | `recipe_ingredients.ingredient_id`, an FK to `ingredient_catalog(id)`, is filled from the name by a trigger. The other FKs still use the English name. |
| M7 | `scripts/check-migrations.sh` lists migrations not applied yet and fails on drift. |
| §5 | Trigger functions are no longer callable through the API. The membership helpers are for signed-in callers only. `pg_net`'s schema and leaked-password protection are dashboard steps. |

**Still to do**, because each one needs app or edge-function changes: G1 and G3 (translation tables, a language-neutral product key, grocery lines and pushes in the reader's locale), G4 and G5 (markets, per-market products, seasons and aisles), G6 and M4 (one eaters model, junction tables instead of arrays), the rest of M1 (ids instead of names in the remaining FKs), M2, M5 (classification in its own table), M6 (squash migrations when the production project is created; content import path), S4 (candidate RPC for deal-deck), S11, L4, M8–M10.

## Verdict

The base is sound and better than most apps at this stage. Every table has RLS, security-definer functions pin `search_path`, the central-vs-household split is clean, constraints are thorough, and there are SQL tests in CI. **Keep the general logic.**

Three things need work before the app scales:

1. **Geography isn't in the model yet.** Language, market and region are stored as columns (`name_fr`, `name_en`, `name_it`), as `CHECK` lists (`'eu','us'`) and as French defaults. Adding a fourth language or a second European market means changing the schema of 6–8 tables. That is the main structural fix, and it gets more expensive the longer it waits.
2. **A few code paths cost more for every household, or for all history, each time they run.** `enqueue_due_prompts`, `population_answers`, `catalog_version` and the full-library load in deal-deck are fine at 14 households. They will be the first things to fail, and the numbers below show when.
3. **Growth and lifecycle aren't planned.** About 50 rows per deck are kept forever, the push outbox is never purged, and content updates go through schema migrations with per-row triggers. Bulk updates already take 30–47 s.

## Snapshot (live dev project, 15 Dec 2026)

| | |
| --- | --- |
| Engine / region | Postgres 17.11, Supabase `eu-west-1` |
| Size | 96 MB, 42 public tables (+ `allergen_regions` from #175), 1 view, ~80 functions, 14 triggers, 5 cron jobs |
| Data | 17 users, 14 households, 1,339 recipes (all central), 17,406 recipe lines, 353 ingredients, 429 central products |
| Per deck (avg) | 11.9 cards, 21.7 portion rows, 14.7 swipes ≈ **50 rows per deck** |
| Advisors | Performance: 42 unindexed FKs, 10 `auth_rls_initplan`, 4 multiple permissive policies. Security: 44 SECURITY DEFINER exposed (mostly intended RPCs), pg_net in `public`, leaked-password protection off |

## What's right (keep it)

- **Tenancy model**: central rows (`household_id is null`) plus household rows in the same tables. Copy-on-write for recipes (`copied_from`, `recipes_one_copy`), overlays for products (`household_products`). `check_household_refs()` blocks references to another household's rows, which FKs can't do.
- **RLS** is on everywhere. Most policies already use `(select my_household_id())`, which is evaluated once per query.
- **Constraints**: dense `CHECK`s (ranges, quarter-portions, exclusive-or columns on `member_allergies` / `taste_rules` / `taste_signals`), partial unique indexes for business rules (`decks_one_open`, `taste_rules_one_diet`), generated columns for search keys.
- **Push queue**: `claim_push_outbox` uses a lease with `for update skip locked`, a bigint PK and a partial index on pending rows. That's the right pattern.
- **Reference data is moving to tables**: `measure_units` and `allergen_regions` (#175) are the right direction, and this audit asks to take it further.

---

## 1. Geography and languages (structural)

| # | Sev | Finding | Evidence | Recommendation |
| --- | --- | --- | --- | --- |
| G1 | **P0** | **Languages are columns.** Each new language means adding columns: `products.name_fr/name_en`, `ingredient_catalog.name/name_fr/name_it`, `ingredient_groups.name_fr/en/it`, `allergens.name_fr/en`, `allergen_regions.name_fr/en`, `appliances.name_fr/en`, `tag_catalog.name_en/name_fr` (no `it`). Recipes keep English in the base columns, plus `translations` jsonb `{fr, it}` and `components` jsonb `[{en,fr,it}]`. Aliases are one array that mixes languages (`mayonnaise: ["mayo","toum","maionese"]`). | schema | One pattern for every catalog: a stable key/uuid, plus a **translation table** `(entity_id, locale, name, aliases[])` with PK `(entity_id, locale)` and a GIN index on aliases per locale. For recipes: `recipe_translations(recipe_id, locale, title, steps, components, source_hash, status, translated_at)`. Adding Spanish then means inserting rows, not changing the schema. |
| G2 | **P0** | **The locale lists disagree.** `profiles.locale ∈ {en, fr}`, `recipes.language ∈ {en, fr, it}`, and recipes carry `it` translations. Every seed recipe has an Italian translation, but nobody can choose to read it (the app's UI is en/fr only, and one household is already in `Europe/Rome`). | constraints | A `locales(code)` reference table (BCP-47: `fr-FR`, `en-US`, `it-IT`), with FKs from every locale column instead of three `CHECK` lists. |
| G3 | **P0** | **French is the canonical name.** `products.name_fr` is `NOT NULL`, `search_key = product_key(name_fr)`, and `grocery_items.name` stores a copy of `name_fr`. The push payload carries `item_fr`/`item_en`. A product made by a US household gets a "French" name in English. | `put_grocery_item`, `enqueue_grocery_pushes` | Products get a language-neutral `key`. The list line keeps `product_id` and shows the name in the reader's locale, with free text only for custom lines. Pushes carry `product_id` and are rendered in the recipient's locale. |
| G4 | **P1** | **"Region" exists but is a `CHECK` list in several places.** `households.region ∈ {eu, us}` and `allergen_regions.region ∈ {eu, us}`, `products.region_defaults` jsonb keyed by region, and `'eu'` as the implicit fallback. "EU" isn't one market: the UK, Germany and Italy each differ in shops, pack sizes, aisles, seasons and allergen rules (the UK has its own list since Brexit). | `20270105000001_regions.sql` | A `markets` reference table (`code`, country/countries, default locale, measurement system, hemisphere, allergen regime, currency). FK from `households.market`. Replace the jsonb `region_defaults` with `product_markets(product_id, market, unit, qty, units[], available, exotic)`. Keep "region = measurement + allergen regime" as attributes of a market, not as the market itself. |
| G5 | P1 | **Market-specific facts are stored as if they held everywhere.** `ingredient_catalog.exotic` means "most *French* supermarkets don't sell it". `seasons ∈ {spring…}` holds only in the northern hemisphere. The `aisle` enum is one store layout. `households.timezone` defaults to `Europe/Paris` and `profiles.locale` to `fr`. | schema, seed README | `exotic` → `product_markets.available`. Seasons → months plus the market's hemisphere (or per market). Aisles → a reference table with per-market order and names (`household_aisle_order` already references it). Defaults come from the market, not from literals. |
| G6 | P1 | **Allergens: two models for one concept.** Members: `member_allergies` (normalized, FKs). Non-user eaters: `household_eaters.allergens text[]` and `allergy_groups text[]`, with no FK. A regional allergen list (`allergen_regions`) can't be enforced on the arrays. | schema | Make guests and eaters use the same junction table: `eater_allergies(eater_id, allergen \| group_key \| ingredient)`. Better still, see M4. |
| G7 | P2 | **Data residency.** A single primary in `eu-west-1` is right for France and Italy. For the US it adds ~100 ms per round trip, and deal-deck makes ~20. | project | Stay single-region until a law or a customer demands residency. Add a Supabase **read replica** (US) for read-heavy catalogue traffic, and move edge-function compute next to the DB. Keep everything household-scoped keyed by `household_id`, so moving a household to another cell later is a copy job. The blockers are the global aggregations (`population_answers`, §2) and user-keyed tables. |

## 2. Scale: costs that grow with households or history

The measured costs are from `pg_stat_statements` on the dev project. The extrapolations are linear and indicative.

| # | Sev | Finding | Evidence | Recommendation |
| --- | --- | --- | --- | --- |
| S1 | **P0** | **One bad time zone stops every household's prompts.** Members can `UPDATE households.timezone` (column grant plus the `households_update` policy), and nothing validates it. `enqueue_due_prompts` loops over all households, so one bad value raises for everyone. **Verified** in a rolled-back transaction: `time zone "Mars/Olympus" not recognized … enqueue_due_prompts`. | grant + function | A `BEFORE INSERT OR UPDATE OF timezone` trigger that runs `perform now() at time zone new.timezone` (as `create_household` already does). In the loop, put each household in its own `begin … exception` block, so one bad row can't stop the others. |
| S2 | **P1** | **`enqueue_due_prompts` loops over every household, every 5 min.** It takes 38 ms per call for 14 households (≈2.7 ms each), so ~27 s at 10k households and over 4 min at 100k. Runs start to overlap, and plpgsql runs it all in one transaction. | 13,990 calls, 534 s total | Store `next_prompt_at` / `next_reminder_at timestamptz` per household (set on change and after sending) with an index on them. The cron then becomes `where next_prompt_at <= now()`, one set-based `insert … select` into `push_outbox`. This also fixes DST naturally. |
| S3 | **P1** | **`population_answers` reads every user's full history on every deal.** It scans all `taste_signals` and all `swipes` (window functions per user), and takes 225 ms on average with fewer than 1,500 such rows. The cost grows with total app history, and every deal pays it. | 109 calls, 24.6 s total | A `recipe_population_stats(recipe_id, sum, weight, users, refreshed_at)` table, refreshed incrementally by cron (hourly or nightly). Leaving out the eaters' own answers: subtract their contributions on the fly (a few rows), or ignore them once n is large. This also makes it shippable per market/cell. |
| S4 | P1 | **deal-deck loads the whole library each time**: every recipe with its ingredients, the whole `ingredient_catalog`, the groups, the products, then `catalog_version()`. That's ~20 queries per deal. Fine at 1.3k recipes, heavy at 10k, or with several markets each having their own library. | `functions/deal-deck/index.ts:105-161` | Pre-filter in SQL: market/locale, diet, allergens, max minutes, already dealt. Keep catalogs in the function's memory keyed by version. Long term, a candidate RPC returns ~200 candidates with precomputed features instead of the library. |
| S5 | P1 | **`catalog_version()` takes the md5 of three entire tables on every call** (58 ms average, 402 calls). Clients call it to decide whether to download the whole catalogue again. | function | A `catalog_meta(name, revision bigint, changed_at)` row bumped by statement-level triggers. Add `updated_at` to catalog rows, so clients fetch **deltas** (`where updated_at > :since`) instead of everything. |
| S6 | P1 | **RLS on child tables costs a subquery per row.** Reading all `recipe_ingredients` as a user takes **328 ms** for 17k rows: two hashed subplans, because `ingredients_write` (ALL) also applies to SELECT next to `ingredients_select`. `library_recipes` calls `my_household_id()` **per row**, unwrapped (52 ms). `recipes` shows 19.8M index scans for 1,339 rows. | EXPLAIN ANALYZE, `pg_stat_user_tables` | (a) Split `ingredients_write` into INSERT/UPDATE/DELETE policies, so SELECT has one policy. (b) Wrap `my_household_id()` in `(select …)` in `library_recipes` and `goals_household_select`. (c) Replace `is_member(d.household_id)` per row in `portions_household_select`. (d) Denormalize `household_id` onto `recipe_ingredients`, `deck_cards`, `deck_members`, `swipes`, `member_portions`, so policies compare a column. This also enables partitioning (L2). |
| S7 | P1 | **10 policies call `auth.uid()` bare**, so it's evaluated per row: `profiles_*`, `households_delete`, `invites_select`, `goals_all`, `taste_all`, `push_subscriptions_all`, `push_devices_all`, `portions_select`, `grocery_presence_own`. There are also 4 tables with two permissive SELECT policies (`member_goals`, `member_portions`, `recipe_ingredients`, `taste_rules`). | advisor | Use `(select auth.uid())` everywhere. Merge each pair of permissive policies into one `USING (a OR b)`. |
| S8 | P1 | **42 unindexed foreign keys.** The ones that matter are on large tables or on cascade paths: deleting a recipe or an account scans these tables. `swipes(recipe_id)`, `deck_cards(recipe_id)`, `member_portions(recipe_id)`, `member_portions(user_id)`, `deck_members(user_id)`, `taste_signals(recipe_id/deck_id/meal_id/other_recipe_id)`, `meals(recipe_id)`, `meals(deck_id)`, `grocery_items(recipe_id/store_id)`, `household_recipes(recipe_id)`, `recipes(copied_from)` (used by `library_recipes` NOT EXISTS), `push_outbox(user_id)`, `invites(household_id)`. | advisor | Index those ~18. Skip FKs into tiny reference tables (`allergens`, `ingredient_groups`, `appliances`). |
| S9 | P1 | **Bulk content updates take 30–47 s**, because triggers run per row: `recipe_ingredient_product` resolves the product, and `clear_recipe_classification` **updates the parent recipe once per ingredient line**, rewriting a ~5 KB row up to ~13 times per recipe. | `pg_stat_statements` top 10 | Use statement-level triggers with transition tables (`referencing new table as …`), one recipe update per statement. Better: detect a stale classification by `content_hash <> classified_hash` instead of nulling it in a trigger. |
| S10 | P2 | `enqueue_grocery_pushes` runs every minute (7.5 ms, 68k calls) and seq-scans `grocery_add_batches` 68,750 times. | stats | Index `last_add_at`. That's acceptable to ~10k households. Later, enqueue on write with a delay (`send_after` column in `push_outbox`). |
| S11 | P2 | `put_grocery_item` takes 116 ms on average (product resolution, overlay and two inserts). That's the most frequent user write. | stats | Profile it after S6/S8. It probably comes from `resolve_product` → `find_product`'s array GIN lookup and from the triggers on `grocery_items`. |

## 3. Data lifecycle and growth

| # | Sev | Finding | Recommendation |
| --- | --- | --- | --- |
| L1 | **P0** | **`push_outbox` is never purged** (635 sent rows since October). `ai_cache` has no TTL. | A daily cron job that deletes rows sent more than 14 days ago. Give `ai_cache` an `expires_at`, purged by the same job. |
| L2 | P1 | **Deck history grows without limit**: ~50 rows per deck. At 5 decks a week, that's ≈13k rows per household per year: **≈130M rows/yr at 10k households, 1.3B at 100k**. deal-deck reads only recent history (last 1,000 swipes, the rotation window). `member_portions` and `deck_cards` matter only while a deck is open or recent. | Retention: keep `deck_cards`/`member_portions` for 90 days, keep `swipes` (learning signal) longer or roll them into a compact per-user/recipe summary. If kept long, partition `swipes`, `taste_signals` and `push_outbox` by month (`pg_partman`). That needs `household_id`/`created_at` on them (S6d). |
| L3 | P1 | **`updated_at` isn't maintained.** On `recipes`, 0 of 1,339 rows differ from `created_at`, although steps, translations and classification were changed by migrations. Without it, clients can't fetch deltas, and nobody can tell what changed when. | A standard `set_updated_at()` trigger on every mutable table, plus `updated_at` on catalogs (S5). |
| L4 | P2 | No row history for central content (who changed a product or a recipe, and when). Moderation will need it once more editors (and markets) exist. | An `audit.log` table filled by a generic trigger on the central catalogs only, or pgAudit (already in LAUNCH-TODO). |

## 4. Modelling and maintainability

| # | Sev | Finding | Recommendation |
| --- | --- | --- | --- |
| M1 | **P0** | **The ingredient catalog has two identities.** `name` (English text) is the PK and `id uuid` is unique too. FKs use the English name with `ON UPDATE CASCADE` (`allergen_ingredients`, `ingredient_group_members`, `member_allergies`, `products.ingredient`). `recipe_ingredients.name` is free text matched by name, with **no FK** (335 distinct names, all in the catalog today, enforced by nothing). Renaming an English label rewrites rows across the database, and the data model is tied to English. | Make `id` the PK. FKs use `ingredient_id`. `recipe_ingredients` gets `ingredient_id` (FK, nullable for unmatched imports) and keeps `raw_text` for display. Names move to translations (G1). Do this **before** production: it's the most invasive change, and it only gets harder. |
| M2 | P1 | **Ingredients and products overlap.** 353 of 429 central products are 1:1 with an ingredient, and both have their own aisle, aliases and names. `products.ingredient` is `UNIQUE`, so one ingredient can't have different products per market. `tag_catalog` also has `kind='ingredient'` rows. | Define the boundary: **ingredient** = culinary/nutrition concept (global), **product** = what you buy (per market, via `product_markets`). Drop `UNIQUE(ingredient)` in favour of `UNIQUE(ingredient, market)`. Retire the ingredient tags. |
| M3 | P1 | **Three ways to model a closed set**, chosen case by case. Postgres enums (`aisle`, `deck_status`, `recipe_source`…): values can't be removed, and `deck_status.tiebreak` and `recipe_source.photo/ai` are dead. Text + `CHECK` (`difficulty`, `role`, `diet_class`, `platform`, `age_band`, `locale`, `region`). Reference tables (`allergens`, `appliances`, `measure_units`). | Rule: **reference table + FK** for anything that varies by market or language, or that the content team extends (aisle, locale, market, region, allergen, unit, cuisine, appliance). **`CHECK`** for small code-defined states (`status`, `verdict`, `role`). Avoid new enums. |
| M4 | P1 | **Arrays hold foreign keys that nothing enforces**: `decks.who_eating uuid[]`, `decks.extra_eaters uuid[]`, `household_eaters.never_products uuid[]`, `household_eaters.allergens/allergy_groups text[]`, `grocery_add_batches.item_ids`, `households.equipment text[]` (trigger-checked). A deleted user or product stays in them. | Junction tables (`deck_eaters(deck_id, user_id \| eater_id)`, `eater_rules`). Consider **one `eaters` model**: `household_eaters` with an optional `user_id`, so members and guests share rules, allergies and portions. That removes the duplication found in G6. |
| M5 | P1 | **Derived caches sit inside the canonical `recipes` row**: `classification` (~1 KB jsonb), `classified_with`, and soon the translations. Every reclassification rewrites the whole ~5 KB row and its TOAST, and the "is it stale" logic is spread over triggers. | `recipe_classifications(recipe_id PK, version, content_hash, data jsonb, computed_at)`. A recipe is stale when `content_hash` differs. No triggers needed. |
| M6 | P1 | **Schema and content are mixed in migrations.** `seed_library.sql` is 29 MB, and wording fixes (`kettle_wording`, `french_wording`) and recipe deletions run as migrations. There are 84 migrations for a pre-production schema. On a fresh production database, replaying them all is slow and runs content fixes against data that may not exist. | Before prod, **squash** into one baseline schema migration. From then on, **content** goes through an idempotent import (upsert by stable id, versioned by `catalog_meta.revision`), run by CI or an admin tool. **Schema** goes through migrations only. CI already rebuilds `seed_library.sql`, so the import can use the same JSON. |
| M7 | P1 | **Schema drift risk.** The live dev DB got `20270105000001_regions` while this audit ran, before the branch had it. Applying migrations from laptops (LAUNCH-TODO already lists it) lets the live schema differ from `main`. | Production migrations only from CI (`supabase db push`). A CI job that diffs `supabase db diff --linked` against the repo and fails on drift. |
| M8 | P2 | `taste_signals.key` is a generated string concatenating six columns, used for uniqueness. | Postgres 15+: `UNIQUE NULLS NOT DISTINCT (user_id, kind, recipe_id, deck_id, meal_id, other_recipe_id, style_dim)` on real columns. |
| M9 | P2 | `my_household_id()` still has `order by joined_at limit 1`, although `household_members_one_per_user` makes it at most one row. The "one household per user" rule is wired into ~40 RPCs. | Fine if it's the product rule (it was decided in October). Write it in SETUP.md. If family plus flat-share ever matters, the fix is `profiles.current_household_id` and explicit `p_household` in RPCs. Every user-scoped table is already correct for that. |
| M10 | P2 | UUIDv4 keys on append-heavy tables (`swipes`, `taste_signals`, `recipe_ingredients`) scatter inserts across the index. | Nothing to do now. When moving to PG 18, use `uuidv7()` defaults on the high-volume tables. |

## 5. Security notes (from the advisors)

Not the focus here, but worth closing before production:

- Trigger functions (`on_swipe`, `recipe_ingredient_product`, `clear_recipe_classification`, `on_grocery_item_added`) and `rls_auto_enable` have `EXECUTE` granted to `anon`/`authenticated`. They can't do anything when called directly (they return `trigger`), but revoking keeps the API surface and the advisor list clean.
- `is_member`, `is_owner`, `shares_household` and `my_household_id` are callable by `anon` (they return false or null without a JWT). Revoke from `anon`.
- `pg_net` is installed in `public`: move it to `extensions`. Turn on leaked-password protection in Auth.
- `households_update` lets any member change `timezone`/`region`/`prompt_time`. Good that `owner_id` isn't granted; validate the rest (S1).

---

## Action plan

**Before production (P0), ~1–2 weeks.** These are the changes that get harder after launch.

1. Validate `households.timezone` and isolate each household in the prompt loop (S1).
2. Ingredient identity by uuid; `recipe_ingredients.ingredient_id` FK (M1).
3. `locales` and `markets` reference tables; FKs replace the `CHECK` lists; `households.market` (G2, G4).
4. Translation tables for the catalogs and `recipe_translations`; a language-neutral product key; grocery lines and pushes rendered per locale (G1, G3).
5. Purge `push_outbox` and `ai_cache` (L1).
6. Squash the migrations into a baseline; set up a separate content import path; CI-only production migrations with a drift check (M6, M7).

**Before growth (P1).** Each item is independent and can ship on its own.

- RLS: wrap `auth.uid()`/`my_household_id()`, split ALL policies, merge permissive pairs, index the ~18 FKs (S6–S8). This is one migration, with the existing isolation tests as a safety net.
- `next_prompt_at`, set-based prompts (S2). `recipe_population_stats` (S3). `catalog_meta` with delta sync (S5). Statement-level content triggers or content hashes (S9, M5).
- `household_id` on deck child tables; retention for deck history; partitioning plan (S6d, L2). `updated_at` triggers (L3).
- `product_markets`, market-aware seasons, aisles and availability (G5, M2). Unify the eater models (G6, M4).

**Rough capacity without changes:** comfortable to ~1k households in one market. The first failures come from S2 (prompt cron overlap) and S3 (deal latency), somewhere between 5k and 20k households, depending on activity.
