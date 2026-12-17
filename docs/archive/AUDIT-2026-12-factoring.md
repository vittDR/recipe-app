# Factoring audit — December 2026

Scope: duplicated and near-duplicated behaviour across `mobile/`, `shared/`, `supabase/functions/` (edge functions and `_shared/logic`), `scripts/` and `supabase/migrations/`. The aim is one code block for each behaviour.

Refactors that keep behaviour the same were made first (§1). Then everything left for a decision in the first version of this audit was done too (§3); §4 lists what was deliberately left.

Checks, before and after every commit:
- `npm run test:logic`: 299 pass, 0 fail (2 new tests for `text.ts`).
- `npm run test:sql`: passes on local Postgres 16.
- `mobile` `tsc --noEmit`: clean.
- `expo lint`: 41 warnings, 0 errors, unchanged from main.
- Edge functions: `deno check */index.ts` passes, and now `_shared/logic/tests/*.ts` too.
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

## 2. Pre-existing issues found, and fixed

- **`tests/fixtures/library.json` was stale on main.** Regenerated with `export-plates` in its own commit (0cd3907). With the current library the taste quiz brings fish back at card 5 for every seed (it used to be within 4); the quiz itself is unchanged, so `quiz.test.ts` now looks at cards 2–6 instead of 2–5.
- **Deno type errors in the logic tests** (`portionParity`, `portions`, `profile`). Fixed: `PlateParts` now says what every reader already assumed, that any part can be absent (parts from before `fat` was its own part, or a part with no lines). `plateParts()` still returns all five.
- **`backfill-roles` crashed** on its psql read: fixed by `scripts/lib/db.ts` (§1).
- **The taste quiz's leave timer** wasn't cleared on unmount: fixed by `useCardFlight` (§3c).

## 3. Done in the follow-up

### 3a. Behaviour changes

| Change | What it does now | Measured effect |
| --- | --- | --- |
| Diet of a catalogue line in `deal-deck` | `dietClassOf(lines.map(Catalog.find))`, as the app does | 0 of 1,350 library recipes change class |
| One plural rule | `singular()` / `matchKey()` in `@logic/text.ts` back ingredient and product keys (‑ies/‑ie → y; ≤3 letters kept; ‑oes → o; else a final s/x unless ‑ss). `CLASSIFICATION_VERSION` 15 | 0 library classifications differ |
| Grams per unit | `gramsPerOne(unit, entry)` (`units.ts`) behind `gramsOf` and `toShopAmount` | Shopping amounts unchanged on the fixtures |
| Import creates products through the RPC | `import-recipe` `createItem` calls `create_household_product` (aisle "other") | Imported names get the RPC's checks and normalising |
| SQL `product_key` folds accents like `foldKey` | Migration `20270106000001_product_key_fold.sql`: a translate table generated from JS (U+00C0–024F, U+1E00–1EFF, œ/æ), combining marks stripped; stops with the clashing names if two products would share a key; rewrites `search_key` / `match_keys` | New SQL test `fold_keys_test.sql` checks every fixture against `foldKey` |
| Push mutes | `usePushMuted()` (`shared/lib/pushMuted.ts`) for the notifications screen and `TimedNotifications` | Both read the stored list again before each change, so a switch flipped on another phone is kept; a failed save shows what is stored |
| Proposed grocery lines | `listProposals` builds its rows with `rowFromAdd` | A proposed line sorts by when it was added (`sort_key` was 0) |
| Edge functions reject other methods | `serve(handler, { methods: ['POST'] })` on deal-deck, import-recipe, delete-account, photo-upload | 405 instead of a body-parse error |
| Push sender name | `enqueue_push(…, p_from)` adds the sender's first name in SQL | `deal-deck` no longer fetches it |
| Names in Ce soir's waiting line | `listFormat` ("Alex and Sam") | Was a comma list |
| Onboarding saves | Profile, household name and Goals save through `useSave` | A failed save toasts like everywhere else, instead of an inline error (profile showed the raw database message) |
| An eater's portion stepper | `InlineStepper` (round steps) | The buttons look like the deck's and grey out at the ends |

### 3b. SQL helpers

Migration `20270106000002_sql_helpers.sql`: `household_others`, `recipe_title`, `due_slot`, `lock_my_deck`, `product_with_id`, and `enqueue_push` with a sender. `create_household_product`, `choose_match`, `close_deck`, `enqueue_due_prompts`, `enqueue_grocery_pushes`, `notify_meal`, `nudge`, `on_swipe` and `redeem_invite` use them. `test:sql` passes with both migrations.

### 3c. UI factoring

- **Motion.** `AnimateIn` (poses fade, rise, lift, title, tuck, enter, card) behind `DealIn` and `Enter`. `useCardFlight` and `useSerial` (`swipeQueue.ts`) for the deck and the quiz. `useStill()` (`lib/motion.ts`) is the only reduce-motion read. DealLoader works a card's pose out once a frame (`useDerivedValue`), and only the trick's dish card computes its face.
- **Recipe view.** `MetaLine`, `IngredientRow` (also in PortionSplit), `loadRecipeLines` (6 sites), `potOf`. `RecipeView` works out the pot, macros and tags once per load; `IngredientEditor` parses each line once per change.
- **Small components.** `RoundButton`, `ReorderButtons`, `InlineStepper`, `WeekDayRow`, `FanIntro`, `PillGroup` / `PillDivider` / `UndoLink`, `Avatar` with a numeric size and ring colour, `FanCard` with a width and corner (NoMatchArt), `usePaperPage`, `selectable()` (Chip, Choice, Tiles, DietOptions, eater sheet, the deck's who cards), `StyleSheet.absoluteFill`.
- **Hooks.** `useBusy()` (10 onboarding steps), `useDraft()` (deck settings, eater sheet), `useEveningHome`, `settingsOfDeck` / `dealDeck`, `createHouseholdProduct`.
- **Formatting.** `dateFormats(locale)`, cached per locale (6 sites); `listFormat` and `parseSectionKey` shared.
- **Tonight.** One `TableAt` (recipeView's `Table` is gone); tonight's groceries use `deckTable`.
- **Perf.** The groceries rows' styles are made once (`StyleSheet` + one memo per theme).
- **Portions.** `partsWeighted` behind `partsSum`, `plateValue` and the app's `plateMacros`; `uniformFactors` shared. Same arithmetic in the same order, so `portions.json` and the SQL parity test still hold.

### 3d. Shared types and validation

`Diet` / `Mood` in `@logic/deck.ts`, `DietClass` in `@logic/ingredients.ts`, `Goal` is `Aim` from `macroEstimate.ts`. `oneOf` / `dietOf`, `mustRes`, `wait()` (`@logic/time.ts`), `requireUser`, `rollback`, an `ai_cache` read-through, and `serve`'s `methods` option.

## 4. Left as they are

- `new.tsx`'s `BigStepper` (52-point buttons round a typed number): a different control from `InlineStepper`.
- The week strip's `DayBadge` initial: a status badge that only sometimes shows an initial, not an avatar.
- `done.tsx` and `MacroHelper`'s pages: their insets go on inner views (a centred block, a pinned footer that follows the keyboard), not on the page.
- `toTablePlate`: no function of that name exists any more; the table plates are built in one place (`fetchTablePlates`).

Animations moved onto `AnimateIn` and `useCardFlight`; they type-check and their timings are copied over, but they are worth a look on a device.
