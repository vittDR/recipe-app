# Production-readiness audit — 16 December 2026

Scope: the whole repository, from back end to front end: 96 migrations and the SQL tests, 5 edge functions and `_shared/logic`, `shared/`, the Expo app (native and web), the back office, `scripts/`, CI and the repo's hygiene. Nothing was changed. The migrations were replayed on a throwaway local Postgres 16 to read the final state of each function, grant and policy. Nothing remote was contacted.

Baseline: `npm run test:logic` gives 329 pass, 0 fail. The mobile typecheck and lint were not run (no `node_modules` here); CI runs them.

Earlier audits (now in [archive/](archive/): `AUDIT-2026-10`, `AUDIT-2026-12`, `AUDIT-2026-12-factoring`, `DB-AUDIT-2026-12`) were checked item by item. Most of their fixes are real (§7). This document lists only what is **still open or new**.

## Status (17 December 2026)

Everything that code could fix is fixed on this branch, in four commits (tooling, database, edge functions, app) and a fifth after an independent review of those changes. What remains needs accounts, consoles, legal work or a product decision, and is tracked in [LAUNCH-TODO.md](LAUNCH-TODO.md).

Checks after the fixes: `test:sql` passes, `test:logic` gives 396 pass, `deno check` passes (functions and logic tests), the mobile typecheck is clean, lint shows 0 errors and 47 warnings (unchanged), the web export succeeds, the back office has 16/16 passing, and the seed library is byte-identical.

| Finding | Status |
| --- | --- |
| 1.1 Row cap | **Fixed.** `selectAll()` in the app, `readAll` in deal-deck; stable ordering. `config.toml` pins Max Rows at 1000. |
| 1.2 Invites | **Fixed.** 10-character codes without modulo bias; 10 wrong tries an hour; `preview_invite` dropped; per-user lock. Old 6-character codes work until they expire. *Later: back to 6 characters by choice (`20270120000001`), with 5 wrong tries an hour (`20270120000002`); the other protections stay.* |
| 1.3 AI import | **Fixed and switched off.** Off unless `AI_IMPORT_ENABLED=true`. When on: Haiku-class model, 4000 tokens, 20 a person a day, cache keyed by post, "no recipe" cached. |
| 1.4 Realtime | **Fixed.** Removing a list line is a soft delete; allergy channels are filtered to the household. |
| 1.5 Allergies | **Fixed.** Matching by name, catalogue reading and product ingredient, across languages, accents, plurals and aliases; tests added. |
| 1.6 Web headers / token | **Fixed** (CSP, HSTS, framing and the rest). The web token stays in `localStorage`, which the CSP now protects. |
| 1.7 Staging | **Deferred** to the production build-out (LAUNCH-TODO §1). Scripts and the back office already refuse non-dev projects. |
| 1.8 Claude SQL rule | **Fixed** (removed). |
| 1.9 Deploy gating | **Fixed.** Web and Supabase deploys require CI passed on `main`; there is a Supabase deploy workflow. |
| 1.10 Error boundary | **Fixed.** Crash reporting needs an account (LAUNCH-TODO §7). |
| 1.11 Password reset | **To do** (LAUNCH-TODO §3). Changing the password now asks for the current one. |
| 2.1 Library weight | **Fixed in part.** Slim select, one load shared by every screen. Keeping it on the device is LAUNCH-TODO §11. |
| 2.2 Shared queries | **Fixed.** One store per query key. |
| 2.3 Tonight round trips | **Open** (LAUNCH-TODO §11). |
| 2.4 deal-deck cost | **Fixed in part.** Catalogue cached per version, every page read. The style model's cost isn't measured yet (LAUNCH-TODO §10). |
| 2.5 Reclassification stampede | **Fixed in part.** Recipes with nothing usable are always classified, refreshes are capped at 200 a deal. A scheduled job is LAUNCH-TODO §5. |
| 2.6 Population stats | **Fixed** (incremental, same results). Swipe retention is a decision (LAUNCH-TODO §2). |
| 2.7 FK indexes | **Fixed.** |
| 2.8 Startup parsing | **Fixed** (each catalogue parsed once). |
| 2.9 Search | **Fixed** (debounced). |
| 2.10 Repo and CI weight | **Fixed in part.** CI de-duplicated, cached, with timeouts; build number without unshallowing. The photos leave git with the production move (LAUNCH-TODO §1). |
| 3.1 Privilege guard | **Fixed.** Default privileges revoked, guard test with allowlist, isolation tests. |
| 3.2 Household race | **Fixed** (lock). The multi-household decision is LAUNCH-TODO §11. |
| 3.3 photo-upload | **Fixed** (config, streamed cap, daily quota, key check). The orphan sweeper is LAUNCH-TODO §5. |
| 3.4 Import hardening | **Fixed.** Check DNS on the first deploy (LAUNCH-TODO §5). |
| 3.5 Push | **Fixed** (retries, receipts, VAPID, constant-time secret). `claim_push_device` was left as it is, a deliberate choice. |
| 3.6 Direct writes | **Fixed in part.** `added_by`/`checked_by` enforced, market follows region. Routing every write through RPCs is LAUNCH-TODO §11. |
| 3.7 URLs | **Fixed** (client and database). |
| 3.8 Native session | **Fixed** (Keychain / Keystore; needs a new native build). |
| 3.9 Back office | **Fixed** for TLS. A dedicated role and a database audit trail are still to do. |
| 3.10 Actions | **Fixed** (permissions, timeouts, pinned pip). SHA pins are LAUNCH-TODO §6. |
| 3.11 CORS, dev password, SQL in prices | **Fixed.** |
| §4 Duplicates | **Fixed:** amounts parity in CI, one library loader, one `lit()`/psql helper, one theme preference, one photo check, one password minimum. |
| §5 Dead code | **Fixed:** unused RPCs, exports, strings, the dark-mode flag, `download_images.py`, the duplicate PR template; old audits archived. Kept on purpose: `product_keys` (a generated column uses it), `recipe_ingredient_amounts` (the back office lists it), `set_current_household` (pending the decision). |
| §6 Robustness | **Fixed:** timers, `fetchPortion` errors, locale writes, share title, `delete-account` errors, import rollback, `reset_test_account`, cron history. |

The independent review of the fixes found and fixed:
- undoing the removal of a line the partner had ticked jammed that phone's grocery queue; the database now accepts a household member's tick, and the queue drops changes the server refuses for good;
- the reclassification cap could shrink decks;
- receipt cleanup used URLs that were too long;
- an Expo timeout could double-send;
- web photos with ".." in their address were refused;
- old six-character invite codes couldn't be typed during the changeover;
- `dev-account.sh` could lose its credentials.

## Verdict

**Not ready for production yet, but close, and the foundations are solid.** The architecture is clean:
- every table has RLS, and every security-definer function pins `search_path` and is revoked from `anon`;
- the business logic is written once and shared by the app, the edge functions and the scripts;
- SQL/TypeScript parity is tested for portions;
- there is no secret anywhere in git history;
- the back office is built defensively.

Three groups of issues stop a launch:

1. **Silent data loss at scale.** No query pages past PostgREST's 1,000-row limit, and the library already has 1,339 recipes (§1.1). Realtime subscriptions with no filter make every client reload on every household's deletes (§1.4).
2. **Abuse surfaces that cost money or expose health data.** Invite codes can be guessed with no limit on attempts (§1.2). AI imports have no spending cap (§1.3). Allergy matching is exact-name only (§1.5). There are no web security headers, and the session sits in `localStorage` (§1.6).
3. **Operations.** There is no staging environment (dev accounts live in the only project). Deploys and migrations are not gated on CI. There is no error boundary and no crash reporting. There is no password reset.

Fix §1 and §2 and complete `LAUNCH-TODO.md` (the infrastructure, auth, push and legal items there are still valid), and the app is ready for a closed beta.

Severity: **P0** blocks launch · **P1** before launch or right after · **P2** cleanup.

---

## 1. P0: launch blockers

| # | Finding | Evidence | Scenario | Fix |
| --- | --- | --- | --- | --- |
| 1.1 | **Recipe library truncated at 1,000 rows.** `config.toml` sets no `[api] max_rows`, and PostgREST's default is 1,000. Only `shared/lib/prices.ts:48` pages. | `deal-deck/index.ts:119-123`, `mobile/src/app/(tabs)/recipes.tsx:75`, `features/tonight/PickRecipeSheet.tsx:39`, `shared/lib/quizPool.ts:42`. Same latent risk in the catalogue loaders (`live.ts`, `products.ts`, `tags.ts`). | About 340 recipes are never dealt, never shown and never searchable, and which ones is arbitrary (no `order` in deal-deck). Household recipes can be among those dropped. *Check the hosted project's Max Rows setting first.* | Page with `.range()` (one helper), or raise Max Rows deliberately and add a test that fails if a count reaches the cap. Better still, §2.1. |
| 1.2 | **Invite codes can be guessed.** 6 characters from a 31-character alphabet (~887M codes, with modulo bias), valid 48 h, no attempt limit, no CAPTCHA. `preview_invite` (unused by the app) also reveals the household name and the inviter's first name. | `20261027000002_functions.sql:138-150`, `redeem_invite` in `20270106000002_sql_helpers.sql:349` | A script with throwaway accounts loops `redeem_invite` and joins strangers' households: their list, plan, goals and **allergies** (health data). | 128-bit token in the link (keep a short code only for typing it in, with a limit); an attempts table checked in the RPC; drop `preview_invite`. |
| 1.3 | **AI import spending has no limit, and the cache is easy to bypass.** `claude-opus-5-5` with `max_tokens: 16000`; no limit per user or household; the cache key is the raw URL (`?x=1`, `?x=2`… skips it); failures are never cached. | `import-recipe/ai.ts:596-607`, `index.ts:281` | Once `ANTHROPIC_API_KEY` is set, one free account can run up an unbounded bill. | Key the cache on the canonical post ID; cache negative results for 24 h; a daily counter per user (RPC); a smaller model with `max_tokens` ≈ 2000; a spend limit in the Anthropic console. |
| 1.4 | **Realtime subscriptions with no filter** (DELETE payloads ignore RLS, so every subscriber gets every delete). | `shared/lib/groceryList.ts:114-115` (`grocery_items` DELETE, "any delete reloads"), `people.ts:74`, `noEat.ts:70` (`member_allergies`, no filter) | Every tick-off or clear in *any* household makes every open Groceries screen refetch. Cost grows with users squared: a self-inflicted DDoS at a few thousand households. | Soft-delete (`cleared_at` exists) and filter by `household_id`; filter the allergy channels by household or user. |
| 1.5 | **Allergy matching is exact-name only, while diet matching is fuzzy.** `allergicTo` compares lowercased `recipe_ingredients.name` with catalogue names in a `Set`; `recipe_ingredients.ingredient_id` is also filled by an exact name match only. | `_shared/logic/deck.ts:260-271`, `deal-deck/index.ts:213`, `20270107000001_db_audit_fixes.sql:191` | An imported or typed line saved under a product name with no ingredient, a new item, or a plural or variant spelling doesn't match "peanut", and the dish is dealt to the allergic eater. A safety issue (partly verified: the code path is traced, the live data is not). | Match through `ingredientCatalog.find()` and through the product's ingredient, as `dietClass` does. Add a test with plural, accented and product-name lines. Consider failing closed (flag the dish) when a line can't be resolved. |
| 1.6 | **Web: no security headers, and the session token is in `localStorage`.** | `mobile/public/_headers` (caching only), `mobile/src/platform/supabase.ts:16` | Any XSS takes over the account through the refresh token. The app can be framed (clickjacking on Delete account). | CSP (move the inline dragstart `<script>` in `public/index.html` out, or allow it by hash), `frame-ancestors 'none'`, HSTS, nosniff, Referrer-Policy, Permissions-Policy. |
| 1.7 | **No staging environment.** `scripts/dev-account.sh` creates dev accounts in the project named in `mobile/.env`. `eas.json` gives every profile the same environment. The keep-alive workflow, `supabase-sql.sh`, `check-migrations.sh` and the back office each choose a project their own way. | `mobile/.env`, `mobile/eas.json`, `keep-alive.yml:15-17`, `backoffice/environments.json` | Dev and preview builds read and write the same data as real users; a dev script runs against prod. | A Supabase project per environment; EAS environments per profile; one source of truth for "which project", and tools refuse non-dev unless told otherwise (LAUNCH-TODO §1 covers the project split). |
| 1.8 | **`.claude/settings.json` pre-approves `supabase-sql.sh`**: any SQL (DDL, `drop`) on the project in `mobile/.env`, using a personal access token that reaches every project on the account. | `.claude/settings.json:4-5`, `scripts/supabase-sql.sh:8-15` | Once `mobile/.env` points at prod, an agent session can change prod without a prompt. | Remove the allow rule, and have the script refuse any project not listed as dev. |
| 1.9 | **Deploys and migrations are not gated.** `deploy.yml` builds `main` whatever its CI status; migrations and functions go from a laptop; the drift check never runs in CI. | `.github/workflows/deploy.yml:15-27`, `scripts/check-migrations.sh` | A red `main` or a half-applied migration reaches users. | Deploy only when CI is green on the commit (`workflow_run` or a check-runs query); a manual `supabase db push` + `functions deploy` job; drift check on a schedule. |
| 1.10 | **No error boundary, no crash reporting.** | nothing exports `ErrorBoundary` in `mobile/src` | Any render-time throw (malformed jsonb, a null household) gives a blank app, and nobody knows. | `ErrorBoundary` in `app/_layout.tsx` and the tab layout; Sentry or EAS Observe for the app and the edge functions. |
| 1.11 | **Accounts can't be recovered.** No `resetPasswordForEmail` anywhere; email confirmation is off; `changePassword` doesn't ask for the current password. | `mobile/src/app/signin.tsx`, `shared/lib/account.ts:11` | A forgotten password loses the household; anyone can register someone else's address; a stolen session locks the owner out. | Reset flow and confirmation (with the SMTP item in LAUNCH-TODO §3); reauthenticate before changing the password or email. |

## 2. P1: performance and loading time

| # | Finding | Evidence | Fix |
| --- | --- | --- | --- |
| 2.1 | **The whole library (several MB) is downloaded often.** `LIBRARY_SELECT = '*, recipe_ingredients(...)'`: steps, translations and classification for every recipe. It is downloaded again on every tab mount, every return to the foreground, every household recipe change and every reconnection. `lastLoaded` lives only in memory, so every cold start pays it again. `PickRecipeSheet` downloads it a second time, plus every meal the household ever had, just to count them. | `shared/lib/library.ts:27`, `live.ts:30,119`, `PickRecipeSheet.tsx:39-40` | Select only what a tile needs, plus a precomputed facets/search column. Treat the seed library like the catalogues: versioned, kept on the device, fetched as deltas. Fetch only household recipes live. Move the "had" counts into an RPC. |
| 2.2 | **Identical queries aren't shared.** Each `useLive` instance has its own fetch and channel. `useGroceryCatalog` (4 queries and 2 channels) is used in 12 places. All of them reload together on return to the foreground. | `shared/lib/live.ts:51`, callers of `useGroceryCatalog` | A store keyed by query (in-flight requests shared, one channel per key), or TanStack Query with stale times. |
| 2.3 | **Tonight loads in about 5 rounds of waiting** from a cold start (session 4+2 queries → catalogue → Tonight 8 then 3 queries → one `my_portion` RPC per unlisted meal → proposals). Your own writes reload all 11 queries. `fetchPortion` ignores its error. | `shared/lib/tonight.ts:68-137`, `portion.ts:67`, `sessionCore.tsx:44-63` | One `tonight_view(p_date)` RPC and a batched `my_portions(recipe_ids[])`. |
| 2.4 | **deal-deck does all the work on every call.** About 9 round trips in sequence; the whole library with ingredients, every meal of the household with no limit, the full catalogue. Classification, plates and features are derived again for ~1,300 recipes, with nothing cached between invocations. `style.uncertainty()` does a triangular solve per recipe and per member (n up to ~1,800, since a "neither" pair adds 3 points against the cap of 600), and the Cholesky is O(n³). | `deal-deck/index.ts:78-416`, `deck.ts:354`, `style.ts:259-263,341-345,670` | Module-scope cache of the parsed library and catalogue keyed by `catalog_version`; `uncertainty` only for the top-K candidates; count expanded points against the cap; limit `meals` to the window used. Measure the CPU of a long-lived household against the edge CPU limit. |
| 2.5 | **Reclassifying on the request path causes a stampede.** After any catalogue change every recipe is stale; the next deal (and every concurrent one) reclassifies ~1,300 recipes and fetches their steps in batches of 200. | `deal-deck/index.ts:173-202,320-323` | Reclassify in a cron job or a migration step, never on a user's deal. |
| 2.6 | **The hourly population statistics rebuild from all history** (`delete` and then rebuild from every swipe and taste signal). The earlier fix moved the cost off the deal; it did not remove it. Swipes, taste signals and `audit.content_changes` have no retention. | `20270107000001_db_audit_fixes.sql:392` | Refresh incrementally (only users with new rows), plus a retention or roll-up for old swipes. |
| 2.7 | **Missing foreign-key indexes on deletion paths**: `grocery_items.added_by/checked_by/product_id` (only a partial index), `recipes.created_by`, `products.created_by`, `decks.started_by`, `household_recipes.rated_by`, `invites.created_by/used_by`, `recipe_ingredients.household_id` (filtered by RLS). | final schema | One migration of indexes. |
| 2.8 | **Startup parses JSON synchronously**: each catalogue is parsed 2–3 times from synchronous storage (`peekCatalogue`, `peekCatalogueVersion`, `cachedCatalogue`). On web, a large catalogue can pass the ~5 MB `localStorage` quota and the write fails silently (unverified). | `shared/lib/live.ts:198-200`, `cache.ts:67` | Parse once, keep it in memory, store the version on its own key; IndexedDB on web. |
| 2.9 | **Search filters on every keystroke**, and the first query classifies every row on the JS thread. Lists are rendered with `slice().map` in a ScrollView (`PickRecipeSheet`, `us/catalog.tsx:72`; the admin catalogue loads every product unpaged). | `shared/lib/library.ts:56` | Debounce; precompute facets on the server (§2.1); FlatList for long lists. |
| 2.10 | **The repo is 193 MB and CI clones it cold.** Seed photos (150 MB, already in R2 and listed in `photos.json`), 10 versions of the generated 29 MB `seed_library.sql`, 16 MB of design PNGs. `build-number.cjs:14` runs `fetch --unshallow` on every Pages and EAS build. CI runs on both push and pull_request (twice per PR), with no `concurrency`, no npm cache, and three cold `expo export`s. | `git count-objects -vH`, `.github/workflows/ci.yml` | Move the photos out of git (LFS or a bucket of originals); take the build number from an env var or the API; `concurrency: cancel-in-progress`, `cache: npm`; rewrite history before the repo goes public. |

## 3. P1: security and abuse (beyond §1)

| # | Finding | Evidence | Fix |
| --- | --- | --- | --- |
| 3.1 | **No guard against the next exposed function.** Everything is revoked today, but through ~30 hand-written revokes: no `alter default privileges … revoke execute from public`, and no test that loops over `pg_proc where prosecdef`. The per-RPC isolation test is missing `nudge`, `undo_swipe`, `partner_musts`, `remove_member` and `record_list_choices`. | `supabase/tests/db_audit_fixes_test.sql:79,170,203` | Default-privileges revoke, plus a catalogue-wide test with an allowlist; complete the isolation test. |
| 3.2 | **Household creation and joining race.** The `household_members_one_per_user` index was dropped for multi-household, but `create_household` and `redeem_invite` still check then insert, with no lock. | `20270107000002_multi_household.sql:29`, `20270105000001_regions.sql:82` | Advisory lock per user, or restore the unique index (see §5.1). |
| 3.3 | **photo-upload is missing from `config.toml`**, so it gets the default `verify_jwt = true`, which the comment says breaks with the new signing keys. It reads the whole body before checking its size; there is no quota per household; orphaned objects are never collected. Deleting a recipe, a household or an account leaves public photos reachable (an erasure gap). The prefix check accepts `u/<mine>/../<other>`. | `supabase/config.toml:11-21`, `photo-upload/index.ts:191-193`, `import-recipe/index.ts:472` | Add the config entry; stream with a byte cap; quota; a sweeper for unreferenced `u/` keys; delete with the recipe and household; check the key in the database. |
| 3.4 | **Import: the DNS check fails open** if `Deno.resolveDns` is unavailable; some reserved ranges are missing (198.18/15, 192.0.0/24, TEST-NETs, 6to4/Teredo). The save body has no size limits (only `title` is cut). Pages are always decoded as UTF-8. | `import-recipe/index.ts:86-142,363-376,239` | Fail closed in production or use an egress proxy; add the ranges; cap at 150 lines, 60 steps and 500 characters per string. |
| 3.5 | **Push.** A transient failure (5xx, timeout, 429) is marked sent and never retried. Expo receipts are never read. A missing VAPID secret throws before the claim and stops *native* pushes too. `claim_push_device` hands any token to the caller (whoever knows another user's token takes their pushes). `CRON_SECRET` is compared with `!==`. | `push-dispatch/index.ts:79-86,136-166`, `20261219000001_native_push.sql:37` | Release the row for retry on transient errors; poll receipts; check secrets first and skip Web Push when they're absent; constant-time compare; only take a token over after the device proves it (or accept the risk knowingly). |
| 3.6 | **Writes that bypass the RPCs.** `meals_all` and `grocery_all` allow direct upserts (they skip `plan_meal`'s past-date check and the partner notification); `grocery_items.added_by` can name anyone. Any member, not only the owner, can change `region`, `market`, `timezone` and `deck_defaults` (jsonb with no size limit), and `region='us', market='fr'` is accepted. | `shared/lib/tonight.ts:361`, grants in `20270105000001_regions.sql:30`, `20270109000001_prices.sql:64` | Force `added_by = auth.uid()` with a default and a check; route meal writes through the RPC; a composite FK `(market, region)`; decide who may change settings. |
| 3.7 | **Unvalidated URLs from shared household data**: `source_url` is opened in the browser and `resolvePhoto` accepts `data:`, `blob:`, `file:` and any host. Notification taps accept `//host`, and the service worker accepts absolute URLs. | `RecipeView.tsx:191`, `shared/lib/photoUrl.ts:27`, `_layout.tsx:162`, `web/sw.ts:89` | Allow only http(s), in the client and with a CHECK; require a single leading `/` for notification links. |
| 3.8 | **The native session is not in secure storage** (expo-sqlite localStorage, included in backups). | `platform/supabase.ts:4,16` | expo-secure-store with a chunked adapter. |
| 3.9 | **Back office**: TLS to the database is not verified unless `BACKOFFICE_DB_CA` is set (`lib/db.ts:25`). Writes to prod run as `postgres` with a local audit file only. The read-only console still allows `pg_terminate_backend` and reading `vault.decrypted_secrets`/`auth.users` (dev only). | `backoffice/lib/db.ts:25`, `lib/writes.ts:183-213`, `lib/browse.ts:220-241` | Require a CA for prod; a `backoffice` role with grants that match `RULES`; audit rows in the `audit` schema; run the console as `pg_read_all_data`. |
| 3.10 | **GitHub Actions hardening**: no `permissions:` blocks, actions pinned to tags not SHAs, unpinned `pip install` in `prices.yml`, `eas-cli@latest`, no `timeout-minutes`. (Clean: no `pull_request_target`, no expression injection, secrets passed through `env`.) | `.github/workflows/*.yml` | `permissions: contents: read`, SHA pins, pinned versions. |
| 3.11 | CORS `*` on the edge functions (low risk with bearer auth). The dev password sits in an `EXPO_PUBLIC_` variable (inlined into any dev web export). `open_prices.py` builds SQL with an unescaped `lit()` (inputs are safe today). | `_shared/http.ts:5`, `scripts/dev-account.sh:39`, `scripts/prices/open_prices.py:194` | Restrict the origin; drop the prefix; use psycopg parameters. |

## 4. Duplicate behaviour

The big duplications from the earlier audits are gone: one `_shared/logic` is used by the app (`@logic/*`), the edge functions and the scripts, and `shared/lib` holds thin wrappers. What remains:

- **The amounts engine in SQL and TypeScript** (`amount_in()` and `amountIn()`) has no parity check in CI. `scripts/check-amounts.ts` exists but isn't run, unlike portions and key folding, which have shared fixtures checked on both sides. Add `amounts.json` fixtures.
- **Two library loaders** (Recipes tab and PickRecipeSheet), §2.1.
- **Three ways to reach the database** (pg in the back office, psql in the scripts, curl to the Management API in the shell scripts), each with its own project choice. `lit()` is defined twice in TS (`scripts/lib/db.ts:15`, `build-seed-library.ts:137`) plus an unescaped Python copy; `check-amounts.ts` rewrites the psql runner.
- **Prompt push** is built in `enqueue_due_prompts` separately from `enqueue_push` (and has no `household_id` in its payload).
- **Theme preferences** in `shared/lib/theme.ts` (old DOM code) and `mobile/src/theme/index.tsx`; **photo origin** handled in `ui.tsx:1104-1121` and in `photoUrl.ts`; `MIN_PASSWORD` in `signin.tsx:19` alongside `PASSWORD_MIN` in `account.ts:7`.
- `copy_recipe` and `my_portion` are each redefined 9 times across migrations; `library_recipes` is still a `select r.*` view that is recreated. A squash fixes this (LAUNCH-TODO §1).

## 5. Dead code and unfinished projects

**5.1 Multi-household, half built.** The schema, `current_household_id`, `set_current_household` and named pushes exist, but no client calls `set_current_household`, `households_select` shows only the current household, and both entry RPCs refuse a second household. The cost is paid with no feature, and it causes §3.2. **Decide**: finish it (switcher + RPCs), or restore one household per user and its index.

**5.2 Unused RPCs and SQL**: `preview_invite`, `choose_match`, `copy_recipe`, `set_current_household` (granted to `authenticated`, called by nothing); `shares_household`, `product_keys` and `find_tag` (tests only); the `recipe_ingredient_amounts` view; the enum values `deck_status.tiebreak` and `recipe_source.photo/ai`; `library_recipes`' filter `collection <> 'web'` (those rows were deleted). An orphaned `recipe-images` bucket can survive on a new project (`20261027000004_platform.sql:8`).

**5.3 Unused TS exports**: `shared/lib/theme.ts` `getTheme/setTheme/applyTheme` (DOM, points at a `tokens.css` that no longer exists), `eaters.ts:92` `EATER_COLOR = 'var(--sage)'`, `swipeQueue.ts:27` `verdictFor`, `dealLoader.ts:676` `dealtKind`, `types.ts` `RECIPE_COLLECTIONS`, `region.ts` `isRegion`, `units.ts` `isShopUnit/isAnyShopUnit`, `r2.ts` `listKeys`. Used only by tests or scripts: `styleSummary` (the "style in words" feature was never finished), `safest`, `pickStarterSet`. About 80 exports are used only in their own file.

**5.4 Stubs and flags**: Apple and Google sign-in (`features/onboarding/auth.ts`: empty `PROVIDERS`); `DARK_MODE_ENABLED` is a constant `true` with dead branches and the `profile.appearanceSoon` string. Sampled unused i18n keys: `tonight.greeting`, `recipe.cookingMode`, `recipe.noMacros`, `recipe.exoticHint`, `ageValue` (about 100 suspected; run a proper key sweep).

**5.5 Scripts and data**: `scripts/download_images.py` is dead (it scrapes remote `image_url`s with a spoofed user agent; every one is local now) but is still mentioned in 4 docs. `backfill-roles.ts` is a one-time backfill. `taste-sim.ts`, `export-plates.ts` and `check-amounts.ts` are research or checks (move them to `scripts/research/` or wire them into CI). `supabase/personal/*.sql` holds one real household's shopping list: move it out of the repo. Seven migrations are content only (squash candidates).

**5.6 Docs that no longer match the code**:
- `design/HANDOFF-redesign.md` points at `web/src` and `scripts/gen-theme.mjs` (deleted).
- The `AUDIT-*`, `DB-AUDIT`, `TIMING-AUDIT` and `CATALOG-FIT` docs refer to `web/`. Archive them under `docs/archive/` and keep the open items here or in LAUNCH-TODO.
- `LAUNCH-TODO.md` is out of date in both directions:
  - §5 still lists import auth and SSRF as open (fixed) and says "all four" functions (there are five).
  - §1 says photos ship in the web bundle (they're in R2 now).
  - Its §2 revoke list is done, but the guard test isn't.
- `SETUP.md` leaves photo-upload out of the deploy steps.
- `ai.ts` says "€0 by default".
- Two PR templates (`.github/pull_request_template.md` and `PULL_REQUEST_TEMPLATE/supabase.md`).
- `EXPO_PUBLIC_WEB_ORIGIN` exists to serve old `/recipe-photos/` paths "from the old web app", which is gone. Rewrite any remaining paths to R2 keys and drop it.

**5.7 Never built, still listed**: Carrefour Drive export, OCR "Photograph a recipe", video transcription, the AI fallback for pages without recipe data (README "Not built yet", `design/HANDOFF.md:157`). That's fine as a backlog, but take them out of the handoff docs so nobody assumes they exist.

## 6. Other robustness items (P2)

- deal-deck selects with no `order`, so dealing isn't deterministic for the same inputs once results are cut off (§1.1).
- `delete-account` ignores the error on its memberships query (`index.ts:224`), so photos are kept with nothing logged; a failed R2 deletion after `deleteUser` isn't retried.
- import-recipe: products created through `create_household_product` survive a rollback.
- `reset_test_account` leaves `push_devices`, `rated_by` and grocery rows behind; `cron.job_run_details` is never purged (~3k rows a day).
- Timers not cleared on unmount: `Swipe.tsx:499-507`, `TonightScreen.tsx:110-114`, `DeckZoom.tsx:76`, `dealLoader.ts:770`.
- The account locale flips back and forth between two devices set to different languages (`sessionCore.tsx:133-139`).
- The web share target drops `title`.
- No tests outside the shared logic: no app or screen tests, the scripts and the back office are untested in CI, and the SQL runs on Postgres 16 with a stub rather than the Supabase image.

## 7. Earlier audit items confirmed fixed

SSRF through redirects and IP literals (manual redirects, each hop checked, streamed 3 MB cap, content type checked) · auth on import-recipe · CORS-safe `serve()` wrapper · deal-deck checks its errors and uses local dates · one open deck per evening (index + rejoin on 23505) · push claims with `skip locked`, a lease and timeouts · session errors keep the cached session and drop stale loads · `disablePush` before sign-out · DST-safe days · `useLive` sequence counter and error only without data · pantry and week prefill fallbacks · sign-out clears the queues and caches · service worker caches only photos with status 200 · the web/mobile logic is shared · security-definer functions revoked from `anon`, `search_path` pinned · RLS on every table, policies wrapped, ALL policies split · time zones validated, set-based prompts with an advisory lock · `push_outbox` and `ai_cache` purged · `catalog_version` from `catalog_meta` · profiles hold no email · `owner_id` not writable by members · `check_household_refs` · portion and key-folding parity in CI · back office: bound to localhost, Host allowlist, constant-time token, strict CSP, no `innerHTML`, identifiers quoted, rules enforced on the server · **no secret in git history** (every branch searched for service-role keys, JWTs, connection strings, private keys, cloud and API keys).

---

## Suggested order

1. **This week (small, high value)**:
   - row paging or the Max Rows decision (1.1);
   - filter the realtime channels (1.4);
   - security headers (1.6);
   - remove the Claude SQL allow rule (1.8);
   - gate deploys on CI (1.9);
   - error boundary (1.10);
   - photo-upload in `config.toml` (3.3);
   - AI cost cap and cache key (1.3).
2. **Before beta**:
   - invite tokens and attempt limits (1.2);
   - allergy matching through the catalogue, with tests (1.5);
   - staging project and per-environment config (1.7);
   - password reset and confirmation (1.11);
   - guard and isolation tests (3.1);
   - the multi-household decision (5.1, 3.2);
   - push retries and receipts (3.5).
3. **Before growth**:
   - library as a versioned device cache with a slim select (2.1);
   - shared query store (2.2);
   - `tonight_view` RPC (2.3);
   - deal-deck caching and off-path reclassification (2.4, 2.5);
   - incremental population stats and retention (2.6);
   - FK indexes (2.7);
   - repo slimming (2.10).
4. **Cleanup**: §4–§6, the migration squash and updating LAUNCH-TODO.
