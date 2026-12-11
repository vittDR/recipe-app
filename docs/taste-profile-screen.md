# Taste profile screen: elements for design

Status: draft for design iteration. The screen comes after the taste quiz and
"Building your profile", before Done. Today it is a placeholder
(`web/src/screens/onboarding/TasteProfile.tsx`).

## Context

- The person has made **20–26 yes/no swipes**. There are no favourites
  (swipe up) and no "now and then".
- Nothing on this screen repeats onboarding:
  - not their love or never ingredients (Tastes step)
  - not the cuisines or spice level they picked (Weeknight step)
  - not their goals or nutrition (Goals step)
- Reliability figures come from a simulation: 36 simulated people with known
  tastes, on the real 1,023-dish library, answering yes/no only. They are
  optimistic, because the simulated people follow the same structure the
  model assumes. Check them on real accounts (`scripts/taste-profile.ts`)
  before launch.

## 1. Header

- **Title:** "Votre profil de goût"
- **Subtitle:** "D'après vos {N} réponses", where N is 20–26.

## 2. Kinds of plate they want regularly

Six fixed kinds (`STYLE_REGIONS` in `logic/style.ts`). Only *regularly* can be
shown as a claim (92–95% right). *Now and then* is wrong most of the time, so
never state it.

The UI has no French labels for these yet: the ones below are proposals.

| id | Proposed label | What it is |
| --- | --- | --- |
| balanced | Équilibré | protein, a starch, vegetables |
| light | Léger | salads, soups |
| hearty | Copieux et protéiné | generous, protein-led |
| carb | Féculents à l'honneur | pasta, rice, potatoes first |
| rich | Riche et crémeux | gratins, creamy sauces |
| fried | Frit et gourmand | fried, indulgent |

- **Typical result:** about 4 of the 6 come out *regularly*. Design for a
  highlighted set plus the rest neutral, not a single winner.
- **Range:** anywhere from 0 to 6 highlighted.
- **Copy:** "Ce que vous mangez volontiers : Équilibré · Léger · Copieux"

## 3. Flavour radar

- **Recommended axes (6), the notes common enough in the library to read
  well:** Umami · Herbes fraîches · Agrumes · Épicé · Épices chaudes · Acidulé
- **Optional extras (rarer, noisier):** Fumé, Sucré, Herbes de Provence,
  Noisette
- **What's reliable:** each axis points the right way about 90% of the time
  (86% at 20 swipes), but the overall shape only roughly matches (correlation
  about 0.6 per person).
- **Drawing it:** no numbers or scale, values relative to the person.
  Emphasise the top 2–3 and keep the rest faint.
- **Caption:** "Umami et herbes fraîches en tête"
- **Overlap:** the spicy axis overlaps the onboarding spice question. Keep it
  or drop it; to decide. Its reliability also drops at 20 swipes (95% → 81%).

How it's computed: for each note, the model's average predicted score for
dishes with that note minus dishes without it (not the model's per-note
weight, which stays too small to read after a quiz).

## 4. What the quiz discovered

Likes and dislikes the person didn't state in onboarding.

- **Up to 3 likes and up to 2 dislikes, at most one per kind.** Each item has
  a label, a direction and proof from their swipes.
- **Copy:** "Plutôt oui aux **currys** · 5 sur 6" and "Plutôt moins les
  **soupes** · 1 sur 4"
- **Rule:** shown only when the model sees a clear gap (≥ 0.4 frequency points
  between dishes with and without it) and the person swiped at least 3 dishes
  with that trait.

| | 26 swipes | 20 swipes |
| --- | --- | --- |
| Facts that are right | 90% | 85% |
| Facts per person | about 3 | about 3 |
| People with at least 1 fact | 86% | 86% |
| People with at least 2 facts | 72% | 72% |

About 1 fact in 10 is wrong: that's why the wording says "plutôt" and shows
the count, so a person can see where it came from.

Kinds and values:

| Kind | Values (most common first) | Right |
| --- | --- | --- |
| Dish type | pâtes, salades, mijotés, sautés, nouilles, currys, bowls, soupes, plats aux œufs, wraps, riz, sandwichs, tacos… | 84–93% |
| Ingredient family | légumineuses, fromage, oléagineux, alcool en cuisine, champignons, olives et câpres, coco, aubergine | ~100% |
| Starch | riz, pommes de terre, pâtes, nouilles, céréales, pain, pain plat, tortillas, patate douce | 92–94% |
| Sauce | à base de soja, yaourt, bouillon, tomate, pimentée, moutarde, coco | 78–88% |
| Protein (26 swipes only) | volaille, œufs, poisson, légumineuses, porc, bœuf, fruits de mer, agneau | 83% at 26, 60% at 20 |

Left out:
- Flavours: the radar already shows them.
- Cuisines, spice, and ingredients from the love / never lists: onboarding
  said them.
- Cooking method and hands-on effort: too unreliable after one quiz.

States:
- **Usually 2–4 items.**
- **Empty (about 14% of people):** hide the section, or show "On affine avec
  vos prochains swipes."
- **Partial:** only likes, or only dislikes.

## 5. 3 dishes for them

- **Which dishes:** 3 they haven't swiped, with a photo, ranked highest for
  them. 87–88% are dishes they'd truly say yes to.
- **Each card:** photo, title, time, kcal and protein for their plate (same as
  the quiz cards).
- **Optional reason line:** "Parce que vous aimez les currys", linked to an
  item in section 4. Not tested yet.
- **Tap:** opens the recipe.

## 6. Action

- **Button:** "C'est parti" (or "Suivant") → Done.
- **Editing (to decide):** the plate kinds were meant to be editable on
  Us > Préférences, but that edit screen isn't on the web today. Either add an
  edit link here or skip it.

## States to mock

| State | What changes |
| --- | --- |
| 26 swipes, full | all sections |
| 20 swipes (stopped early) | no protein in section 4, slightly fewer items |
| No discovery | section 4 hidden or replaced |
| Very open (yes to almost everything) | 5–6 plate kinds highlighted, few dislikes |
| Picky (lots of no) | 1–2 plate kinds, more dislikes |

## Not on this screen, and why

| Idea | Why not |
| --- | --- |
| Number of recipes that fit | dropped |
| Signature ingredient | repeats the love list |
| Nutrition of liked dishes | repeats the goals |
| Swipes vs onboarding ("you said mild, but…") | dropped |
| Favourites | no swipe up in the quiz |
| Household match | won't happen |
| A single favourite cuisine / protein / dish type | the model's #1 is in the true top 2 only 63–79% of the time |
| "Now and then" plate kinds | 31% right |
| Dishes we'd hold back | 69% right |
