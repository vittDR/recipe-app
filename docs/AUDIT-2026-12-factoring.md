# Factoring audit — December 2026

Scope: duplicated and near-duplicated behaviour across `mobile/`, `shared/`, `supabase/functions/` (edge functions and `_shared/logic`), `scripts/` and `supabase/migrations/`. The aim is one code block for each behaviour.

Refactors that keep behaviour the same were made on this branch. The ones that would change behaviour, need a migration, or touch the SQL/TypeScript parity are listed in §3 and left for a decision.

Checks, before and after every commit:
- `npm run test:logic`: 297 pass, 0 fail.
- `npm run test:sql`: passes on local Postgres 16.
- `mobile` `tsc --noEmit`: clean.
- `expo lint`: 41 warnings, 0 errors, unchanged from main.
- Edge functions: `deno check */index.ts` passes.
- `node scripts/build-seed-library.ts`: no diff to `seed_library.sql`.
- `export-recipes` and `export-plates`: output byte-identical to main.

## 1. Done on this branch

| Commit | What became one block |
| --- | --- |
| Shared labels, pick results, chip rows, haptics, dates, seeded random | • `groupLabel` / `productLabel` / `ruleLabel` (`shared/lib/products.ts`)<br>• `allergenName` / `allergyLabel` / `loadAllergens` (`noEat.ts`): one way to name an allergy everywhere<br>• `PickResults` (`features/us/PickResults.tsx`): the group + product + "create" search results, used in 5 places<br>• `ChipRow` in `components/ui.tsx`: replaced 3 local `Chips` and about 10 inline wrap rows<br>• `lib/haptics.ts` (`tick`, `success`, `impact`): 9 files<br>• `shared/lib/dates.ts` re-exports `@logic/time.ts`: no second `addDays` / `daysBetween` / `noonUTC`, no raw `86_400_000`<br>• `_shared/logic/random.ts` (`fnv1a`, `mulberry32`, `seededFrom`, `shuffle`): replaced 4 local PRNGs and shuffles, tests and `taste-sim` included |
| Catalogue memo, groupBy, list toggles, theme rings, icon tiles | • `sharedCatalogue()` (`cache.ts`): the memo + device-cache pattern behind tags, products and the ingredient catalogue<br>• `groupBy` and `toggledIn` (`sets.ts`): about 10 sites<br>• `shadow.chosen` / `shadow.must` theme tokens: replaced 6 copies of the selected ring and 3 of the must-have glow<br>• `IconTile` and `toneColors` in `ui.tsx`; `ListRow icon=… tile`: 23 sites<br>• `isStandalone` exported once |
| Unit keys, total minutes, store section keys, search folding | • `normUnit` (`@logic/units.ts`): 4 copies<br>• `totalMinutes()` from `jsonld.ts` in social and AI import<br>• `STORE_PREFIX` / `storeOf()` for grocery store sections<br>• `foldKey` in library search, with a per-row cache of facets and folded text (faster filtering)<br>• `PickRecipeSheet` folds titles once per load |
| One evening badge rule | `eveningBadge()` (`weekStrip.ts`) is used by the week strip and the calendar. `useTonight` looks up meals, running decks and marks by date in maps instead of 4 linear `find`s. |
| Expanded recipe and progress bar | `SegmentBar` and `ExpandedRecipe` (`tonight/Swipe.tsx`), shared by the deck and the taste quiz |
| Number fields, round steppers, setup/edit step flow | • `NumberField`, `RoundStep` (`ui.tsx`): DeckSettings `AmountValue` and Goals `MacroValue` are gone<br>• `useStepFlow` (`onboarding/setup.ts`) for Equipment, Pantry and Goals |
| Edge-function body parsing, allergy checks, test fixtures | • `readObject(req)` (`_shared/http.ts`)<br>• `passesHardFilters` walks eaters once, with a Set per eater's allergies<br>• `deal-deck` `linkedTo` pushes instead of copying arrays<br>• `tests/helpers.ts`: the library fixture, quiz pools, `candidate()`, `isoDaysAgo` for 6 test files |
| `scripts/lib/db.ts` | One psql reader (`q`, `lit`, `loadCatalog`, `loadRecipes`) for the 5 scripts. This fixed `backfill-roles`, which crashed on main. |
| Default chip and sheet labels, memberPerson, saveMark, Catalog.find memo | • `Chip` defaults its remove label (10 sites)<br>• `SheetHeader onDone` (6)<br>• `memberPerson(id)` (4)<br>• `saveMark` backs favourites and ratings<br>• `Catalog.find` remembers the slow contained-name scan |
| One loader for the dinners from a date | `loadDinnersFrom` (`planDay.ts`) serves the plan sheet and the Move sheet. The weekday formatter is built once. |

About 90 files changed: +1,016 / −907 lines. The new shared files hold more doc comments than the copies they replace.

Two internal details changed, which no screen can see:
- `noonUTC` now returns a number.
- `isDate` now rejects impossible dates such as 2026-02-30.

The deck's art pick per seed is different now that it uses the shared PRNG. This is cosmetic: the same seed still gives the same art.

## 2. Pre-existing issues found

- **`tests/fixtures/library.json` is stale on main.** Running `export-plates` changes it. Regenerate it in its own commit.
- **Deno type errors in three logic test files** (`portionParity`, `portions`, `profile` under `_shared/logic/tests`). The counts are the same before and after this branch, and CI only checks `*/index.ts`.
- **`backfill-roles` crashed** on its psql read. This is fixed by `scripts/lib/db.ts`.
- **The taste quiz's leave timer** isn't cleared when the screen unmounts mid-animation (already noted in AUDIT-2026-12). This is a likely source of a "state update on unmounted component" warning.

## 3. Left for a decision

### 3a. Would change behaviour

| Finding | Where | Proposal | Risk |
| --- | --- | --- | --- |
| Diet of a catalogue line | `deal-deck/index.ts:159` uses an exact-name `dietOf` map; the app uses `Catalog.find` | Classify with the shared `Catalog` / `dietClassOf` | Lines that only match by plural, accent or contained name start counting as meat or fish: some decks change |
| Two `singular()` folds | `_shared/logic/ingredients.ts:139`, `_shared/logic/products.ts:37` | One `singular` in `@logic/text` | Their rules differ slightly (‑oes, ‑aux). Picking one changes matches for a few words; `Classification` version bump needed |
| Grams per unit | `gramsOf` (`ingredients.ts:213`) and `toShopAmount` (`units.ts:122`) each convert | A shared `gramsPer(unit, entry)` | Rounding of shopping amounts could move by a gram |
| Import creates products directly | `import-recipe/index.ts:311` `createItem` inserts rows | Call the `create_household_product` RPC the app uses | The RPC applies its own validation and name normalising, so imported names may change |
| SQL `product_key` vs JS `foldKey` | migrations / `@logic/text.ts` | Make the SQL fold accents the way JS does (`unaccent` or a translate table) | Needs a migration and rewritten keys; a SQL parity fixture like the portions one |
| Push-mute toggles | `us/notifications.tsx` and `TimedNotifications` both read and write `push_muted` | One `usePushMuted()` hook | The notifications screen re-reads after save; unifying changes which write wins on a fast double tap |
| Optimistic grocery add | `listQueue.ts:208` `rowFromAdd` vs the screen's own optimistic row | Export and reuse `rowFromAdd` | They differ in `sort_key` (0 vs time): the new line's position in the list would change |

### 3b. Need a migration (SQL repetition)

The latest definitions are repeated across functions:
- the "household others" member subquery
- the push enqueue insert
- the due-slot computation in `enqueue_due_prompts`
- `recipe_title` (localized title with fallback)
- the "lock my open deck" select
- a duplicated `id_taken` check

Each could be a small `stable` SQL helper. This is one migration, plus `test:sql`. The risk is low, but it touches live functions, so it is better shipped on its own.

### 3c. Larger UI factoring (no behaviour change intended, but wide)

- **Motion.** `AnimateIn` for the Enter/DealIn fade-and-rise wrappers. `useCardFlight` / a serial queue shared by `swipeQueue.ts` and `quizPool.ts`; this would also fix the quiz leave timer. `useReduceMotion` used everywhere it is read by hand.
- **Recipe view.** `IngredientLine` / `MetaLine` in `RecipeBody`. Memo `RecipeView` and the `IngredientEditor` parse. `cook.tsx`'s `fetchRecipeLines` / `potOf` should move next to the recipe loaders.
- **Small components.** `ReorderButtons`, `RoundButton` (with add), `WeekDayRow`, `FanIntro`, `PaperPage`, and `StyleSheet.absoluteFill` instead of hand-written fills.
- **Formatting.** `useDayWords()` builds the day formatters once per locale. `listFormat` (`AddToListSheet.tsx:25`) moves to `text.ts`. `parseSectionKey`'s aisle part should be shared.
- **Tonight.** Use one name for `TableAt` / `Table` and reuse `deckTable`. Combine `settingsOfDeck` / `dealDeck` setup. `useEveningHome` for the screen's state.
- **Perf.** Style objects in `groceries.tsx` rows; DealLoader `cardPose` memo.
- **Portions.** `uniform`, `partsWeighted` and `toTablePlate` are close duplicates, but they sit under the SQL parity fixtures. Change them only together with `portions.json`.

### 3d. Shared types and validation

- `Diet` / `Mood` are declared in more than one place.
- `oneOf` / `dietOf` request validation and the `mustRes` / `check` result helpers repeat across edge functions.
- `wait()` is defined twice (`sessionCore.tsx:79`, `dealLoader.ts:686`; the second clamps at 0).
- The edge functions could share `requireUser`, an `ai_cache` read-through, and a `methods` option on `serve`.

Each of these is a small commit that keeps behaviour the same. They are listed here because each one touches many call sites.
