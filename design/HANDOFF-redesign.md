# Handoff: design review redesign (Dec 2026)

Boards (PNG) were delivered with this brief in Dineamite-redesign.zip. Source: the "Dineamite Design Review" canvas (Redesign section) and both rounds of comment threads on it. Every item below was agreed in those threads. This file is the build brief: what to change, where, and how to check it.

> **Historical brief.** When it was written there were two apps: a web PWA in `web/src` and the Expo app in `mobile/src`. The separate web app has since been removed (the website is now the Expo app's web build, from `mobile/`), and so has `scripts/gen-theme.mjs`. Read every "web `…`" file below as history: the screens live only in `mobile/src`. What's still open from this brief is tracked in `docs/LAUNCH-TODO.md`.

The Expo app (`mobile/src`) is the one app, on iOS, Android and the web. Copy lives in `shared/i18n/en.ts` and `fr.ts`. Push copy lives in `supabase/functions/_shared/push-messages.ts`. Tokens come from `design/tokens.json` + `design/tokens.app.json`, which `mobile/src/theme/tokens.ts` reads directly (no generated CSS).

Work in this order. Each part can ship on its own.

---

## 0. Tokens and shared pieces (do first)

| Change | Where |
| --- | --- |
| `faint` #a39a8e → **#7a7166** (it fails 3:1 as text). | `design/tokens.json`, then regenerate |
| `member-0` / `person-1` #e07a5f → **#c4603f**, so white initials pass 4.5:1. Avatars that use iris switch to `iris-strong` #5563c8. | tokens + Avatar (`design/components/Avatar.md`) |
| **Use the production icons** (`shared/iconPaths.ts`) wherever one exists: flexi, fish, leaf, sprout, bolt, flame, dumbbell, wheat, drop. New icons, line style (24 grid, 2px; 2.2px on the recipe page, round caps, optically centred in their box): wheat, milk, egg, peanut, nut, fish, **shell** (scallop, for shellfish), **soybean pod** (soy: three bumps on a diagonal), seed, **steak** (red meat and "I eat everything"), pig, mushroom, chilli, herb, organ, sprout, wine glass, repeat, target, chart, swap, key, mail, sofa, walk, run, ban (circle with a slash, for "avoid"). Copy the paths from the canvas boards. | web `components/Icon`, mobile icon set |
| **One "Any" icon**: a dashed circle in `muted`, the same everywhere a setting can be "Any". | icon set |
| **Level icons**: a timer that fills 1/3, 2/3, full (time) and 1, 2, 3 bars (effort), coloured by level: `sage-strong` #2e6b47, amber #b7812a, `accent`. Reused wherever time or difficulty appears (deck settings, hero, recipe stats, cards). | icon set |
| **ChoiceTiles**: one white group (radius 16, control shadow, 4px padding) holding four equal cells (66px tall, radius 12, 24px icon above a 12.5px semibold label). Only the selected cell is drawn: `accent-wash` fill with a 1.5px inset `accent` outline. Settings use tiles, never chips. | new shared component |
| **DeckFields**: three ChoiceTiles rows, Time / Effort / Mood, each 3 options + Any. Rendered by the onboarding weeknight step and by the deck sheet. | new shared component |
| **DateSheet**: a bottom sheet with a month grid. Days that have a dinner show its photo (40px). Today has an ink ring. Past days are `muted` and can't be picked. The selected day is filled with `accent`. The primary button names the result ("Move to Saturday 12", "Plan for Saturday 12", "Swap the two dinners"). | new shared component, used by sections 3 and 4 |
| **Day cell**: the calendar's cell (40px photo with a 2px sage ring when planned, or a number) is the one visual for "a day" everywhere: calendar, DateSheet, week strip, Coming up. No separate date tile. | shared component |
| **StatPills**: one asset for the recipe page and every recipe card (Recipes, Tonight, Decided). Four individual white pills on one line: Time (timer), Effort (bars), Calories (**bolt**, `accent`), Protein (**dumbbell**, `iris-strong`), the same icons as the macro calculator. Each pill: 30px tall, radius 10, white with a 1px `line` inset hairline plus the control shadow (so it still reads on a white card), 8px side padding, 15px coloured icon + 13.5px semibold value. 5px between pills, no wrapping, no labels. | shared component |
| Three-letter weekdays everywhere (Mon, Tue / lun., mar.) in place of single letters. It's an experiment, so keep it behind one constant. | WeekStrip, Calendar |

## 1. Onboarding

Canvas boards: *One header + Diet*, *I don't eat…*, *Weeknight dinner*, *Macro calculator*, *Building your profile*.

1. **One header on every step**: back button (44px circle) + one continuous progress bar (5px, `line-strong` track, `accent` fill) + "Skip" where allowed. It runs from Profile to Notifications; width = step index / step count, animated 250ms ease-out. It replaces the 9-segment bar and the steps that had no bar.
   - Back appears on every step after the account, including Diet, Household and Invite (missing today). Back keeps the values already entered.
   - Two exceptions keep their own pattern: the **macro calculator** (its own dots) and the **taste quiz** (its own counter).
   - "Skip" appears only on steps that have a default: I don't eat, Equipment, Pantry, Notifications.
   - The length of the flow doesn't change.
   - Files: web `screens/onboarding/Step.tsx`, mobile `features/onboarding/Step.tsx`, and each step's route.
2. **Diet**: add **Vegan** ("No animal products"). It filters on the existing `vegan` tag (224 library recipes) the way vegetarian filters today. Diet is a text value in `taste_rules` (see `20261203000001_onboarding_v2.sql`), so no enum migration: extend `DIETS` in `shared/lib/types.ts`, then `lib/deckArt.ts`, `lib/classes.ts` and the deck filter in `supabase/functions/_shared/logic/deck.ts`.
   - Keep today's coloured tiles and production icons (flexitarian keeps its production icon), with two changes: "I eat everything" gets the **steak** icon (on `accent-soft`), and Vegan gets a **sprout** on `sage-soft`.
3. **I don't eat…**
   - Two groups: **Allergies** (Gluten, Lactose, Eggs, Peanuts, Tree nuts, Fish, Shellfish, Soy, Sesame) and **Often skipped** (Red meat, Pork, Mushrooms, Chilli, Coriander, Offal). Search finds the rest.
   - Each chip has an 18px line icon. Red meat = steak, Shellfish = scallop shell, Soy = soybean pod.
   - Keep "Shellfish": it is the app's existing key (`shellfish`) and covers crustaceans and molluscs, so one chip answers both EU allergens.
   - Remove the duplicates: "Fish (all)" → the Fish chip, "Cow's milk and dairy" → Lactose, "Seafood and shellfish" → Shellfish. Cheese, Olives, Cauliflower and Beetroot are reachable through search only; "Fresh coriander" becomes Coriander.
   - Every chip is independent: Red meat and Pork can both be checked. No "covered" state, no explanatory line.
   - Use the same component in Us › Preferences › Allergies.
4. **A weeknight dinner = the deck sheet's defaults**: the step renders **DeckFields**, the same data and layout as the deck sheet, minus who's eating and More filters.
   - **Time**: 20 min / **30 min (default)** / 40 min / Any.
   - **Effort**: The minimum / **A little (default)** / All out / Any.
   - **Mood**: Healthy / Comfort / Fancy / **Any (default)**. It drops Anything, Light, Quick, Spicy and "+ Others". (Fancy was my pick for the third option; swap for Spicy if preferred.) Mood icons: leaf, steaming bowl, wine glass, in `ink-2`.
   - Cut the subtitle.
   - Same labels everywhere: "30 min" and "Any". Delete "≤ 1 h", "60 min", "Any time" and "Anything" from the copy.
   - Data: `households.deck_defaults` is `{maxMinutes, mood, filters}` today; add `effort` so it holds exactly what the deck sheet holds. "Any" = the key absent.
5. **Macro calculator → one question per screen** (web `screens/onboarding/MacroHelper.tsx` + `Goals.tsx`, mobile `features/onboarding/MacroHelper.tsx`). Consumer-app feel, not a form.
   - Order: Sex → Age → Height → Weight → Activity → Goal → Dinner size (optional) → result.
   - Header: × closes the calculator; six dots show progress (the current one is a 22px accent pill). No shared onboarding bar.
   - Answers so far sit as small `sunken` pills under the header; tapping one jumps back to that question.
   - The question is a 30px title.
   - **Numbers**: one huge value (84px bold) that arrives selected with the number pad open, its unit beside it, and a cm / ft in (or kg / lb) switch under it. Typing replaces the value; a full-width "Next" sits on top of the keypad. Defaults: 34 yrs; 165 cm and 62 kg for Female, 175 cm and 75 kg for Male, 170 cm and 68 kg otherwise. Remove the steppers. Mobile: `keyboardType="number-pad"`, `selectTextOnFocus`. Web: `inputmode="numeric"` and select on focus.
   - **Choices** (sex, activity, goal, dinner size): big cards in a 2-column grid (radius 22, 52px icon tile on `accent-soft`; selected: `accent` tile with a white icon, `accent` border on `accent-wash`). A tap answers and advances, with no Continue. Activity icons: sofa, walk, run, dumbbell.
   - Sex offers Female / Male / Prefer not to say. With "Prefer not to say", use the Mifflin-St Jeor constant −78 (the mean of +5 and −161) and show a muted line under the result: "A wider estimate without sex."
   - **Result**: a 196px ring (14px stroke, `accent` on `accent-soft`) filled to the dinner share, with a bolt, "640" (46px) and "kcal per dinner" inside; "35% of your 1 830 kcal day · Maintain" under it. Then four macro cards in a row: Protein (dumbbell on `iris-soft`), Carbs (wheat on amber soft), Fat (drop on blue soft #e1edf3 / #3d6f8c), Fibre (leaf on `sage-soft`), each an 18px bold value over a 12px label. Then one `sunken` line with all inputs and Edit, and the "Set my goals" primary.
   - Split: protein from the goal (1.6 g/kg for Gain, 1.2 otherwise, times the dinner share), fat 30% of the kcal, carbs the rest, fibre 14 g per 1 000 kcal. 640 kcal → 38 g protein, 22 g fat, 72 g carbs, 9 g fibre. Save carbs, fat and fibre targets alongside kcal and protein if the goals table has room; otherwise show them only here.
   - Validation (range, under 18, BMI) shows as a muted line under the big number; Next stays enabled and explains on tap.
   - Transitions: the question slides left over 240ms; with reduced motion, a crossfade.
6. **"Building your profile" loader**, between the last taste-quiz card and "All set!":
   - Three lines tick one after another: **Your tastes, Your kitchen, Your recipes**. No deck is dealt here. Each tick is a sage circle that scales 0.6 → 1 over 200ms, at 400, 800 and 1200ms.
   - Navigate at 1500ms or when the save resolves, whichever comes later.
   - Reduced motion: all three ticks at once, 600ms total.
   - No button. If the save fails, show the standard error with "Try again".
   - Keep "All set!" as it is.
7. **Taste quiz (no new design)**: use the normal deck card and swipe components (`features/tonight/Swipe.tsx`, web `screens/deck`).
   - Buttons and gestures: **back (undo), no, yes, favourite**. Remove the 4-level scale ("Not for me / Now and then / Often / A favourite").
   - Mapping: no → `pass`, yes → `yes`, favourite → `must`.
   - Stop writing `sometimes`, but keep it in the `StarterVerdict` type and weights (`supabase/functions/_shared/logic/profile.ts`) so existing answers still read.
   - Undo reuses the deck's undo behaviour.
   - Keep the quiz's own counter. The card photos stay.
8. Keep as they are (decided): the emoji in the household-name suggestions, the illustrations' bars on Account and the quiz intro, the notification preview copy on the Notifications step, and the Install screen.

## 2. Tonight

Canvas board: *Tonight + deck sheet*.

1. Hero, "Who": 22px avatars with 10px initials (in scale with the other values), plus **"+N"** when extra eaters (Also eats / guests) are on.
2. Hero, "Time": the timer icon + "30 min". Hero, "Mood": its icon + label, e.g. the Any icon + "Any".
3. Cap the hero art panel at 150px tall. It keeps today's illustrated card fan (`lib/deckArt.ts`, `.deal-hero .fan`).
4. "Coming up" rows: the **day cell** (photo in a sage ring, 44px), a muted label ("Tomorrow · Thu 10", "Fri 11") above the title, and a chevron. This replaces "10 Thursday" and the separate thumbnail.
5. Week-strip badges: keep them, and add accessible labels ("Cooked, rated 4", "Decided", "At home, nothing planned").
6. **Deck sheet** (web `DeckSettings.tsx`, mobile `features/tonight/DeckSettings.tsx`):
   - Less crowded. Title row with the portion count on the right ("4 portions").
   - Who's eating: household members stay **main cards** (one each, side by side, 64px: avatar, name, `accent` check; selected = `accent-wash` with a 1.5px `accent` border). **Others** is secondary: a plain line under them, "Others eating with you" in `ink-2` with a small 28px stepper, no container. Others feeds "+N" and the portion count.
   - Then **DeckFields** (time, effort, mood as ChoiceTiles; no chips anywhere in the sheet).
   - "More filters" is a plain row (no card): sliders icon, label, the count on the right ("None", "2 on"), chevron.
   - The primary button becomes **"Apply"**: it saves the settings and closes the sheet. Dealing stays on the hero.

## 3. A decided dinner can change

Canvas board: *Decided: change, move, remove*.

1. The decided card's primary button is **"See the recipe"** (terracotta primary), replacing the beige off-system button. Under it, a quiet row of three 44px buttons (18px icon + 15px semibold `ink-2`, no containers, a hairline above): **Change**, **Move**, **Remove**. (Light containers were tried and dropped.) The card's stats use StatPills, the same asset as the recipe page.
2. **Change**: confirm ("Choose another dinner? Tomorrow's match is dropped."), delete the meal, then open a deck for that date.
3. **Move**: opens DateSheet.
   - Free day: "Move to Saturday 12".
   - Day that already has a dinner: a note ("Friday already has Passatelli in brodo. It moves to Thursday.") and the button "Swap the two dinners".
4. **Remove**: confirm, then delete the meal. The day goes back to "at home, nothing planned" and the hero returns.
5. Data: `meals` has a unique index on `(household_id, for_date)`, so moves need a new RPC `move_meal(p_meal uuid, p_to date)`. It swaps the two dates in one transaction when the target is taken (move through a temporary date, or defer the constraint). Same RLS as other meal writes.
6. Each action notifies the other members (section 5).

## 4. Recipe page: plan for a day

Canvas board: *Recipe: plan for a day*.

1. The bottom bar becomes a primary **"Plan for a day"** (calendar icon) + a white secondary **"Cook"** that opens cook mode. Keeping "Cook" was my call; the yellow note on the board asks you to confirm it.
2. "Plan for a day" opens DateSheet. Picking a free day creates the meal. Picking a planned day asks "Replace Passatelli in brodo?". After saving, show a toast "Planned for Saturday".
3. Stat chips → **StatPills** (section 0). The same asset as the recipe cards, so the page and the cards match. Fixes "58 g prot" being clipped.
   - Icon strokes on this page: 2.5px at 18–20px, 2.6px on the round buttons over the photo (2px and 2.2px read thin).
4. The (i) button next to the heart → a **chart** icon (complete macros), same action as today.
5. Wording:
   - "2 servings" → "2 portions".
   - "2 pots and pans" → the actual gear, e.g. "1 frying pan · 1 saucepan". Needs equipment detail in the recipe data; if it isn't there, show the count until it is.
   - The "Groceries" link → "Add to groceries" in `sage-strong` with the basket icon.
   - The "probably at home" legend goes; matching rows show "at home" in sage text.
6. Files: web `screens/recipes/*`, mobile `features/recipes/RecipeView.tsx`, `RecipeBody.tsx`, `app/recipes/[id]/index.tsx`.

## 5. New notifications

Add three outbox kinds in `push-messages.ts` and enqueue them with `public.enqueue_push(<members except the actor>, kind, payload)`, the same way `groceries_added` does in `supabase/migrations/20261103000001_groceries_v2.sql`. Payload: `name` (actor), `recipe_en`, `recipe_fr`, `date`, plus `to_date` for moves.

| Kind | Fires when | EN title / body | FR title / body | url |
| --- | --- | --- | --- | --- |
| `meal_planned` | a meal is created by Plan for a day, or on a future day opened from the calendar | "{name} planned {weekday}'s dinner" / "{recipe}. Tap to see it." | "{name} a prévu le dîner de {weekday}" / "{recipe}. Touchez pour voir." | `/calendar?date=…` |
| `meal_moved` | `move_meal` | "{name} moved {weekday}'s dinner" / "{recipe} is now on {weekday2}." | "{name} a déplacé le dîner de {weekday}" / "{recipe} passe à {weekday2}." | `/calendar?date=…` |
| `meal_removed` | Remove on a decided dinner | "{name} cleared {weekday}'s dinner" / "Nothing planned for now." | "{name} a retiré le dîner de {weekday}" / "Rien de prévu pour l'instant." | `/` |

Weekday = "Saturday" within the next 6 days, otherwise "Sat 19 Dec". Don't fire for meals created by a deck match (that already sends `match`).

## 6. Groceries

Canvas board: *Groceries*.

1. Sage goes on the progress bar (6px, `sage-soft` track, `sage` fill), the usuals tile and checked boxes **only**. Don't recolour anything else on the screen or the ingredient lists.
2. Checkbox: 24px ring, 2px `muted` (#716a60). Checked: `sage` fill with a white tick; the row text is struck through in `muted`. A checked row is sage whoever checked it (no iris).
3. Denser list: one card per aisle, 46px rows with hairlines, 14px side padding, aisle labels outside the cards, quantities right-aligned in 14px `muted`. Target: about 10 rows visible above the tab bar.
4. Usuals button: the clock icon → **repeat** icon on a `sage-soft` tile.
5. Add-item sheet: "OK" → "Done"; the clear × in `muted`. Search behaviour stays as it is.
6. Files: web `screens/Groceries.tsx` + `styles/app.css`; mobile `app/(tabs)/groceries.tsx`, `features/groceries/*`.

## 7. Us

Canvas board: *Us + Preferences*.

1. Top of Us:
   - A **"You"** card: avatar, name, "You · {diet} · {n} favourites". Tapping it opens your profile.
   - A **view-only card for each other member**: avatar, name, "Joined …", a lock with "View only", and chips for their diet, allergies and no-eats in their member colour's soft tint (Noa: `iris-soft` / `iris-strong`).
   - Data: `profiles` is already readable by household members (`profiles_select` → `shares_household`). Check that the tables holding diet, allergies and no-eats have the same read policy; add one if not. No write path for other members.
2. Rows:
   - Household ("Sam & Noa · 2 members + 2"), Preferences, Notifications.
   - **"App settings"** (was "Profile settings"), subtitle "English · Automatic theme": language and theme only.
   - **"Account"** (new, key icon), subtitle the email. It opens an **Account page**:
     - Email (read-only).
     - **Change password**: a sheet with one field, an eye toggle to show it, a live "8 characters or more" check, and "Save password". It calls `supabase.auth.updateUser({ password })`, the same call web `ProfileSettings.tsx` and mobile `app/us/profile.tsx` make today; move it here.
     - **Sign out** in `ink-2`, not terracotta (moves here from the Us list).
     - **Delete account** in `danger`, with a confirm sheet that says what goes (your profile, tastes and ratings; the household stays for the others). Needs a new edge function using the service role to call `auth.admin.deleteUser`, then clean up the membership. If the user owns the household, ownership passes to the member who joined first; if they're alone, the household is deleted. Confirm this rule before building.
3. **Notifications error states**: name the place and offer the fix.
   - Native: "Off in iPhone Settings" / "Off in Android settings", with a "Turn on" chip that calls `Linking.openSettings()`.
   - Web, installed: "Blocked in this browser · How to fix", which opens a sheet with the steps for the current browser.
   - Web, not installed (a plain tab): "Install the app to get reminders".
4. **Preferences** keeps only **Allergies, Your tastes and Goals**. Equipment and Always at home move to Household (they belong to the kitchen, not the person).
   - Settings rows are list rows with icons; selections inside them use ChoiceTiles or chips, never both on one screen.
   - Your tastes: likes are `accent-soft` chips with a heart; avoids are `sunken` chips with the **ban** icon (not an ×, which reads as "remove"). The "I avoid…" button uses the same icon.
   - Your tastes, empty state: "Nothing yet." + two buttons, **I like…** and **I avoid…**.
   - **"I like…" sheet** (and "I avoid…", the same with the other verdict): a search field, then suggested ingredient chips in three groups (Proteins, Vegetables & herbs, Pantry & other: catalogue items and ingredient groups, no cuisines or dishes); tapping toggles; the button reads "Done · 3". Saves `love` (or `never`) rows in `taste_rules` on an item or a group.
   - Goals use a **target** icon (the star means "indispensable" only).
   - **Remove the "Advanced" row and its page**: web route `/us/preferences/advanced` and `UsScreen view="advanced"`; mobile `app/us/advanced.tsx`. Delete `StyleSummary` and its i18n keys if nothing else uses them.
5. **Household** (no new design):
   - Keep the "Owner" label on the owner. Members who aren't the owner see no remove buttons and no explanation (today's behaviour).
   - **Regular schedule** (`Plan.tsx` / mobile `app/us/plan.tsx`): remove the Notifications section (`TimedNotifications`). Notification times live only in Us › Notifications; move the component there if it isn't already.
   - Time zone: a row that opens a sheet, not a native select.
   - Gains the **Equipment** and **Always at home** rows from Preferences (same screens).

## 8. Calendar

Canvas board: *Calendar*.

1. Dotted terracotta rings only for **this week and next**. Later "at home" days are plain `ink-2` numbers.
2. One cell height (52px) whether or not the day has a photo, so numbers never shift. Planned dinners: photo with a 2px sage ring. Cooked dinners: photo, no ring.
3. Past day numbers in `muted`.
4. Ratings: star outline in `star-text`, or "4/5" (the gold is 2.2:1 on white).
5. **Tap any day** (past, today or future, empty or not) → open the Tonight screen on that day (`/?date=…` on web, the Tonight tab with a `date` param on mobile). The week strip selects that day and the hero shows its state. No day sheet for now.
6. Tonight on a future day uses the same states as today (deal a deck, decided, at home). A meal created there fires `meal_planned`.
7. Leave the Today button as it is.
8. Files: web `screens/Calendar.tsx`, mobile `features/tonight/CalendarScreen.tsx`.

## 9. Copy

Canvas board: *Copy: neutral wording*.

Rule: name people. Before anyone joins, name the household, not a relationship. Fallback: "someone in your household" / "quelqu'un du foyer". Update `design/README.md`: replace "The partner is named, never 'your partner'." with "People are named. Before anyone joins, name the household."

| Key / place | EN | FR |
| --- | --- | --- |
| `waiting` (en.ts:81) | Waiting for someone to join {household}… | En attente d'un membre de {household}… |
| `waiting` (en.ts:938) | {name} is waiting / Someone in {household} is waiting | {name} vous attend / Quelqu'un de {household} vous attend |
| `noPartner` (en.ts:272) | Invite someone to decide together. | Invitez quelqu'un pour choisir ensemble. |
| `partner` fallback (en.ts:1095) | Someone in your household | Quelqu'un du foyer |
| push fallbacks `name(p) \|\| 'Your partner'` | `p.household` then "Someone in your household" | `p.household` then "Quelqu'un du foyer" |
| Deal failed | Couldn't deal the deck. Check your connection and try again. | Impossible de lancer le deck. Vérifiez la connexion et réessayez. |
| Save failed | Couldn't save. Your changes are kept here; try again. | Échec de l'enregistrement. Vos changements sont gardés ; réessayez. |

With two or more others: "Noa and Léa are waiting" / "Noa et Léa vous attendent". Keep the onboarding notification preview as it is.

## 10. Small fixes with no design

- Subtitles: `text-wrap: pretty` on onboarding subtitles (stops a single word wrapping to its own line).
- Equipment step: pre-select the oven only. Cut the explanatory copy on Equipment and Pantry ("We won't add these…").
- Eaters step: cut the mechanism subtitle; the portions caption goes from sage to `muted`.
- Pantry: the selected-detail text uses `accent-text` (or `ink-2`) instead of light terracotta.
- Recipes tab: give cards the same structure whether or not they show equipment; on the filter chip rows, wrap or fade the edge instead of clipping.
- Content lint: one name per ingredient across ingredients and steps (prawns/scampi, chili/chilli).

## Open questions

1. **Does Mood earn its place?** There are already many criteria for picking a dish (time, effort, diet, tastes, filters). Mood only helps if each value is an exception to those rules, for example: Comfort allows more kcal than the goal, Fancy accepts more effort and less common ingredients, Healthy tightens kcal and adds fibre. If no value changes the deck that clearly, drop Mood from the deck sheet, the hero and the weeknight step (and the `mood` key in `deck_defaults`). Decide before building DeckFields; until then, Fancy is the third option (or Spicy).
2. **Delete account**: when the owner leaves, ownership passes to the member who joined first; if they are alone, the household is deleted. Confirm.

## Not doing (decided)

Onboarding length, emoji in name suggestions, the illustrations' bars, Today button position, a link hint on calendar photos, "already on the list" hints in add-item, the usuals sheet, legends on the recipe page.

## Done when

- `npx tsc --noEmit` and `npx expo lint` pass in `mobile/`; the web build and tests pass.
- Each board's screens match the canvas at 390pt in light mode, and dark mode still reads (the tokens carry it).
- The three new notification kinds appear in `push-dispatch` logs for the other member, and not for the actor.
- `move_meal` swap is covered by a SQL test (two planned days swap; a move to a free day; a past day is rejected).
