# DINEAMITE

An iOS / Android app (`mobile/`, Expo), also built for the web as an installable PWA, that helps a couple pick tonight's dinner together in under two minutes and keep one shared, live grocery list. It's in English and French.

Running costs are €0: Supabase free tier, Cloudflare Pages free tier and Web Push. There are no AI calls unless you opt in (an optional fallback for reading Instagram and TikTok captions, see below).

## How it fits together

```
mobile/                 Expo + React Native app for iOS, Android and the web (Cloudflare Pages builds
                        its web export); see mobile/README.md
  web/sw.ts             the web build's service worker: offline shell, cached photos, push, notification taps
  public/               the web build's static files (favicon, PWA icons, _headers)
shared/                 platform-free code the app takes from here (see mobile/README.md, "Shared code")
  i18n/                 en.ts is the source of truth; fr.ts must match its shape
  lib/                  types, data hooks, screen logic (cache.ts: catalogues and grocery setup kept on
                        the phone; theme.ts: light / dark / automatic, saved per device)
  assets/               deck and onboarding art
supabase/
  migrations/           schema, server rules (matching, no match, lists), RLS, cron
  seed.sql              ingredient catalogue (EN/FR/IT) and its grocery products
  personal/             one-off data for a household (a frequently-bought list, a head start for usuals)
  seed_library.sql      our 1139 seed recipes, generated from seed/recipes.json (don't edit)
  seed/                 the seed library source: recipes.json + review sheet
  functions/            edge functions (Deno)
    deal-deck/          scores the library and deals tonight's 15 cards
    import-recipe/      reads schema.org recipe data from a link, or an Instagram / TikTok post's caption
                        (ai.ts: optional Claude fallback, only with ANTHROPIC_API_KEY), saves recipes
    push-dispatch/      sends queued notifications as Web Push and, through Expo, to the native app (pg_cron)
    _shared/logic/      pure TypeScript shared with the app, with tests
  tests/                runs every migration on plain Postgres and checks the rules
scripts/                build-seed-library.ts, export-recipes.ts (the library as one JSON list:
                        plates, seasons, illustrations), download_images.py, make_thumbnails.py,
                        supabase-sql.sh (run SQL on the live project)
.github/workflows/      ci.yml (tests, seed check, build), keep-alive.yml
design/                 Household Warm v2: tokens.json (the design system's file, as delivered),
                        tokens.app.json (app-only extras), README.md (brand book), components/
                        (component rules), screens/ (reference renders), HANDOFF.md (intents)
```

Key rules from the handover, and where they live:

| Rule | Where |
| --- | --- |
| Goals and plates are shared within the household; each person edits only their own | RLS (`goals_household_select`, `portions_household_select`) |
| Swipes hidden until you finish the deck | `swipes_select` policy |
| Of the mutual yeses, the best deck score wins (deck order breaks a tie) | `resolve_deck()`, `deck_matches()` |
| No veto, no tie-break: when nobody agreed the deck ends as no match and Ce soir offers a new one, which leaves out those cards and leans towards what anyone liked in them | `resolve_deck()`, `deal-deck` (`exclude`, `lean` in `logic/deck.ts`) |
| Undo on the swipe screen takes back your last choice (and its pass reason) until you finish the deck | `undo_swipe()` |
| One deck per evening on Ce soir; tapping a day on the week strip switches Ce soir to that evening (`/?day=`), and dealing, swiping and matching then happen for that date. The strip shows each evening as out (nothing), in with no dish yet (dotted ring), in with a dish chosen (light terracotta) or selected (terracotta); the calendar button in the title bar opens This week, where evenings are switched in or out; settings are a one-line summary over a sheet, defaulting silently to both of you, under an hour and the mood you say yes to most. Done swiping, Ce soir shows who's still swiping and the nudge; decided, tonight's dish, what's coming up and one groceries card for the planned meals not yet sent to the list (`meals.listed_at`, cleared when the dish changes) | `mobile/src/features/tonight/TonightScreen.tsx`, `mobile/src/features/tonight/DeckSettings.tsx` |
| After a match, "What do you need to buy?": probably-missing items ticked (not a staple, not bought recently, not already listed), what is ticked goes to the list, in the list's units as if typed there: spoons, pinches, cups, cloves and slices as grams, or millilitres for a liquid (trait `liquid`, or bought by the bottle or the litre: 2 tbsp of olive oil is 30 ml); g, kg, pieces, cans, bunches as they are; not rounded. The same item adds up into one line, in the sheet and on the list, whenever the units measure the same thing (300 g into 1 kg is 1.3 kg; g and ml stay apart) | `mobile/src/features/groceries/AddToListSheet.tsx`, `proposeListItems()`, `toShopAmount()` and `addAmounts()` in `logic/units.ts`; several meals fold into one line per product and measure (`combineProposals()`), and onto the list's line (`mergeTarget()`) |
| Just-me deck skips matching | `on_swipe()` |
| One pot; a plate starts from one serving when its eater has a calorie goal, otherwise from their servings (1 by default, set in Us > Goals only while the calorie goal is off); with no calorie or protein goal it aims for a standard dinner per serving (750 kcal, 45 g protein per 750 kcal, `DEFAULT_DINNER`); extra eaters eat their portion of everything, and guests (the deck sheet's "Others eating with you", `decks.guests`, not remembered between decks) a plain portion each. Each plate is then fitted to its eater's goals part by part, within limits (`PART_LIMITS`): the protein up to their protein goal (0.6–2 servings, or up to 400 g as bought where that's more, so a light serving like a chicken breast can grow for a high protein goal: `PROTEIN_MAX_G`, but never past 2 servings when the protein holds dairy, so grated parmesan or feta stays a topping: `dairy_g`; trimmed only down to that goal; a fatty protein, under 20% of its calories from protein like guanciale or yolks, isn't raised for the goal: `LEAN_PROTEIN_SHARE`), the starch base to their calories and under their carbs (up to 2, what moves first; 0.75 at least where the starch is the dish, pasta, noodles, rice dishes, wraps…, `STARCH_DISHES`, never so far the dish stops being itself, 0.25 where it's served alongside, rice with a curry, potatoes with a roast, `STARCH_SIDE_MIN`: a plate that still misses doesn't fit and isn't proposed), the vegetables never below a full serving, up to their fibre and up by as much starch as was taken off so a lighter plate stays full (up to 2.5); the sauce or condiment is one serving each, and the cooking fat (oils, butter: its own part) can only be cut in the pot, for everyone, when that makes the table fit clearly better (`TABLE_FAT`: 75 or 50 %). Recipe, cooking, match and grocery quantities are the pot, part by part; the recipe page shows how many portions that is, with the cookware. Fits = calories within 20% of target, protein at least 85%, fibre at least 90%, carbs and fat at most 110% (each goal optional; per-part macros from the recipe's classification, `plateParts()`) | `logic/portions.ts` `planPlate()`, `splitPot()`, `my_portion()`, `plate_factors()`, `plate_eval()`, `shared/lib/portion.ts` |
| 15 cards in three tiers, at least 4 of them dishes of the season; a recipe a deck dealt less than 4 days away sits out unless the deck can't be filled without it (`REST_DAYS`); one dealt in the last 14 days without being chosen gives way to others (up to 3 decks' worth, `ROTATION_*` in `deck.ts`), so consecutive decks differ (spring, summer, autumn or winter, from their season tags or main ingredients; out-of-season ones rank lower): 6 very close to everyone's taste, 6 close (may lean to one person, labelled), 3 wildcards that fit everyone's calorie and protein goals but take liberties with taste; never/diet/time/recently-cooked filters. How hard a deck pushes variety follows how much the table wants: each person's from how concentrated their taste is (the share of their appetite their top fifth of dishes carries: 0.4 or more, a routine, wants none; 0.22 or less wants it all), the table's the least varied person's pulled a third of the way towards the other's; it scales the penalty for alike dishes, the exploration bonus and the rotation (to a quarter at no variety), the wildcards (3 down to 0) and the seasonal minimum (to half) | `logic/deck.ts` (`varietyOf`, `tableVariety`) |
| Recommendation: taste (profile averaged per kind of feature) and diet kept apart: passes on dishes that don't fit someone's goals barely count against them, and how strictly they stick to goals only sets how much fit weighs; an exploration bonus for unknown kinds of dish, varied decks, and a treat slot for people who mind their diet | `logic/recommend.ts`, `logic/deck.ts` |
| Taste profile from every recorded choice: deck swipes (pass reasons: not tonight / too long / had recently count nothing, not for me in full), a taste quiz in onboarding (26 dishes, stop after 20; each next dish is the one that best confirms or overturns what the answers so far suggest about kinds of plate and common tastes, starting from the weeknight defaults and goal, and favouring dishes likely to be dealt (`logic/quiz.ts`, `nextQuizCard`); tapping a card opens the full recipe page; with undo, and "I like it, but not often": a like for taste, and that kind of dish becomes occasional: one per deck at most, none within 14 days of eating one), meals the household rated (an unrated meal counts as not eaten) and the household's stars after eating (5 loved +2, 4–3 fine +0.5, 2–1 not again −2, for each person who ate it); older choices fade (half-life 180 days); shown on the Us tab | `logic/profile.ts`, `taste_signals`, `mobile/src/features/onboarding/TasteQuiz.tsx` |
| Allergies are a person's but rule out a recipe for every deck they eat from, on any line (optional and staples too). People pick from the EU's 14 allergens, each linked to the catalogue ingredients and preparations that contain it (`allergen_ingredients`, in seed.sql), or any catalogue item | `member_allergies`, `passesHardFilters()`, `mobile/src/features/us/Allergies.tsx` |
| Ingredient groups ("macro ingredients"): one "never" rule can name a whole family instead of one item: Pork (all) = tenderloin, belly, chops, bacon, ham, prosciutto, sausage, chorizo…; Cow's milk and dairy = milk, butter, cream, yoghurt, cow's cheeses, pesto, puff pastry (not feta, pecorino, chèvre); Cheese (all, any milk); Dairy (any milk); Red meat (beef, veal, lamb, pork); also beef and veal, lamb, poultry, fish (with fish sauce, dashi), seafood, eggs (with mayonnaise), mushrooms, chilli and spicy, onion / shallot / leek, garlic (its own group; picking it, or the garlic item, shows that about 7 in 10 recipes use it: `avoidsGarlic()`), legumes, alcohol. Offered first in I don't eat and Your tastes; deal-deck and the taste quiz expand a group to the products of its ingredients | `ingredient_groups`, `ingredient_group_members` (in seed.sql), `taste_rules.group_key`, `ruleProductIds()` in `logic/products.ts` |
| Learning is implicit: nothing is suggested or locked in as a rule. Each choice moves the person's profile over the recipe's metadata (its classification, non-staple ingredients and internal tags, `recipeFeatures()`); what people set themselves is ingredients and groups (never / love), diet, allergies and macro goals | `logic/preferences.ts`, `logic/profile.ts` |
| Every recipe (seed, imported, typed) is classified from its ingredients, amounts, steps and tags: protein, starch, dish family, sauce, cooking method, chilli heat, how saucy, lean / high protein, comfort / light / treat. Stored on the recipe (worked out by deal-deck) and cleared when the recipe, its ingredients, the ingredient catalogue or the rules change; only diet, health and mood show as tags, the rest feeds the deck. Learning uses it as namespaced features, and a pass in a mood deck counts half | `logic/classify.ts`, `recipes.classification`, `ingredient_catalog.traits`, [docs/recipe-classification.md](docs/recipe-classification.md) |
| Recipes tab filters (healthy, comfort, high protein, diet, veggie, fish, quick, one pot, easy, everyday ingredients); difficulty, coarse equipment, exotic ingredients. Beside the collection chips, Insta & TikTok shows the recipes imported from a post | `logic/facets.ts`, `ingredient_catalog.exotic`, `LIBRARY_FILTERS` in `shared/lib/library.ts` |
| Amounts are a value and a unit everywhere (recipe lines, list lines, a product's usual amount). Every unit is defined once, with what it measures (mass, volume, count, part of an item, container), its size, and whether the list and recipes write in it; the unit lists, conversions and adding up come from that table. Recipes keep cooking measures (tbsp, clove, pinch), the list shop units (g, ml, piece, can, bunch...) | `logic/units.ts` (`UNITS`), spellings in `parseIngredientLine()`, labels `groceries.units` |
| List lines are real products (chicken breast = Blanc de poulet = petto di pollo; plain "poulet" is its own item), French first; a recipe adds to a line of the same product + unit; staples start unchecked | `products`, `put_grocery_item()`, `logic/products.ts`, `mergeTarget()` in `logic/groceries.ts` |
| Stores (Picard…) are list sections among the aisles | `household_stores`, `household_products`, `set_product_section()` |
| Every list change (typed, usuals, from a recipe) shows at once and saves in the background (ids made on the phone, retried 1 s / 3 s / 10 s, then 10 min) | `logic/listsync.ts`, `shared/lib/listQueue.ts`, `put_grocery_item()` |
| Products carry a usual amount and units; only people in `app_admins` edit the shared catalogue (nobody else sees the entry) | `apply_product_defaults()`, `app_admins`, `is_catalog_admin()`, Us > Edit the catalog |
| Many households, one copy of the app: each sees the shared catalogue, seed library and tags plus its own rows, never another's; one household per person | RLS on `my_household_id()`, `check_household_refs()`, `tests/households_isolation_test.sql` |
| Usuals = checked-off purchases, halving monthly; due again past the median gap | `logic/usuals.ts` |
| "<name> added N items" pushed after 5 quiet minutes, not to people looking at the list; per-kind switches | `enqueue_grocery_pushes()`, `grocery_presence`, `profiles.push_muted` |
| 17:30 prompt on cook days, reminder later, once per local day (windows that cross midnight still fire) | `enqueue_due_prompts()` + pg_cron |
| Cook days: the next 7 evenings are switched in This week, a sheet from Ce soir's title bar; a date left alone follows the usual week (Us > Usual week) | `plan_dates`, `plan_days`, `is_cook_day()`, `shared/lib/plan.ts`, `WeekSheet` |
| Calendar (design/calendar/HANDOFF.md): This week › Calendar shows every evening month by month (dish eaten, dish decided, at home, out); any date opens Ce soir for it (`/?day=`), with a Back to tonight pill. A past evening shows what was eaten, who ate and the household's rating, or "No dinner logged" with a recipe picker; a future one deals a deck for that date. One rating per household and dish, 1–5 stars, set by whoever rates first and changed by either (last edit wins), never shared outside the household; a household favourite (the heart on the rate sheet and the recipe screen) ranks higher in decks (`FAVORITE_BONUS`) but still follows rotation and the filters | `household_recipes`, `mobile/src/features/tonight/CalendarScreen.tsx`, `mobile/src/features/recipes/Rating.tsx`, `mobile/src/features/tonight/TonightScreen.tsx`, `logic/profile.ts` `signalsFor()` |
| Catalogues (ingredients, products, tags) stay on the phone and are re-downloaded only when `catalog_version()` changes; recipe photos (900×675 WebP) are cached by the service worker | `shared/lib/cache.ts`, `catalog_version()`, `mobile/web/sw.ts` |
| Sharing an Instagram or TikTok post to the app (share sheet, PWA share target, a pasted link, or the new-recipe sheet's Link copied card: `CopiedLink.tsx`; on iOS Apple's Paste button reads it without the paste prompt) reads it straight away: the caption is taken from Instagram's public embed page or TikTok's page data and parsed without AI (an ingredients list in EN/FR/IT, with or without a header, numbered or keycap steps, servings, times, hashtags as tags); the creator's @handle becomes the source. A caption it can't lay out goes to Claude only when `ANTHROPIC_API_KEY` is set; a caption with no recipe falls back to typing it in. Results are cached in `ai_cache`; the recipe is reviewed before it's saved | `logic/social.ts`, `import-recipe/ai.ts`, `mobile/src/lib/share.ts`, `mobile/src/app/recipes/new.tsx` |
| Language and light / dark / automatic theme live in Us > App settings (the theme is saved per device); email, password, sign out and Delete account in Us > Account (the `delete-account` function) | `shared/lib/theme.ts`, `mobile/src/app/us/profile.tsx`, `mobile/src/app/us/account.tsx` |
| Onboarding (design/onboarding/HANDOFF.md): landing with a self-swiping deck → add to the Home Screen first on iOS (one screen per browser: Safari 26+, Safari 18, Chrome, anything else sent to Safari; "continue in the browser" skips it) → account (Apple / Google when set up, e-mail) → create a household (name, invite code) or join with a code → diet (four: everything, flexitarian (leans away from meat), pescatarian, vegetarian), "I don't eat" (allergens + never items), weeknight deck defaults (creator), goals per dinner with each macro switchable, this week's evenings (creator), notifications (installed app only), taste quiz → done. Joiners skip the two household steps. Done stamps `profiles.onboarded_at`, which the router gate reads | `shared/lib/gate.ts`, `mobile/src/app/_layout.tsx`, `mobile/src/app/onboarding/`, `households.deck_defaults` |
| Screens are built from the shared components in `mobile/src/components/ui.tsx` (TabHeader, ListRow with icon tiles, Chip and fact chips, Section, SectionHeading, SheetHeader, confirmation sheet) and `RecipeBody.tsx`; spacing and colours come from tokens, never inline. Colour = meaning (design/README.md): terracotta for tonight and actions, sage for groceries and at home, iris for the partner, star yellow only for indispensable; you are always `person-1` and the partner `iris` | `mobile/src/components/ui.tsx`, `mobile/src/theme/` |

## One-time setup

Follow **[docs/SETUP.md](docs/SETUP.md)** step by step to run your own copy: Supabase project and database, email + password sign-in (no emails sent), functions and notifications, Cloudflare Pages, installing on phones, and keep-alive. It also documents the database structure and how to add recipes and ingredients.

Before going to real users, work through **[docs/LAUNCH-TODO.md](docs/LAUNCH-TODO.md)**: database security, auth, push credentials (Firebase and APNs), store requirements and GDPR.

## Development

```bash
cd mobile && npm install && npx expo start   # talks to the real project in mobile/.env
npm run test:logic                           # (repo root) shared logic tests
npm run test:sql                             # (repo root) needs a local Postgres + psql
cd mobile && npm run typecheck && npm run lint
```

To skip signing in while developing, run `scripts/dev-account.sh` once. It creates a dev account on the project in `mobile/.env`, with its own household (named "Dev kitchen") and onboarding already done. It saves the account's email and password in `mobile/.env.development.local`, which git ignores. After that, development builds open already signed in as that account. Production builds never sign in automatically.

CI (`.github/workflows/ci.yml`) runs the logic tests, the SQL tests, checks that `seed_library.sql` matches `recipes.json`, and typechecks, lints and bundles the app (Android, iOS and web) on every push and pull request.

[mobile/README.md](mobile/README.md) covers the shared code (`shared/`, `@platform/*`), builds and native push. A lib in `shared/lib` must stay free of browser APIs; it takes Supabase, data hooks, session, i18n and online state from `@platform/*`.

To query or patch the live database, `scripts/supabase-sql.sh "select 1"` (or `< file.sql`) runs SQL through the Supabase management API on the project named in `mobile/.env`. It needs `SUPABASE_ACCESS_TOKEN` (a personal access token) and `jq`.

> **Warning:** `.claude/settings.json` pre-approves `scripts/supabase-sql.sh` for Claude Code, so by default Claude can run any SQL against the live Supabase database (reads, writes, schema changes, deletes) without asking first, whenever `SUPABASE_ACCESS_TOKEN` is set in its environment. Remove those `permissions.allow` entries if you want a prompt before each call, and don't give Claude a token for a project you aren't willing to let it change.

- Seed library: edit `supabase/seed/recipes.json` (format in [docs/recipe-template.md](docs/recipe-template.md), collection rules in [docs/recipe-collection-guidelines.md](docs/recipe-collection-guidelines.md)), then run `npm run test:sql` and `node scripts/build-seed-library.ts` to regenerate `seed_library.sql`. The script uses the app's own parser and fails on any line that doesn't match the catalogue.
- Ingredient roles: every import and the seed build write each line's role (`role_source` 'rule', or 'confirmed' for our reviewed recipes). For household recipes saved before roles existed, run `PGDATABASE=<db or URL> node scripts/backfill-roles.ts roles.sql`, read `roles.sql`, then apply it; it only fills empty roles.
- Strings: add to `shared/i18n/en.ts`, then `fr.ts`; TypeScript flags a missing translation.
- Theme: replace `design/tokens.json` with the design system's latest file (app-only tokens go in `design/tokens.app.json`), and the app picks them up (`mobile/src/theme/tokens.ts` reads both files).
- Icons: edit `mobile/public/favicon.svg`, then run `NODE_PATH=$(npm root -g) npm run icons` in `mobile/` (needs Playwright).

## Not built yet

- Recipes only spoken or shown in an Instagram / TikTok video (no transcription); those fall back to typing the recipe in, with the link pre-filled.
- An AI fallback for pages that don't publish recipe data.
- Recipe editing and empty-state polish. Dark tokens come from the design system, but screens haven't had a dark-mode design pass.
- From the design handoff: "Photograph a recipe" (needs OCR). Not planned: a cooking reminder, and "suggest it tonight" after saving a recipe.
- Carrefour Drive export.
