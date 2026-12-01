import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bodyIsValid, dailyKcal, dinnerMacros } from '../macroEstimate.ts';

test('daily calories follow Mifflin–St Jeor times the activity factor', () => {
  // 10×70 + 6.25×175 − 5×30 + 5 = 1648.75; × 1.55
  assert.equal(Math.round(dailyKcal({ heightCm: 175, weightKg: 70, age: 30, sex: 'male', activity: 'moderate' })), 2556);
  // 10×60 + 6.25×165 − 5×30 − 161 = 1320.25; × 1.2
  assert.equal(Math.round(dailyKcal({ heightCm: 165, weightKg: 60, age: 30, sex: 'female', activity: 'sedentary' })), 1584);
});

test('dinner is a share of the day, rounded to each slider step', () => {
  const m = dinnerMacros({ heightCm: 175, weightKg: 70, age: 30, sex: 'male', activity: 'moderate' });
  assert.deepEqual(m, { kcal: 900, protein: 40, carbs: 120, fat: 30, fibre: 13 });
  // Calories add up to about the target.
  assert.ok(Math.abs(m.protein * 4 + m.carbs * 4 + m.fat * 9 - m.kcal) <= 30);
});

test('values stay within the sliders', () => {
  const big = dinnerMacros({ heightCm: 230, weightKg: 250, age: 14, sex: 'male', activity: 'athlete' });
  assert.ok(big.kcal <= 2000 && big.protein <= 150 && big.carbs <= 250 && big.fat <= 120 && big.fibre <= 50);
  const small = dinnerMacros({ heightCm: 120, weightKg: 30, age: 100, sex: 'female', activity: 'sedentary' });
  assert.ok(small.kcal >= 300 && small.protein >= 10 && small.carbs >= 5 && small.fat >= 5 && small.fibre >= 1);
});

test('the form needs every field, within range', () => {
  assert.ok(bodyIsValid({ heightCm: 175, weightKg: 70, age: 30, sex: 'male', activity: 'light' }));
  assert.ok(!bodyIsValid({ heightCm: 175, weightKg: 70, age: 30, sex: 'male' }));
  assert.ok(!bodyIsValid({ heightCm: 17.5, weightKg: 70, age: 30, sex: 'male', activity: 'light' }));
  assert.ok(!bodyIsValid({ heightCm: 175, weightKg: Number.NaN, age: 30, sex: 'female', activity: 'light' }));
});
