import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CEILING_MIN_SCORE, macrosOf, plateServings, PROTEIN_KCAL_ROOM, PROTEIN_MAX_G, splitPot, STARCH_SIDE_MIN, targetsOf, WHOLE_LIMITS, type RecipeMacros } from '../portions.ts';

test('without parts, plates are servings times the per-serving macros', () => {
  const s = splitPot({ kcalPerServing: 500, proteinGPerServing: 40 }, [
    { userId: 'a', dinnerKcal: null, dinnerProteinG: 55, servings: 1.5 },
    { userId: 'b', dinnerKcal: 500, dinnerProteinG: 30 },
  ])!;
  assert.equal(s.potServings, 2.5);
  assert.deepEqual([s.plates[0].kcal, s.plates[0].proteinG, s.plates[0].servings], [750, 60, 1.5]);
  // b eats the default 1 serving.
  assert.deepEqual([s.plates[1].kcal, s.plates[1].proteinG, s.plates[1].servings], [500, 40, 1]);
  assert.ok(s.fitsAll);
  assert.equal(s.fitScore, 1);
});

test('a calorie goal sizes the plate: servings only count without one', () => {
  assert.equal(plateServings({ dinnerKcal: 900, servings: 1.5 }), 1);
  assert.equal(plateServings({ dinnerKcal: null, servings: 1.5 }), 1.5);
  assert.equal(plateServings({ dinnerKcal: null, servings: null }), 1);
  const s = splitPot({ kcalPerServing: 500, proteinGPerServing: 40 }, [{ userId: 'a', dinnerKcal: 500, dinnerProteinG: null, servings: 2 }])!;
  assert.equal(s.plates[0].kcal, 500);
});

test('fits: calories within 20%, protein at least 85% of target', () => {
  const plate = (kcal: number, protein: number) =>
    splitPot({ kcalPerServing: kcal, proteinGPerServing: protein }, [{ userId: 'a', dinnerKcal: 800, dinnerProteinG: 50 }])!;
  assert.ok(plate(950, 80).fitsAll, 'more protein is fine');
  assert.ok(plate(650, 43).fitsAll);
  assert.ok(!plate(1000, 60).fitsAll, '+25% calories');
  assert.ok(!plate(800, 40).fitsAll, '-20% protein');
  assert.ok(plate(1000, 60).fitScore > 0 && plate(1000, 60).fitScore < 1);
});

test('no targets -> always fits', () => {
  assert.ok(splitPot({ kcalPerServing: 1200, proteinGPerServing: 5 }, [{ userId: 'a', dinnerKcal: null, dinnerProteinG: null }])!.fitsAll);
});

test('no macros -> no split', () => {
  assert.equal(splitPot({ kcalPerServing: null, proteinGPerServing: null }, [{ userId: 'a', dinnerKcal: 700, dinnerProteinG: 40 }]), null);
});

test('carbs and fat are ceilings, fibre a floor; off or unknown never count', () => {
  const recipe = { kcalPerServing: 700, proteinGPerServing: 40, carbsGPerServing: 90, fatGPerServing: 25, fibreGPerServing: 6 };
  const eater = (over: Record<string, number | null>) => ({ userId: 'a', dinnerKcal: 700, dinnerProteinG: 40, ...over });
  const fits = (over: Record<string, number | null>, r: RecipeMacros = recipe) => splitPot(r, [eater(over)])!.plates[0].fits;

  assert.equal(fits({}), true, 'no carbs, fat or fibre targets');
  assert.equal(fits({ dinnerCarbsG: 85 }), true, '90 g carbs is within 10% over 85');
  assert.equal(fits({ dinnerCarbsG: 80 }), false, '90 g carbs is more than 10% over 80');
  assert.equal(fits({ dinnerCarbsG: 200 }), true, 'well under a carbs ceiling is fine');
  assert.equal(fits({ dinnerFatG: 23 }), true, '25 g fat is within 10% over 23');
  assert.equal(fits({ dinnerFatG: 22 }), false, '25 g fat is more than 10% over 22');
  assert.equal(fits({ dinnerFibreG: 6.5 }), true, '6 g fibre is within 10% of 6.5');
  assert.equal(fits({ dinnerFibreG: 7 }), false, '6 g fibre is more than 10% short of 7');
  assert.equal(fits({ dinnerFibreG: 3 }), true, 'more fibre is fine');
  assert.equal(fits({ dinnerCarbsG: null, dinnerFatG: null, dinnerFibreG: null }), true, 'switched off');
  assert.equal(fits({ dinnerFibreG: 30 }, { kcalPerServing: 700, proteinGPerServing: 40 }), true, 'unknown fibre is not held to it');

  // Calories and protein off: only the other targets decide.
  assert.equal(fits({ dinnerKcal: null, dinnerProteinG: null, dinnerFatG: 30 }), true);
  // Servings scale every macro: 1.5 plates of 25 g fat is 37.5 g.
  assert.equal(splitPot(recipe, [{ ...eater({ dinnerKcal: null, dinnerFatG: 30 }), servings: 1.5 }])!.plates[0].fits, false);
  // The score falls as a ceiling is passed.
  const near = splitPot(recipe, [eater({ dinnerCarbsG: 80 })])!.fitScore;
  const far = splitPot(recipe, [eater({ dinnerCarbsG: 50 })])!.fitScore;
  assert.ok(near > far);
});

test('targetsOf and macrosOf read stored rows', () => {
  assert.deepEqual(targetsOf('u', { dinner_kcal: null, dinner_protein_g: 40, dinner_fibre_g: 8, servings: 1 }), {
    userId: 'u', dinnerKcal: null, dinnerProteinG: 40, dinnerCarbsG: null, dinnerFatG: null, dinnerFibreG: 8, servings: 1,
  });
  assert.deepEqual(macrosOf({ kcal_per_serving: 600, protein_g_per_serving: 30 }, { carbs_g: 70, fat_g: 20, fiber_g: 9 }), {
    parts: null, kcalPerServing: 600, proteinGPerServing: 30, carbsGPerServing: 70, fatGPerServing: 20, fibreGPerServing: 9,
  });
});

// A plate of 700 kcal and 40 g protein per serving: 200 kcal of chicken, 300 of pasta, 50 of vegetables, 150 of sauce.
const parts = {
  protein: { kcal: 200, protein_g: 30, carbs_g: 0, fat_g: 8, fiber_g: 0 },
  starch: { kcal: 300, protein_g: 8, carbs_g: 60, fat_g: 1, fiber_g: 3 },
  veg: { kcal: 50, protein_g: 2, carbs_g: 8, fat_g: 0, fiber_g: 4 },
  rest: { kcal: 150, protein_g: 0, carbs_g: 2, fat_g: 16, fiber_g: 0 },
};
const byParts = { parts, kcalPerServing: 700, proteinGPerServing: 40, carbsGPerServing: 70, fatGPerServing: 25, fibreGPerServing: 7 };

test('parts: no goals -> a standard dinner', () => {
  const s = splitPot(byParts, [{ userId: 'a', dinnerKcal: null, dinnerProteinG: null }])!;
  // 750 kcal and 45 g protein (DEFAULT_DINNER): a little more chicken, then a little more pasta.
  assert.deepEqual(s.plates[0].factors, { protein: 1.15, starch: 1.05, veg: 1, fat: 1, rest: 1 });
  assert.equal(s.plates[0].kcal, 745);
  assert.ok(s.plates[0].fits, 'no goals: always fits');
});

test('parts: a lower calorie target takes it out of the starch, and vegetables keep the plate full', () => {
  // No protein goal: a standard dinner's share for 550 kcal (33 g).
  const s = splitPot(byParts, [{ userId: 'a', dinnerKcal: 550, dinnerProteinG: null }])!;
  const f = s.plates[0].factors;
  assert.equal(f.starch, 0.75, 'the starch goes down only to three quarters of a serving');
  assert.equal(f.veg, 1.25, 'more vegetables for the starch taken off');
  assert.equal(f.rest, 1, 'the sauce is one serving');
  assert.ok(f.protein < 1 && s.plates[0].proteinG >= 33, 'then the protein, down to its target');
  assert.ok(Math.abs(s.plates[0].kcal - 550) / 550 <= 0.2);
  assert.ok(s.plates[0].fits);
});

test('parts: more protein comes from the protein, then the starch makes up the calories', () => {
  const s = splitPot(byParts, [{ userId: 'a', dinnerKcal: 900, dinnerProteinG: 50 }])!;
  const f = s.plates[0].factors;
  // 30 g of the 40 come from the chicken: 50 g needs 40/30 of it.
  assert.equal(f.protein, 1.35);
  assert.ok(f.starch > 1 && f.starch <= 1.5);
  assert.ok(Math.abs(s.plates[0].kcal - 900) < 20);
  assert.ok(s.plates[0].proteinG >= 50);
});

test('parts: each part stays within its limits, so a plate can still miss', () => {
  // Far under: the least starch, then the protein trimmed to its target, the sauce untouched.
  const f = splitPot(byParts, [{ userId: 'a', dinnerKcal: 300, dinnerProteinG: null }])!.plates[0];
  assert.equal(f.factors.starch, 0.75);
  assert.equal(f.factors.protein, 0.6);
  assert.equal(f.factors.rest, 1);
  assert.ok(!f.fits);
  const g = splitPot(byParts, [{ userId: 'a', dinnerKcal: null, dinnerProteinG: 200 }])!.plates[0];
  assert.equal(g.factors.protein, 2);
});

test('parts: over the calories, protein is trimmed only down to its target, while the plate still fits', () => {
  const p = splitPot(byParts, [{ userId: 'a', dinnerKcal: 500, dinnerProteinG: 30 }])!.plates[0];
  assert.equal(p.factors.starch, 0.75);
  assert.ok(p.factors.protein < 1);
  assert.ok(p.proteinG >= 30, `${p.proteinG} g`);
  assert.ok(p.fits);
  // At 420 kcal the target would put the plate 37% over: the protein gives way, down to its least.
  const q = splitPot(byParts, [{ userId: 'a', dinnerKcal: 420, dinnerProteinG: 30 }])!;
  assert.ok(q.yieldProtein);
  assert.equal(q.plates[0].factors.protein, 0.6);
  assert.ok(q.plates[0].proteinG < 30 && q.plates[0].kcal < 575, `${q.plates[0].proteinG} g, ${q.plates[0].kcal} kcal`);
});

test('parts: short of calories at the most starch, more protein', () => {
  const p = splitPot(byParts, [{ userId: 'a', dinnerKcal: 1400, dinnerProteinG: null }])!.plates[0];
  assert.equal(p.factors.starch, 2);
  assert.ok(p.factors.protein > 1.5);
});

// The same dish with its oil on its own (classify.ts FAT_MIN_100G).
const fatParts = {
  ...parts,
  rest: { kcal: 60, protein_g: 0, carbs_g: 2, fat_g: 6, fiber_g: 0 },
  fat: { kcal: 90, protein_g: 0, carbs_g: 0, fat_g: 10, fiber_g: 0 },
};
const withFat = { ...byParts, parts: fatParts };

test('a couple, 600 and 1000 kcal, from one pot: two plates of the same dish', () => {
  const s = splitPot(withFat, [
    { userId: 'her', dinnerKcal: 600, dinnerProteinG: 35 },
    { userId: 'him', dinnerKcal: 1000, dinnerProteinG: 60 },
  ])!;
  const [her, him] = s.plates;
  assert.ok(her.fits && him.fits, `${her.kcal} / ${him.kcal}`);
  // Hers: less rice, more vegetables, her protein; his: more of the chicken and the rice.
  assert.ok(her.factors.starch < 1 && her.factors.veg > 1 && her.proteinG >= 35);
  assert.ok(him.factors.protein > 1.5 && him.factors.starch > 1.5);
  // The sauce and the oil are one serving each: they're in the pot.
  assert.deepEqual([her.factors.rest, him.factors.rest, her.factors.fat, him.factors.fat], [1, 1, 1, 1]);
  assert.equal(s.fat, 1);
});

test('the fat is cut for the whole pot, only when that helps the table fit', () => {
  // A dish whose calories sit in its oil: hers can't reach 550 kcal without cutting it.
  const oily = { ...withFat, kcalPerServing: 850, parts: { ...fatParts, fat: { kcal: 240, protein_g: 0, carbs_g: 0, fat_g: 27, fiber_g: 0 } } };
  const s = splitPot(oily, [
    { userId: 'her', dinnerKcal: 550, dinnerProteinG: 30 },
    { userId: 'him', dinnerKcal: 1000, dinnerProteinG: 60 },
  ])!;
  assert.ok(s.fat < 1);
  assert.equal(s.plates[0].factors.fat, s.fat);
  assert.equal(s.plates[1].factors.fat, s.fat, 'the same for both');
  assert.equal(s.potFactors.fat, 2 * s.fat);
  assert.ok(s.plates[0].fits);
  // A plate that fits as written keeps all its fat.
  assert.equal(splitPot(oily, [{ userId: 'him', dinnerKcal: 1000, dinnerProteinG: 60 }])!.fat, 1);
});

test('stored parts from before fat was its own part still plan a plate', () => {
  const p = splitPot(byParts, [{ userId: 'a', dinnerKcal: 600, dinnerProteinG: null }])!.plates[0];
  assert.ok(p.fits);
  assert.equal(p.factors.fat, 1);
});

test('parts: a carbs ceiling trims the starch, fibre adds vegetables', () => {
  const c = splitPot(byParts, [{ userId: 'a', dinnerKcal: null, dinnerProteinG: null, dinnerCarbsG: 50 }])!.plates[0];
  assert.ok(c.factors.starch < 1);
  const v = splitPot(byParts, [{ userId: 'a', dinnerKcal: null, dinnerProteinG: null, dinnerFibreG: 9 }])!.plates[0];
  assert.equal(v.factors.veg, 1.5);
});

test('parts: without a calorie goal, servings are that many standard dinners; vegetables never under one serving', () => {
  const s = splitPot(byParts, [
    { userId: 'a', dinnerKcal: null, dinnerProteinG: null, servings: 1.5 },
    { userId: 'b', dinnerKcal: null, dinnerProteinG: null, servings: 0.75 },
  ])!;
  assert.deepEqual(s.plates[0].factors, { protein: 1.75, starch: 1.6, veg: 1.5, fat: 1.5, rest: 1.5 });
  assert.equal(s.plates[0].kcal, 1130);
  assert.deepEqual(s.plates[1].factors, { protein: 0.85, starch: 0.75, veg: 1, fat: 0.75, rest: 0.75 });
  assert.equal(s.potServings, 2.25);
  assert.deepEqual(s.potFactors, { protein: 2.6, starch: 2.35, veg: 2.5, fat: 2.25, rest: 2.25 });
});

test('parts: with a calorie goal, servings are ignored', () => {
  const f = splitPot(byParts, [{ userId: 'a', dinnerKcal: 900, dinnerProteinG: null, servings: 1.5 }])!.plates[0];
  assert.equal(f.servings, 1);
  assert.deepEqual(f.factors, { protein: 1.45, starch: 1.35, veg: 1, fat: 1, rest: 1 });
});

test('plates carry their carbs, fat and fibre, part by part', () => {
  const s = splitPot(byParts, [{ userId: 'a', dinnerKcal: null, dinnerProteinG: null }])!;
  const p = s.plates[0];
  // protein 1.15, starch 1.05, veg 1, rest 1 (the standard dinner above).
  const near = (a: number | null, b: number) => assert.ok(a != null && Math.abs(a - b) < 1e-9, `${a} vs ${b}`);
  near(p.carbsG, 60 * 1.05 + 8 + 2);
  near(p.fatG, 8 * 1.15 + 1.05 + 16);
  near(p.fibreG, 3 * 1.05 + 4);
  // Unknown per-serving values stay unknown.
  const plain = splitPot({ kcalPerServing: 500, proteinGPerServing: 40 }, [{ userId: 'a', dinnerKcal: 500, dinnerProteinG: null }])!;
  assert.deepEqual([plain.plates[0].carbsG, plain.plates[0].fatG, plain.plates[0].fibreG], [null, null, null]);
});

test('macrosOf: without a classification, carbs, fat and fibre are summed over the parts', () => {
  const m = macrosOf({ kcal_per_serving: 700, protein_g_per_serving: 40 }, null, parts);
  assert.deepEqual([m.carbsGPerServing, m.fatGPerServing, m.fibreGPerServing], [70, 25, 7]);
  assert.equal(macrosOf({ kcal_per_serving: 700, protein_g_per_serving: 40 }, null, null).carbsGPerServing, null);
});

// A carbonara's serving: 80 g of spaghetti; guanciale and egg yolks (12 g of
// protein in 450 kcal, 11% of it from protein); the pecorino in the sauce.
const carbonara = {
  parts: {
    starch: { kcal: 285, protein_g: 10, carbs_g: 57, fat_g: 1, fiber_g: 2 },
    protein: { kcal: 450, protein_g: 12, carbs_g: 0, fat_g: 44, fiber_g: 0 },
    rest: { kcal: 97, protein_g: 7, carbs_g: 0, fat_g: 7, fiber_g: 0 },
  },
  kcalPerServing: 832, proteinGPerServing: 29,
};

test('parts: a fatty protein is not raised for the protein target, nor the pasta cut to make room for it', () => {
  const p = splitPot(carbonara, [{ userId: 'a', dinnerKcal: 750, dinnerProteinG: 45 }])!.plates[0];
  assert.equal(p.factors.protein, 1, 'the guanciale and eggs as written');
  assert.equal(p.factors.starch, 0.75, 'the pasta kept at three quarters at least');
  assert.ok(p.proteinG < 45 * (1 - 0.15));
  assert.ok(!p.fits, 'short of protein: not proposed');
  // A lean protein is still raised to the target.
  assert.ok(splitPot(byParts, [{ userId: 'a', dinnerKcal: 750, dinnerProteinG: 50 }])!.plates[0].factors.protein > 1);
});

test('parts: the starch keeps three quarters where it is the dish, a quarter where it is served alongside', () => {
  // A light eater at 450 kcal: the starch is what goes first.
  const light = { userId: 'a', dinnerKcal: 450, dinnerProteinG: 30 };
  const asDish = splitPot({ ...byParts, parts: { ...parts, starch_is_dish: true } }, [light])!.plates[0];
  const alongside = splitPot({ ...byParts, parts: { ...parts, starch_is_dish: false } }, [light])!.plates[0];
  assert.equal(asDish.factors.starch, 0.75, 'the pasta stays');
  assert.equal(alongside.factors.starch, STARCH_SIDE_MIN, 'the rice can go');
  assert.ok(alongside.kcal < asDish.kcal);
  assert.ok(Math.abs(alongside.kcalGap) <= 0.2 && alongside.fits, `${alongside.kcal} kcal`);
  // Parts from before the flag: the dish, as before.
  assert.equal(splitPot(byParts, [light])!.plates[0].factors.starch, 0.75);
});

test('parts: the protein goes up to 400 g as bought where 2 servings would be less', () => {
  // 150 g of chicken a serving; a lifter at 1,100 kcal and 100 g of protein.
  const lifter = { userId: 'b', dinnerKcal: 1100, dinnerProteinG: 100 };
  const weighed = { ...byParts, parts: { ...parts, protein: { ...parts.protein, grams: 150 } } };
  const p = splitPot(weighed, [lifter])!.plates[0];
  assert.ok(p.factors.protein > 2, `${p.factors.protein} servings`);
  assert.ok(p.factors.protein * 150 <= PROTEIN_MAX_G, `${p.factors.protein * 150} g`);
  assert.ok(p.proteinG > splitPot(byParts, [lifter])!.plates[0].proteinG, 'more than at 2 servings');
  // Unknown weight: 2 servings, as before.
  assert.equal(splitPot(byParts, [lifter])!.plates[0].factors.protein, 2);
  // A heavy serving (beans, mussels in their shells) keeps its 2 servings: nobody gets less than before.
  const heavy = { ...byParts, parts: { ...parts, protein: { ...parts.protein, grams: 300 } } };
  assert.equal(splitPot(heavy, [lifter])!.plates[0].factors.protein, 2);
});

test('parts: a protein with dairy in it keeps its 2 servings: grated cheese is a topping', () => {
  // Pasta with butter and parmesan: 80 g pasta, 20 g butter, 25 g parmesan a serving, for 975 kcal and 55 g protein.
  const cacio = {
    kcalPerServing: 548, proteinGPerServing: 20,
    parts: {
      protein: { kcal: 107.8, protein_g: 9.5, carbs_g: 0.8, fat_g: 7, fiber_g: 0, grams: 25, dairy_g: 25 },
      starch: { kcal: 296.8, protein_g: 10.4, carbs_g: 60, fat_g: 1.2, fiber_g: 2.4, grams: 80 },
      veg: { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: 0, grams: 0 },
      fat: { kcal: 143.4, protein_g: 0.2, carbs_g: 0, fat_g: 16.2, fiber_g: 0, grams: 20 },
      rest: { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: 0, grams: 0 },
      starch_is_dish: true,
    },
  };
  const eater = { userId: 'a', dinnerKcal: 975, dinnerProteinG: 55 };
  const p = splitPot(cacio, [eater])!.plates[0];
  assert.equal(p.factors.protein, 2, '50 g of parmesan, not 120 g');
  assert.equal(p.fits, false, 'too little protein for this goal: not proposed');
  // The same part without the dairy flag (parts stored before it): the 400 g allowance, as before.
  const { dairy_g: _, ...protein } = cacio.parts.protein;
  assert.ok(splitPot({ ...cacio, parts: { ...cacio.parts, protein } }, [eater])!.plates[0].factors.protein > 4);
});

test('a rich dish keeps half its score: over carbs or fat costs less than missing the calories', () => {
  // A plate on its calories and protein, with twice the fat goal and twice the carbs goal.
  const rich = (goal: { dinnerFatG?: number; dinnerCarbsG?: number }) => splitPot(
    { kcalPerServing: 800, proteinGPerServing: 45, carbsGPerServing: 60, fatGPerServing: 50 },
    [{ userId: 'a', dinnerKcal: 800, dinnerProteinG: 45, ...goal }],
  )!;
  for (const goal of [{ dinnerFatG: 25 }, { dinnerCarbsG: 30 }]) {
    const s = rich(goal);
    assert.equal(s.fitsAll, false, "still doesn't fit");
    assert.equal(s.fitScore, CEILING_MIN_SCORE);
  }
  // Calories as far off still cost everything.
  assert.equal(splitPot({ kcalPerServing: 1600, proteinGPerServing: 90 }, [{ userId: 'a', dinnerKcal: 800, dinnerProteinG: 45 }])!.fitScore, 0);
});

test("the pot's fat is still cut when it brings plates near their fat goals", () => {
  const parts = {
    protein: { kcal: 200, protein_g: 28, carbs_g: 0, fat_g: 9, fiber_g: 0, grams: 140 },
    starch: { kcal: 240, protein_g: 5, carbs_g: 50, fat_g: 1, fiber_g: 3, grams: 250 },
    veg: { kcal: 50, protein_g: 2, carbs_g: 8, fat_g: 0.4, fiber_g: 4, grams: 180 },
    fat: { kcal: 240, protein_g: 0, carbs_g: 0, fat_g: 27, fiber_g: 0, grams: 27 },
    rest: { kcal: 30, protein_g: 0, carbs_g: 4, fat_g: 1, fiber_g: 1, grams: 40 },
    starch_is_dish: false,
  };
  const s = splitPot(macrosOf({ kcal_per_serving: 760, protein_g_per_serving: 34 }, null, parts), [
    { userId: 'a', dinnerKcal: 650, dinnerProteinG: 40, dinnerFatG: 22 },
    { userId: 'b', dinnerKcal: 600, dinnerProteinG: null, dinnerFatG: 20 },
  ])!;
  assert.equal(s.fat, 0.5);
});

test('a dish made as one unit: one share of all of it per plate, sized to the calories', () => {
  const quiche = macrosOf({ kcal_per_serving: 600, protein_g_per_serving: 30 }, null, { ...parts, whole: true });
  assert.equal(quiche.parts, null);
  assert.equal(quiche.whole, true);
  const s = splitPot(quiche, [
    { userId: 'a', dinnerKcal: 900, dinnerProteinG: 60 },
    { userId: 'b', dinnerKcal: 450, dinnerProteinG: 30 },
    { userId: 'c', dinnerKcal: 2000, dinnerProteinG: 90 },
  ])!;
  // Every part of a plate the same, and the servings with it: 1.5, 0.75, and at most 2.
  assert.deepEqual(s.plates.map((p) => p.factors), [1.5, 0.75, WHOLE_LIMITS[1]].map((f) => ({ protein: f, starch: f, veg: f, fat: f, rest: f })));
  assert.deepEqual(s.plates.map((p) => [p.servings, p.kcal, p.proteinG]), [[1.5, 900, 45], [0.75, 450, 22.5], [2, 1200, 60]]);
  // Its fat is in it: never cut in the pot.
  assert.equal(s.fat, 1);
  assert.equal(s.potServings, 4.25);
});

test('the vegetables that fill a lighter plate stop at the carbs once the starch is at its least', () => {
  // Steak, rice served alongside, and black beans as the vegetables: beans carry carbs.
  const steak: RecipeMacros = {
    parts: {
      protein: { kcal: 248, protein_g: 32, carbs_g: 0, fat_g: 10.5, fiber_g: 0, grams: 150 },
      starch: { kcal: 180, protein_g: 3.5, carbs_g: 39.5, fat_g: 0.3, fiber_g: 0.7, grams: 50 },
      veg: { kcal: 158, protein_g: 10.7, carbs_g: 28.8, fat_g: 0.6, fiber_g: 10.4, grams: 120 },
      fat: { kcal: 60, protein_g: 0, carbs_g: 0, fat_g: 6.8, fiber_g: 0, grams: 7 },
      rest: { kcal: 85, protein_g: 3.5, carbs_g: 18, fat_g: 0.6, fiber_g: 4, grams: 230 },
      starch_is_dish: false,
    },
    kcalPerServing: 731, proteinGPerServing: 49.7, carbsGPerServing: 86.3, fatGPerServing: 18.8, fibreGPerServing: 15.1,
  };
  const [p] = splitPot(steak, [{ userId: 'l', dinnerKcal: 550, dinnerProteinG: 40, dinnerCarbsG: 60, dinnerFibreG: 15 }])!.plates;
  assert.equal(p.factors.starch, STARCH_SIDE_MIN);
  assert.ok(p.carbsG! <= 60 + 1e-6, `carbs ${p.carbsG}`);
  assert.ok(p.factors.veg >= 1, 'never under a full serving of vegetables');
  assert.ok(p.fits);
});

test('a protein that cannot reach its target within the calories gives way: beans in their sauce', () => {
  // Chickpeas with their curry sauce (it follows them), rice alongside: 15 g of protein for 320 kcal.
  const curry: RecipeMacros = {
    parts: {
      protein: { kcal: 322, protein_g: 15, carbs_g: 56, fat_g: 6, fiber_g: 16, grams: 450 },
      starch: { kcal: 270, protein_g: 5, carbs_g: 59, fat_g: 0.5, fiber_g: 1, grams: 75 },
      veg: { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: 0, grams: 0 },
      fat: { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: 0, grams: 0 },
      rest: { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: 0, grams: 0 },
      starch_is_dish: false,
      protein_own: { kcal: 167, protein_g: 8.4 },
    },
    kcalPerServing: 592, proteinGPerServing: 20,
  };
  // 34 g of protein takes 2 servings of curry, 710 kcal for a 550 kcal goal: 29% over. Less
  // curry, within the calories, scores better.
  const s = splitPot(curry, [{ userId: 'l', dinnerKcal: 550, dinnerProteinG: 34 }])!;
  const [p] = s.plates;
  assert.ok(s.yieldProtein);
  assert.ok(p.kcal <= 550 * (1 + PROTEIN_KCAL_ROOM) + 1e-6 && p.kcal > 600, `${p.kcal} kcal: as much protein as the room allows`);
  // At 40 g the protein misses either way: the protein stays (the better score).
  assert.ok(!splitPot(curry, [{ userId: 'l', dinnerKcal: 550, dinnerProteinG: 40 }])!.yieldProtein);
  // Where the target is in reach, it still holds.
  const [q] = splitPot(curry, [{ userId: 'l', dinnerKcal: 550, dinnerProteinG: 20 }])!.plates;
  assert.ok(q.fits, `${q.proteinG} g, ${q.kcal} kcal`);
});

test('the protein grows by its weight with what follows it: chickpeas stop at 2 servings with their sauce', () => {
  const lifter = { userId: 'b', dinnerKcal: 1400, dinnerProteinG: 120 };
  const stew: RecipeMacros = {
    parts: {
      protein: { kcal: 320, protein_g: 30, carbs_g: 10, fat_g: 15, fiber_g: 3, grams: 350 },
      starch: { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: 0, grams: 0 },
      veg: { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: 0, grams: 0 },
      fat: { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: 0, grams: 0 },
      rest: { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: 0, grams: 0 },
      protein_own: { kcal: 250, protein_g: 29 },
    },
    kcalPerServing: 320, proteinGPerServing: 30,
  };
  assert.equal(splitPot(stew, [lifter])!.plates[0].factors.protein, 2);
});
