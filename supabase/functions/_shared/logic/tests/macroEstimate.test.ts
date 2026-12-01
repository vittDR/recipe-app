import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bodyIsValid, cmFromIn, dailyKcal, dinnerEstimate, inFromCm, kgFromLb, lbFromKg, referenceWeight, restingKcal, type Body,
} from '../macroEstimate.ts';

const man: Body = { heightCm: 175, weightKg: 70, age: 30, sex: 'male', activity: 'active', aim: 'maintain' };

test('resting energy is Mifflin–St Jeor; a skipped sex is the midpoint', () => {
  assert.equal(restingKcal(man), 1648.75);
  assert.equal(restingKcal({ ...man, sex: 'female' }), 1482.75);
  assert.equal(restingKcal({ ...man, sex: 'unspecified' }), 1565.75);
});

test('maintaining: calories and protein for dinner, rounded to the slider steps', () => {
  // 1648.75 × 1.5 = 2473 a day; 35% = 866 → 875. Protein 70 × 1.2 × 0.4 = 33.6 → 35.
  assert.deepEqual(dinnerEstimate(man), { kcal: 875, protein: 35, floored: false, capped: false });
});

test('the aim moves calories by a fixed amount a day, and protein per kg', () => {
  const lean = dinnerEstimate({ ...man, aim: 'lean' }); // (2473 − 500) × 0.35 = 691; 70 × 1.8 × 0.4 = 50.4
  const build = dinnerEstimate({ ...man, aim: 'build' }); // (2473 + 300) × 0.35 = 971
  assert.deepEqual([lean.kcal, lean.protein], [700, 50]);
  assert.deepEqual([build.kcal, build.protein], [975, 50]);
});

test('the size of dinner in the day scales both', () => {
  assert.deepEqual(
    [dinnerEstimate({ ...man, dinnerShare: 0.3 }).kcal, dinnerEstimate({ ...man, dinnerShare: 0.4 }).kcal],
    [750, 1000], // 742, 989
  );
  assert.equal(dinnerEstimate({ ...man, dinnerShare: 0.4 }).protein, 40); // 70 × 1.2 × 0.45 = 37.8
});

test('very active people get a little more protein', () => {
  assert.equal(dinnerEstimate({ ...man, activity: 'very' }).protein, 40); // 70 × 1.4 × 0.4 = 39.2
});

test('losing never goes under resting energy or 1,200 kcal a day', () => {
  const small: Body = { heightCm: 150, weightKg: 45, age: 70, sex: 'female', activity: 'sedentary', aim: 'lean' };
  const day = dailyKcal(small);
  assert.ok(day.floored);
  assert.equal(day.kcal, 1200);
  assert.equal(dinnerEstimate(small).kcal, 425); // 1200 × 0.35 = 420
});

test('protein is counted on a reference weight above a BMI of 25', () => {
  assert.equal(referenceWeight(175, 70), 70);
  assert.ok(Math.abs(referenceWeight(175, 150) - 105.9) < 0.1);
  assert.equal(dinnerEstimate({ ...man, weightKg: 150 }).protein, 50); // 105.9 × 1.2 × 0.4 = 50.8
});

test('values cut to a slider are flagged', () => {
  const big = dinnerEstimate({ heightCm: 230, weightKg: 250, age: 18, sex: 'male', activity: 'very', aim: 'build', dinnerShare: 0.4 });
  assert.equal(big.kcal, 2000);
  assert.ok(big.capped);
});

test('the form needs every field in range, and adults only', () => {
  assert.ok(bodyIsValid(man));
  assert.ok(!bodyIsValid({ ...man, activity: undefined }));
  assert.ok(!bodyIsValid({ ...man, heightCm: 1.78 }));
  assert.ok(!bodyIsValid({ ...man, age: 16 }));
});

test('imperial converts both ways', () => {
  assert.ok(Math.abs(cmFromIn(70) - 177.8) < 0.01);
  assert.ok(Math.abs(kgFromLb(165) - 74.84) < 0.01);
  assert.equal(inFromCm(230), 91);
  assert.equal(lbFromKg(250), 551);
});
