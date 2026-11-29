import { test } from 'node:test';
import assert from 'node:assert/strict';
import { macrosOf, plateServings, splitPot, targetsOf } from '../portions.ts';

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
  const fits = (over: Record<string, number | null>, r = recipe) => splitPot(r, [eater(over)])!.plates[0].fits;

  assert.equal(fits({}), true, 'no carbs, fat or fibre targets');
  assert.equal(fits({ dinnerCarbsG: 80 }), true, '90 g carbs is within 20% over 80');
  assert.equal(fits({ dinnerCarbsG: 70 }), false, '90 g carbs is too far over 70');
  assert.equal(fits({ dinnerCarbsG: 200 }), true, 'well under a carbs ceiling is fine');
  assert.equal(fits({ dinnerFatG: 20 }), false, '25 g fat is more than 20% over 20');
  assert.equal(fits({ dinnerFibreG: 7 }), true, '6 g fibre is within 15% of 7');
  assert.equal(fits({ dinnerFibreG: 10 }), false, '6 g fibre is short of 10');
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
  assert.deepEqual(s.plates[0].factors, { protein: 1.15, starch: 1.05, veg: 1, rest: 1 });
  assert.equal(s.plates[0].kcal, 745);
  assert.ok(s.plates[0].fits, 'no goals: always fits');
});

test('parts: a lower calorie target takes it out of the starch, not the vegetables', () => {
  // No protein goal: a standard dinner's share for 550 kcal (33 g), which the chicken already has.
  const s = splitPot(byParts, [{ userId: 'a', dinnerKcal: 550, dinnerProteinG: null }])!;
  const f = s.plates[0].factors;
  assert.equal(f.starch, 0.5);
  assert.deepEqual([f.protein, f.veg, f.rest], [1, 1, 1]);
  assert.equal(s.plates[0].kcal, 550);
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
  const f = splitPot(byParts, [{ userId: 'a', dinnerKcal: 300, dinnerProteinG: null }])!.plates[0];
  assert.equal(f.factors.starch, 0.5);
  assert.ok(!f.fits);
  const g = splitPot(byParts, [{ userId: 'a', dinnerKcal: null, dinnerProteinG: 200 }])!.plates[0];
  assert.equal(g.factors.protein, 1.5);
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
  assert.deepEqual(s.plates[0].factors, { protein: 1.75, starch: 1.6, veg: 1.5, rest: 1.5 });
  assert.equal(s.plates[0].kcal, 1130);
  assert.deepEqual(s.plates[1].factors, { protein: 0.85, starch: 0.75, veg: 1, rest: 0.75 });
  assert.equal(s.potServings, 2.25);
  assert.deepEqual(s.potFactors, { protein: 2.6, starch: 2.35, veg: 2.5, rest: 2.25 });
});

test('parts: with a calorie goal, servings are ignored', () => {
  const f = splitPot(byParts, [{ userId: 'a', dinnerKcal: 900, dinnerProteinG: null, servings: 1.5 }])!.plates[0];
  assert.equal(f.servings, 1);
  assert.deepEqual(f.factors, { protein: 1.45, starch: 1.35, veg: 1, rest: 1 });
});
