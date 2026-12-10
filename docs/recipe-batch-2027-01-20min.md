# Recipe batch brief: 20-minute dinners

120 high-protein dinners that are on the table **20 minutes after the cook walks
into the kitchen**, for the night nobody wants to cook.

**Status: proposal, not written yet.**

## Why

Of the 914 recipes the app shows, 33 take 20 minutes or less, and 16 of those
are classic Italian pastas that were never written to the weeknight rules.
That leaves about 17 real 20-minute weeknight dinners. The median recipe takes
30 minutes. "What are we eating tonight?" is asked most often on exactly the
nights the library serves worst.

## Rules (every recipe)

The [weeknight rules](recipe-library-plan.md#weeknight-rules), tightened for speed:

- **Time:** 20 minutes or less from start to plate, honestly counted
  (chopping, boiling the kettle, resting). Aim for 15. `prep_min` at most 8.
  No marinating, no oven preheat, nothing that rests. `difficulty: "easy"`.
- **The clock dictates the protein cut:** strips, thin fillets (cod, salmon,
  trout under 2.5 cm), mince, prawns, eggs, canned or smoked fish, tofu, canned
  pulses. Nothing that needs more than 8 minutes of cooking.
- **The clock dictates the carb:** couscous, bulgur, quick noodles (egg, rice,
  udon, soba), gnocchi, pasta that cooks in 11 minutes or less, tortillas,
  pitta, sourdough or other bread, canned pulses. **No raw rice or quinoa**:
  they take the whole 20 minutes on their own (see the open questions).
- **Steps run in parallel and say so:** "while the couscous soaks…". Each step
  must still fit the clock when a reviewer times it.
- **Short:** at most 7 ingredient lines that aren't staples (salt, pepper, oil,
  dried spices) or optional garnishes. Ready-to-use vegetables are welcome:
  bagged salad, baby spinach, rocket, cherry tomatoes, grated carrot, frozen
  peas, edamame and green beans.
- **Equipment:** 1 pan, or 1 pan plus a kettle or a pot of boiling water.
  At most a quarter use the air fryer: the library already leans on it (27 %).
- **Plate:** a protein, a carb, at least 100 g of vegetables a serving (150 g
  for main-course salads), and a sauce or condiment that carries the dish.
- **Numbers:** at least 30 g of protein and 25 % of the calories from it;
  450–750 kcal a serving; 2 servings.
- **Ingredients:** only what the catalogue has and doesn't flag `exotic`.
- **No near-copies** of the library, especially the 17 existing 20-minute
  dinners (prawn pittas, tuna-chickpea pittas, bulgogi wraps…). Each condiment
  at most 3 times in the batch, never twice with the same protein and cuisine.
- **Format:** [recipe-template.md](recipe-template.md), English steps with
  French and Italian translations, `ai_generated_recipe: true`, no source.
  Tag `quick`, plus `salad`, `soup`, `wrap`, `bowl` or `stir-fry` where it fits.

## Mix

By protein. Oily fish is weighted up because the library has only about 55
recipes built on it (about 6 %):

| Protein | Recipes |
| --- | ---: |
| Chicken / turkey (strips, mince, thin escalopes) | 28 |
| Oily fish (salmon, trout, mackerel, sardines, smoked mackerel, tuna) | 20 |
| White fish (cod, hake, pollock) | 12 |
| Prawns | 12 |
| Eggs (with cottage cheese, skyr or feta to reach 30 g) | 14 |
| Tofu, smoked tofu, tempeh, soy mince, edamame | 16 |
| Lean beef or pork (steak strips, mince, tenderloin) | 10 |
| Pulses with dairy or soy (to reach 30 g) | 8 |
| **Total** | **120** |

By format (each format spread across the proteins):

| Format | Recipes |
| --- | ---: |
| Main-course salads (warm or cold, with a carb) | 22 |
| Wraps, pittas, tacos, open sandwiches | 22 |
| Bowls (couscous, bulgur, noodles) | 20 |
| Stir-fries and noodle pans | 18 |
| One-pan plates with bread or a quick carb | 18 |
| Pasta and gnocchi | 10 |
| Quick soups and broths (with a protein, not a starter) | 10 |
| **Total** | **120** |

**Cuisines:** spread across the library's groups, at most 20 % from any one
(Mediterranean, Middle Eastern, Asian, Latin American, French and European,
Indian, African).

**Seasons:** at least 15 each tagged `spring` and `autumn`, where the library
is thinnest (21 and 23 recipes today). Summer gets most of the salads; winter
gets most of the soups.

## How it is written and checked

1. A shortlist of 120 titles (protein, format, carb, cuisine, season) for
   approval before any recipe is written.
2. Written in parallel batches, each checked with
   `node scripts/build-seed-library.ts --file … --rules`. `BATCH_RULES` needs a
   20-minute variant: `maxMin: 20`, `maxLines: 7`, `kcal: [450, 750]`,
   and 150 g of vegetables for salads.
3. One reviewer reads all 120 as a cook. Can every step be done in the time
   given, in a normal kitchen, by someone tired? The reviewer also checks for
   missing lines, near-copies, condiment repeats and translations.

## Open questions

- **Rice:** add a cooked-rice item (microwave pouch) to the catalogue so rice
  bowls can be part of the batch? Rice is the library's most common carb, but
  raw rice doesn't fit 20 minutes.
- **Count:** 120 matches the December batch. Is it enough, or should the
  20-minute share of the library go higher?
