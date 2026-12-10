# Taste profiles (v2 spec)

Status: built (plate space, model, quiz screen and summary, signals → model, deck). Next: check against real answers. Replaces how the taste quiz, `logic/profile.ts` and the
deck's treat / adherence logic decide *what kind of dinners* someone wants.

## The problem

A person's taste is two things that v1 mixes up:

- **Taste**: what they like. Fish over beef, curries over stews, spicy or not.
- **Style**: how often they want each kind of plate. "Mostly lean protein over
  a carb base with veg, something creamy now and then, fried rarely."

v1 learns only taste (a weight per feature) and guesses style from
*adherence*, a single number, plus one treat slot. Someone can love cheesy
pasta and want it twice a month. To v1 that looks the same as someone who
wants it twice a week.

Style is about **frequency**, so v2 asks about frequency and models it
directly.

## 1. Plate space: what a dish is, as a plate

Code: `logic/plate.ts`, tests in `logic/tests/plate.test.ts`.

Every recipe gets a **plate vector** of four numbers in [0, 1]. They are
worked out from the classification it already has (`classify.ts`), per
serving, so nothing is tagged by hand. Portion size isn't an axis: portions
are scaled to each eater (`portions.ts`). Each axis runs from about the
library's 5th percentile (0) to its 95th (1), so the space is used evenly.

| Axis | Raw value | 0 at | 1 at | Notes |
| --- | --- | --- | --- | --- |
| `protein` | protein kcal share, `4·protein / kcal` | 0.12 | 0.38 | how protein-led the plate is |
| `rich` | 0.6 × fat kcal share (`9·fat / kcal`, 0.20 → 0.55) + bonuses | | | cream / cheese +0.3, mayonnaise +0.2, coconut +0.1; gratin / pie / pizza +0.15; deep-fried +0.35; clamped |
| `veg` | `veg_g` | 0 g | 300 g | |
| `carb` | carb kcal share, `4·carbs / kcal` | 0.10 | 0.58 | by the numbers, not `starch_bases`, so a base no rule names still counts (fresh pasta dough made from flour; classified as pasta since #56) |

Richness is how a plate eats, not only its fat. Olive oil on a Niçoise is as
much fat as the cream in a gratin, but the Niçoise eats lighter, so fat counts
for 60% of the axis and the cream, cheese and frying bonuses for the rest.

From the library (`tests/fixtures/library.json`):

| Dish | protein | rich | veg | carb |
| --- | --- | --- | --- | --- |
| Teriyaki chicken with rice | 0.37 | 0.00 | 0.14 | 0.98 |
| Jerk chicken curry with beans | 0.50 | 0.11 | 0.92 | 0.69 |
| Air-fryer teriyaki salmon, rice, broccoli | 0.38 | 0.16 | 0.43 | 0.77 |
| Thai green curry with chicken | 0.07 | 0.55 | 0.66 | 0.66 |
| Salade niçoise | 0.50 | 0.55 | 1.00 | 0.32 |
| Fish and chips | 0.52 | 0.59 | 0.03 | 0.46 |
| Lasagne verdi alla bolognese | 0.21 | 0.84 | 0.95 | 0.55 |
| Tartiflette | 0.09 | 1.00 | 0.13 | 0.32 |

The axes are continuous, so there are no fixed meal types. "Generous but high
protein" and "generous and rich" sit in different places, and someone can
like one and not the other.

Distance between plates is a weighted Euclidean distance, normalised so that
opposite corners are 1 apart. `rich` counts most, because that's where people
differ most: `w = { protein: 1, rich: 1.5, veg: 1, carb: 0.8 }`.

**Adjustable dishes.** When leaving out a recipe's optional lines changes its
plate by at least 0.08, the recipe has a second plate (`platesOf`), and each
eater is scored on whichever plate suits them better. Six library recipes
qualify today, for example the chilli with avocado on top, or keema with
optional potatoes. Optional lines aren't always the rich part: some are a
side of rice.

Every library recipe has readable nutrition. A recipe that didn't would be
scored on taste only and never shown in the quiz.

## 2. Answers are frequencies

Each quiz card asks **"How often would you want this for dinner?"**

| Answer | Stored value (existing) | Frequency score `y` |
| --- | --- | --- |
| Not for me | `pass` | 0 |
| Now and then | `sometimes` | 1 |
| Regularly | `yes` | 3 |
| A favourite | `must` | 4 |

These are the four quiz values `taste_signals` already accepts, so quiz
answers need no migration. Only the wording and the meaning change.

Other signals keep feeding the same scale as the person uses the app:

| Signal | `y` | Weight |
| --- | --- | --- |
| Deck yes / must | 3 / 4 | 0.5 |
| Deck pass, not for me | 0 | 0.5 |
| Plain deck pass | none: it's "not tonight" | 0 |
| Cooked and rated loved / fine / not again | 4 / 2.5 / 0 | 1 |
| Quiz answer | as above | 1 |

All of them fade with v1's half-life (180 days). That's how the style drifts:
the quiz is the starting point, and what people actually pick takes over
gradually. Unrated cooked meals count too: they're `y` 3 at weight 0.25, and a
rating of the same meal replaces them. Quiz pairs fade the same way.

Code: `observationsFor` / `styleModelFor` in `logic/style.ts`. They read
`profile.ts` `signalsFor`, the same signals the v1 profile reads. A dish is
judged on its plate as written. A recipe's plates come from `plate.ts`
`rowPlates`: the stored classification, plus the dish worked out without its
optional lines. With the most observations past 600 (`MAX_OBSERVATIONS`), the
weakest go first.

Unlike v1, the diet isn't explained away. A pass on a heavy dish says how
often the person wants heavy plates, whatever the reason. The deck therefore
has to count goal fit less where style has already learned it (see §5).

`scripts/taste-profile.ts <user>` shows one person's model from a database's
real rows: their most and least wanted dishes, style along each axis, and
their clearest tastes. For a simulated mostly-balanced person (26 quiz answers
and 6 pairs) in the local database, it gave:

```
Style along each axis (0 → 1, others in the middle):
  protein  2.73  2.76  2.95  3.18  3.26
  rich     3.41  2.97  2.39  1.96  1.67
  veg      2.52  2.62  2.80  3.12  3.43
Taste: +0.34 protein:poultry … −0.60 dish:soup
```

Preparing the plates of 509 recipes took 150 ms; reading the signals and
fitting the model took 5 ms.

## 3. The model: one additive Gaussian process

Code: `logic/style.ts` (`fitStyle`), tests in `logic/tests/style.test.ts`.

A person's expected frequency for recipe `r` is

```
F(r) = clamp( level + s(plate_r) + t(features_r), 0, 4 )
```

`s` and `t` are fitted **together** with the level, as one Gaussian process
with an additive kernel:

- **level**: how often they want an average dinner. It starts from a prior of
  2, between *now and then* and *regularly*, with variance 1, and is learned
  with the rest. An answer about one kind of plate then moves that plate most
  and the level only a little. A first version used the mean answer as a fixed
  level instead. That made a summary edit on one kind of plate move every plate
  by the same amount, so the summary couldn't be corrected. The learned level
  also scored a little better in the simulation (learnable ρ 0.66 → 0.68 at 32
  decisions).

- `s(p)`: **style**, how often they want a plate like `p`, whatever's in it.
  The kernel is a linear trend (prior variance 4 per axis) plus a
  squared-exponential (variance 1, lengthscale 0.15 in plate distance). A few
  answers give a broad trend ("less rich is better"); more answers add detail
  ("rich is fine if it's high protein").
- `t(f)`: **taste**, a sum of one effect per feature, each with a prior
  variance set by its kind (`TASTE_VARIANCE`): dish family and protein 1, heat
  0.8, sauce 0.5, starch 0.4, cooking method 0.15, the dish itself and a
  family of ingredients 0.1, cuisine, cut and a plain feature (ingredient,
  tag) 0.08, flavour note 0.06, effort 0.05. Section 7 has the features added
  in v2.1. A dish family can matter a lot; one
  ingredient among fifteen matters only a little. Plate-like features
  (`goal:*`, `intent:*`, `texture:*`, cream / cheese / mayonnaise sauces,
  deep-fried) are left out, because style already covers them.
- Noise variance 1 per answer, divided by the signal's weight, so weaker and
  older signals count less.

Fitting both at once is what lets a pass on a cod curry be put down to "no
fish" (taste) or "too rich" (style), depending on the other answers. A first
version used a kernel smoother and backfitting. With 300 answers it still
scored 0.2–0.3 below what was learnable, because averaging taste across
kinds of feature diluted strong dislikes. The joint process fixed both
problems.

It's exact and deterministic: one Cholesky solve over the answers. A
quiz-sized fit is instant; the style tests, which include 26 refits picking
cards from the whole library, run in under 3 s. Hundreds of deck signals are
still fine. Past ~1,000 the cost grows with the cube of the count, so the plan
is to drop the oldest and weakest signals before fitting.

**Contrast pairs** are observations of the difference `s(a) − s(b)`: +1.5 for
a, −1.5 for b, 0 for "either". "Neither" also adds a −1 observation on each
plate at half weight. Pairs touch style only, because both dishes share their
protein.

**What comes out**, per person:
- `F(r)` for every recipe, and its posterior variance (how sure the model is).
- `s` and its variance at any plate, `t` for any set of features, and each
  feature's learned effect (`tasteWeights`) for "what we learned" highlights.
- A **style summary** for display and editing. Plate space is cut into
  regions ("lean & balanced", "light", "generous high-protein",
  "rich & creamy", "fried / treat"), and each region gets the person's mean
  `s`, read back in words: *Regularly: lean & balanced, light. Now and then:
  rich & creamy. Rarely: fried.* The regions are labels only; scores never use
  them.

**Editing (built).** People can move a region between Rarely, Now and then
and Regularly, at the end of the quiz and on the Us screen (Preferences, "How
you like to eat"). Each move is a style edit: a `taste_signals` row of kind
`style`, with no recipe and value `<region>:<level>`, one per region
(migration `20261202000001_taste_style.sql`).

An edit isn't an answer to the model. It's a local correction on top of it
(`withStyleEdits`):
- If the model already reads the region at the stated level, nothing changes.
- Otherwise the region's plate moves to its level's target (regularly 3, now
  and then 1.25, rarely 0.25), and nearby plates move by less, with a narrow
  kernel (`EDIT_LENGTHSCALE` 0.12).
- Dishes of that kind follow the edit; other kinds barely move.
- It fades like every signal, so stating a style and drifting from it are the
  same mechanism.

A first version fed edits in as answers weighing 20 quiz answers. That bent
the whole smooth style around them: for a mostly-balanced person, "light:
rarely" took "lean & balanced" from 2.65 (regularly) to 1.64 (now and then).
As a correction, the same edit moves it from 2.94 to 2.65. It stays regularly,
and the other regions don't move.

The regions and their plates are balanced (protein, a carb base, vegetables),
light (salads, soups), hearty (generous, protein-led), carb (carb-led), rich
(rich and creamy) and fried (fried and indulgent). `styleSummary` reads the
model's style at each, as *regularly* (≥ 2), *now and then* (≥ 0.5) or
*rarely*.

## 4. The quiz

Code: `nextQuizCard`, `nextQuizPair` in `logic/style.ts`; the screen is
`web/src/screens/onboarding/TasteQuiz.tsx`.

**The screen (built).** Each card has a photo, a title and up to 3
classification tags. Below it are the question and four answers, two by two:
*Not for me*, *Now and then*, *Regularly*, *A favourite*. Swiping still works
as a shortcut: left is not for me, right is regularly, up is a favourite. A
pair shows two dishes side by side; tapping one picks it, and *Either* and
*Neither* sit below. Undo takes back the last card or pair and restores
whatever it replaced. Before 20 decisions the footer offers *Skip for now*;
from 20 on, *That's enough for now* goes to the summary. In the browser, each
next pick took 100–300 ms on a phone-sized test. Picks are seeded per visit, so
undoing and answering again shows the same next card.

**26 cards and 6 pairs, 32 decisions, around 4 minutes**, with a progress bar.
The person can stop after 20 ("That's enough for now"). Diet and never rules
filter the pool, as today. Only cards with photos are shown, while any are left.

**Cards: confirm or overturn what the answers suggest (built, 2026-12).**
After each answer the model is refitted and reads what it now believes
(`quizBeliefs`): how often each of the six kinds of plate of the summary
(`STYLE_REGIONS`), and whether each common taste in the pool (dish family,
protein, sauce, starch, family of ingredients, broad cuisine, spicy; at least
4% of the dishes) is liked, neutral or disliked (±0.5 frequency points). Each
belief has a doubt: how likely the answers so far put it on the wrong side of
a line (regularly / now and then / rarely for plates). The next card is the
one whose answer settles most doubt:
`Σ over beliefs of weight × doubt × (1 + FOLLOW_UP × moved) × cov(card, belief)² / ((var(card) + noise) · var(belief))`,
where `moved` is how far onboarding and the answers have moved the belief
from where it stands before anything is said, in prior sds (a kind of plate
against the overall level, which every answer moves). `FOLLOW_UP` is 30 for
tastes and 10 for plates. So a lead is followed up before new ground is
broken: after a *not for me* on a ginger-soy salmon, fish comes back within
2–4 cards on another plate (and other Asian or soy dishes, the other
suspects); a *favourite* on a spicy dish brings another spicy one that
differs otherwise; what is already clear isn't asked again. The earlier
picker (integrated variance reduction over the library, below) is still
there (`picker: 'variance'`).

**What onboarding said** (`logic/quiz.ts`) steers it from the first card:
- *Relevance*: a dish over the household's usual time, or outside its usual
  effort, spice or cuisines (step 07), is dealt only on other evenings: it
  weighs 0.3 (`OFF_WEEKNIGHT`), so the quiz asks about, and learns for, the
  dishes the person will actually see.
- *A prior*: the usual mood (comfort, light, healthy) and the person's goal
  (lean, build) are soft answers on kinds of plate, and a spice or cuisine
  asked for moves those features, at 0.3 of an answer. They only steer the
  picker, so the quiz sets out to confirm them; the profile is learned from
  the answers alone.

Tapping a card opens the full recipe page (`RecipeView`, as in a deck), with
the four answers floating at the bottom. The card shows time, difficulty, and
kcal and protein for the person's plate.

**Earlier: integrated variance reduction.** The next card was the one whose
answer would most reduce what the model doesn't know about the rest of the
library:
`Σ over library dishes of cov(card, dish)² / (var(card) + noise)`, measured on
a random sample of 150 dishes for speed. A card like many others, on a plate
and with contents the person hasn't said much about yet, wins. An odd dish, or
one like those already answered, doesn't. It ranks dishes about as well, but
spreads over new ground and rarely comes back to check a lead, so the summary
it leaves is less clear (Results).

Two simpler pickers were tried and dropped. Picking the card the model is
least sure about favoured dishes with many ingredients. Spending the first 10
cards spreading over plate space ("anchors") scored worse at every length (see
Results).

**Pairs (6).** Two cards side by side: *"On a normal weeknight, which one?"*,
with *This one / This one / Either / Neither*. A pair is two dishes with the
same protein (the same cuisine when possible), at least 0.2 apart in plate,
where style is least sure and can't yet tell the two plates apart. In the
simulation they're neutral against two more cards (Results). They stay in
because a comparison is an easier judgement than an absolute answer, which the
simulation can't measure. They're cheap to drop if real answers don't back
that up.

**Then:** the style summary (section 3) with its regions, editable, and the
love / never items as today.

**Retaking** keeps the earlier answers, which fade like everything else. The
picker starts from them and only asks dishes not answered before. When every
dish has been answered, it re-asks earlier ones. In a test with 26 earlier
answers, none of the next 20 cards repeated one. Earlier summary edits show
as set.

Storage (migration `20261201000001_taste_pairs.sql`, done): a pair is a
`taste_signals` row of kind `pair`. `recipe_id` holds the first dish and the
new `other_recipe_id` the second. `value` is `a` (the first), `b` (the second),
`either` or `neither`. Answering again replaces it, and a dish can be in
several pairs. Region edits are kind `style` (above).

## Results: the simulation

Code: `scripts/taste-sim.ts`. The library is exported by
`scripts/export-plates.ts`.

Simulated people have a true frequency for every library dish they can be
offered (their diet), made of:
- a true style over plates,
- true tastes on features,
- a random effect per dish (sd 0.5), which nothing can learn from other dishes.

They answer each card from it, with noise (sd 0.4), on the four answers. The
personas are mostly balanced (the main case), generous, lean fish lover
(pescatarian), vegetarian comfort, and picky (no spice, no soup), plus one
drawn at random per seed so the tuning doesn't fit the personas. The score is
Spearman ρ between the fitted and the true frequency on every dish the person
*wasn't* shown. "Learnable" compares against the truth without the per-dish
effect.

6 people per persona, learnable ρ (all personas · mostly balanced):

| Picker | 20 decisions | 32 | 48 |
| --- | --- | --- | --- |
| random | 0.53 · 0.66 | 0.59 · 0.71 | 0.63 · 0.74 |
| v1 (most varied facets) | 0.59 · 0.69 | 0.65 · 0.71 | 0.70 · 0.78 |
| **variance reduction** | 0.59 · 0.69 | **0.66 · 0.74** | 0.70 · 0.76 |
| anchors, then variance reduction | 0.58 · 0.70 | 0.62 · 0.73 | 0.67 · 0.78 |
| variance reduction + pairs | 0.59 · 0.69 | 0.66 · 0.72 | 0.70 · 0.76 |

At 32 decisions, the variance-reduction picker has tier accuracy 0.79: the
share of unshown dishes the model puts in the right tier of *not for me*, *now
and then* and *regularly*. Its error on the deck's occasional share is ±0.06.

What it says:
- **The model mattered more than the picker.** Moving from the smoother to the
  joint process gained more than any picker did. Its settings hardly matter
  around the defaults (`--tune`: the best dozen of 81 settings are within 0.01
  of each other and of the defaults).
- **Length helps, slowly.** 20 → 32 → 48 decisions gives learnable ρ 0.59 →
  0.66 → 0.70. 32 is a fair trade for about 4 minutes. Deck swipes and ratings
  keep teaching the same model afterwards.
- **The weak case is someone who wants almost everything regularly**
  (generous, vegetarian comfort: 0.45–0.58). Their answers all land on
  *regularly*, so four coarse levels can't rank those dishes, and the
  vegetarian pool is small. Ranking questions (pairs) are the natural fix. In
  the simulation, though, pairs come from the same noisy truth as the cards,
  so they can't show that benefit.
- The spec's target of ρ ≥ 0.7 at 32 decisions is met for the mostly-balanced
  and lean personas, but not on average.

**Confirm or overturn (2026-12).** `--strategies adaptive,beliefs:follow=30:fstyle=10`
adds two measures of how clear the style it leaves is: *style*, the share of
the six kinds of plate read at their true level (regularly / now and then /
rarely), and *tastes*, the share of a person's real likes and dislikes (true
effect past ±0.5) the model reads as such. 26 cards, 12 people per persona:

| Picker | ρ | top-12 | style | tastes |
| --- | --- | --- | --- | --- |
| variance reduction | 0.52 | 0.64 | 0.78 | 0.22 |
| beliefs, no follow-up | 0.49 | 0.60 | 0.84 | 0.22 |
| **beliefs, follow-up 30 / 10** | 0.52 | 0.61 | **0.84** | **0.34** |

Ranking is the same; the summary and the main likes and dislikes come out
clearer. Following up on what moved matters: without it, or measured as
variance explained (which the overall level dominates, so every card went to
plates), tastes stay at 0.22–0.28. Much stronger follow-up (60) over-focuses
and does worse. Differences under 0.02 are noise at this size.

## 5. The deck

Code: `logic/deck.ts`, tests in `logic/tests/deck.test.ts`. `deal-deck` builds
each eater's model (`styleModelFor`) and each recipe's plates (`rowPlates`).

The deck keeps its tiers: 5 very close, 5 close, 2 wildcards, the season
minimum, rotation, pantry, mood and the "sometimes" spacing. What feeds them
changes:

- **Taste** for each eater is their model's frequency for the dish, on the
  plate that suits them (as written, or without its optional lines). The
  unclamped value goes through `tanh((F − 2) / 2)`, so dishes past "a
  favourite" still rank: *now and then* is −0.46, *regularly* +0.46, *a
  favourite* +0.76. Without that, every dish the model loves tied at 4.
- **Exploration** is the model's remaining uncertainty about the dish (0..1,
  against its prior), in place of v1's evidence count.
- **Goal fit counts half** (`STYLE_FIT_FACTOR`) for an eater with a model.
  Their style has already learned how often they want heavy plates, whatever
  the reason, so full weight would count it twice. Adherence still sets the
  rest of the weight.

**Mix per deck.** The share of "now and then" dishes comes from the style
itself, not from a fixed treat slot:

- For a person, a dish is **regular** at `F ≥ 2`, **now and then** at
  `0.5 ≤ F < 2`, and **out** below 0.5.
- `nowAndThenShare` = the frequency mass of their now-and-then dishes over all
  the dishes they'd eat (out of the hard filters). In the tests, someone who
  wants rich plates at 1.2 and lean ones at 3.6 gets 1 card in 12. At 1.9 for
  rich plates it's 2 in 12.
- The deck holds `round(N × share)` of them, swapping with the weakest close
  or very-close cards in either direction. Added ones carry the existing
  "treat" badge ("A treat you'd probably love"), and wildcards count towards
  the share. This replaces the treat slot (`TREAT_*`), which is still used
  when some eater has no model.

**Households: what works for everyone.**
- Very close cards still rank on the least keen eater's taste, now taken from
  their models. A dish one person loves and the other merely tolerates loses
  to one they both like (test: two people with opposite styles get the dishes
  they both like as every very close card).
- A dish counts as *now and then* for the household on the softmin of the
  eaters' frequencies (`τ = 0.5`). The share is the *smallest* eater's, so the
  person who wants treats rarely isn't outvoted.
- **Adjustable dishes.** When some eater wants a dish clearly more without its
  optional lines (+0.5 frequency or more), the card says so with a new badge:
  "Easy to adjust: some ingredients are optional" / "Facile à adapter :
  certains ingrédients sont facultatifs".

Each person's own model still learns from their own swipes.

`scripts/taste-profile.ts <user> --deck` deals one person a deck from the
database's library, with the v1 profile and with the model. For the simulated
mostly-balanced person, the model's deck opened with the dishes it put at F
4.6 → 4.1, all lean. Its wildcard was something less certain (pork, F 2.2),
and its one treat a blanquette (rich 0.69, F 2.0).

Cost: `rowPlates` works out the dish without its optional lines on every deal
(about 300 library recipes have optional lines). Plates of the whole library
took ~150 ms locally, and each eater's fit a few ms. If that matters, the
plate without optional lines can be stored next to the classification.

## 6. What changes in code

| Where | Change |
| --- | --- |
| `plate.ts` | **done**: `plateVector`, `platesOf`, `plateDistance` |
| `style.ts` | **done**: `fitStyle` (additive GP with a learned level), `nextQuizCard`, `nextQuizPair`, `observationsFor` / `styleModelFor` (signals → model), `STYLE_REGIONS` / `styleSummary` |
| `profile.ts` | **done**: signals carry their recipe (and meal); `pair` signals read from `taste_signals`, ignored by the v1 profile |
| `deck.ts`, deal-deck | **done**: each member's model and the recipes' plates; taste on `F`, exploration on its uncertainty, half the goal fit; the now-and-then share in place of the treat slot; softmin for households; the adjustable badge |
| `TasteQuiz.tsx` | **done**: four answers, adaptive cards, pairs, undo, early stop after 20, retaking, the editable summary |
| migrations | **done**: `pair` kind and `other_recipe_id` (`20261201000001`); `style` kind with no recipe (`20261202000001`) |
| tests | **done**: plate vectors for known dishes, style/taste separation, pairs, a synthetic person recovered from 26 quiz answers on the library, deck: style decides, the now-and-then share, shared decks, adjustable dishes, half goal fit |

## 7. Beyond the plate (v2.1)

The four plate axes and the v1 features (dish, protein, sauce, starch, heat,
method, plain ingredients and tags) left most of what the catalogue knows
unused, or barely used. A cuisine counted as much as one ingredient, the
specific protein item wasn't learned at all, and there was nothing about
flavour, effort or what other people think of a dish. v2.1 adds:

| What | Feature | From |
| --- | --- | --- |
| Cuisine, with its own weight | `cuisine:thai`, `cuisine:asian` | the classification's cuisines; the plain name is then not learned again (`tasteFeatures`) |
| The protein item | `cut:chicken thigh` | `protein_items`; same rule against the plain ingredient |
| Flavour notes | `flavour:citrus`, `umami`, `warm_spice`, `smoky`… | `flavours.ts`, from the required lines (docs/recipe-classification.md) |
| Families of ingredient | `family:mushrooms`, `cheese`, `olives_capers`… | `flavours.ts` |
| Effort | `effort:quick`, `long`, `hard`, `short_list`, `long_list` | time, difficulty, required lines |
| The dish itself | `recipe:<id>` | every signal about the dish, and the deck when it scores it |
| Other households | the prior mean of `recipe:<id>` | `population.ts`, migration `population_answers` |

**Other households.** `population_answers(p_exclude)` sums every quiz answer,
rating and deck yes / "not for me" on a library dish, each relative to that
person's mean answer, leaving out people with fewer than 5 answers and the
people being dealt for. `effectsFromSums` shrinks each dish's mean
difference by 4 pseudo-answers and caps it at ±1 frequency point. It becomes
the dish's starting point (`StyleOptions.featureMean`): the person's own
answers about it take over as they come. A household's copy of a library
dish counts for the dish. deal-deck deals without it if the call fails.

**Nothing learned is shown.** The Us screen's "Your tastes" lists only what
people said themselves (diet, never and love rules, on items, groups, cuisines
or dishes). The "How you like to eat" page (Preferences › Advanced) was
removed in the Dec 2026 redesign; style edits already saved still count.

**Results.** `node scripts/taste-sim.ts --features` compares the v1 features
with the v2.1 ones. In it, each dish's own effect is partly shared (sd 0.4,
the same for everyone) and partly personal (sd 0.3), and 80 other people
answered 50 dishes each. `--extended` adds tastes only the new features name
(not keen on mushrooms, loves fresh herbs, Japanese food, salmon…) to each
persona. ρ against the true frequency on the dishes not shown (top-12 hit
rate), 4 people per persona, after the 26 quiz cards and after 60 more
answers (deck swipes and ratings, half weight):

| | Tastes v1 can name: quiz | + 60 | With v2-only tastes: quiz | + 60 |
| --- | --- | --- | --- | --- |
| v1 features | 0.55 (0.68) | 0.62 (0.74) | 0.55 (0.66) | 0.63 (0.71) |
| v2.1, no other households | 0.52 (0.65) | 0.62 (0.70) | 0.56 (0.71) | 0.66 (0.79) |
| **v2.1** | **0.57 (0.71)** | **0.66 (0.74)** | **0.56 (0.72)** | **0.66 (0.75)** |

- **The weights matter more than the features.** With the variances first
  tried (cuisine and cut 0.3, family 0.4, flavour 0.25, effort 0.2, the dish
  0.25), the new features did worse on a quiz's worth of answers (0.51): a
  dish has many of them, and 26 answers were spread too thin. About a
  quarter of that (`TASTE_VARIANCE`) gives the table above; `--variance`
  takes other values.
- **Other households help most.** They fix the cold start for what v1 could
  already learn, and help the people who answer "regularly" to nearly
  everything (generous 0.53 → 0.58 after 60 answers).
- **Without them**, at launch or with few households, v2.1 is about level
  with v1 after the quiz for tastes v1 can name (0.52 against 0.55; with 4
  people per persona, a difference of 0.03 is within the noise), and better
  for the rest.
- The truth here is made of the same kinds of features the model learns on,
  so this shows the model can use them, not that people's tastes are made of
  them. Real answers will tell.

## Open points

- v2.1 (§7): check the population effect against real answers once there are
  a few dozen households, and whether its shrinkage (4) and cap (±1) need
  tuning. `population_answers` sums everything on each deal; if that gets
  slow, keep it in a table refreshed by cron.

- The library fixture (`logic/tests/fixtures/library.json`) is a snapshot.
  Refresh it with `node scripts/export-plates.ts` after classification or
  library changes, for example after main's fresh-pasta rule (#56) and its 45
  chicken dinners (#55).
- 20 decisions before the early stop gives learnable ρ ≈ 0.59, against 0.66 at
  32. That's acceptable for people in a hurry.
- Check the simulated noise (answer sd 0.4, dish effect sd 0.5) against real
  answers once there are some: retaking the quiz on the same cards measures
  answer noise directly.
- The Us screen's summary reads the same model as the deck: quiz answers,
  swipes, ratings and meals, with the edits on top. It's shown from 5
  observations, or once any edit exists. The quiz's own summary reads only the
  quiz answers and edits, so right after a retake the two can differ a little.
- Check the regions' example dishes ("Burgers, kebabs, hearty stews") against
  where library dishes actually land.
