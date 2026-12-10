import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bodyIsValid, bmi, cmFromIn, DEFAULT_BUILD, dinnerLimits, isUnderweight, dailyKcal, dinnerEstimate, fieldIssue, inFromCm, kgFromLb, lbFromKg,
  referenceWeight, restingKcal, weightIssue, type Body,
} from '../macroEstimate.ts';

const man: Body = { heightCm: 175, weightKg: 70, age: 30, sex: 'male', activity: 'active', aim: 'maintain' };
const woman: Body = { heightCm: 165, weightKg: 60, age: 30, sex: 'female', activity: 'sedentary', aim: 'maintain' };

test('resting energy is Mifflin–St Jeor', () => {
  assert.equal(restingKcal(man), 1648.75);
  assert.equal(restingKcal(woman), 1320.25);
});

test('daily needs land in the published reference ranges', () => {
  // A desk job is 1.4 × resting energy, not 1.2: 1,848 kcal for this woman
  // (reference intakes for a sedentary woman of 30: about 1,800–2,000).
  assert.equal(Math.round(dailyKcal(woman).kcal), 1848);
  // An active man of 35, 180 cm, 80 kg: about 2,800–3,000.
  const active = dailyKcal({ heightCm: 180, weightKg: 80, age: 35, sex: 'male', activity: 'active', aim: 'maintain' }).kcal;
  assert.ok(active > 2800 && active < 3100, String(active));
  // A sedentary man of 70: about 2,000.
  const older = dailyKcal({ heightCm: 170, weightKg: 65, age: 70, sex: 'male', activity: 'sedentary', aim: 'maintain' }).kcal;
  assert.ok(older > 1800 && older < 2100, String(older));
});

test('maintaining: dinner is 35% of the day, rounded to the slider steps', () => {
  // 1320.25 × 1.4 × 0.35 = 647 → 650. Protein 60 × 1.2 × 0.4 = 28.8 → 30.
  // Carbs 650 × 0.55 / 4 = 89 → 90, fat 650 × 0.35 / 9 = 25.3 → 25, fibre 650 × 15 / 1000 = 9.75 → 10.
  assert.deepEqual(dinnerEstimate(woman), {
    kcal: 650, protein: 30, carbs: 90, fat: 25, fibre: 10, floored: false, capped: false, extrasKcal: 0, aim: 'maintain',
    dayKcal: 1850, dinnerShare: 0.35,
  });
});

test('losing and gaining are a share of the day, the same for every size', () => {
  for (const body of [woman, { ...man, heightCm: 190, weightKg: 100 }]) {
    const keep = dailyKcal(body).kcal;
    assert.ok(Math.abs(dailyKcal({ ...body, aim: 'lean' }).kcal / keep - 0.85) < 1e-9);
    assert.ok(Math.abs(dailyKcal({ ...body, aim: 'build' }).kcal / keep - 1.1) < 1e-9);
  }
  assert.deepEqual([dinnerEstimate({ ...woman, aim: 'lean' }).kcal, dinnerEstimate({ ...woman, aim: 'build' }).kcal], [550, 700]);
});

test('protein: 1.2 g/kg to maintain, 1.6 to lose or gain, 0.2 more for people who train', () => {
  assert.equal(dinnerEstimate({ ...woman, aim: 'lean' }).protein, 40); // 60 × 1.6 × 0.4 = 38.4
  assert.equal(dinnerEstimate(man).protein, 40); // 70 × 1.4 × 0.4 = 39.2
});

test('protein never goes over 35% of the dinner’s calories', () => {
  const bodies: Body[] = [];
  for (const sex of ['female', 'male'] as const)
    for (const weightKg of [45, 60, 80, 120])
      for (const age of [20, 45, 80])
        for (const activity of ['sedentary', 'light', 'active', 'very'] as const)
          for (const aim of ['lean', 'maintain', 'build'] as const)
            bodies.push({ sex, heightCm: 168, weightKg, age, activity, aim });
  for (const b of bodies) {
    const e = dinnerEstimate(b);
    assert.ok(e.protein * 4 <= e.kcal * 0.35 + 1e-9, JSON.stringify({ b, e }));
  }
});

test('never under resting energy or 1,200 kcal a day', () => {
  const small: Body = { heightCm: 152, weightKg: 45, age: 75, sex: 'female', activity: 'sedentary', aim: 'lean' };
  assert.ok(dailyKcal(small).floored);
  assert.equal(dailyKcal(small).kcal, 1200);
  assert.ok(dinnerEstimate(small).floored);
});

test('the size of dinner in the day scales it', () => {
  assert.deepEqual(
    [0.3, 0.35, 0.4].map((dinnerShare) => dinnerEstimate({ ...woman, dinnerShare: dinnerShare as 0.3 }).kcal),
    [550, 650, 750], // 554, 647, 739
  );
});

test('protein is counted on a reference weight above a BMI of 25', () => {
  assert.equal(referenceWeight(175, 70), 70);
  assert.ok(Math.abs(referenceWeight(175, 150) - 105.9) < 0.1);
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

// 164 cm, 49 kg, 31, sport 3–5 times a week: the profile that prompted the 1.6.
const her: Body = { heightCm: 164, weightKg: 49, age: 31, sex: 'female', activity: 'active', aim: 'maintain' };

test('training 3–5 times a week is 1.6 × resting energy', () => {
  // 1,199 resting + digestion, everyday movement and the sessions averaged over the week.
  assert.equal(Math.round(dailyKcal(her).kcal), 1918);
  assert.equal(dinnerEstimate(her).kcal, 675); // 1918 × 0.35 = 671
});

test('losing isn’t offered under a BMI of 18.5: it maintains instead', () => {
  assert.ok(Math.abs(bmi(164, 49) - 18.2) < 0.05);
  assert.ok(isUnderweight(164, 49));
  assert.ok(!isUnderweight(165, 60));
  const lean = dinnerEstimate({ ...her, aim: 'lean' });
  assert.equal(lean.aim, 'maintain');
  assert.equal(lean.kcal, dinnerEstimate(her).kcal);
  assert.equal(dinnerEstimate({ ...woman, aim: 'lean' }).aim, 'lean');
});

test('a dessert or a starter keeps 20% of dinner aside, protein stays with the main dish', () => {
  const plain = dinnerEstimate(her);
  const extras = dinnerEstimate({ ...her, extras: true });
  assert.equal(extras.kcal, 525); // 671 × 0.8 = 537
  assert.equal(extras.extrasKcal, 135); // 671 × 0.2 = 134
  assert.equal(extras.protein, plain.protein);
  assert.equal(plain.extrasKcal, 0);
});

test('carbs, fat and fibre are the EFSA / ANSES amounts for the dinner’s calories', () => {
  const bodies: Body[] = [];
  for (const sex of ['female', 'male'] as const)
    for (const weightKg of [45, 60, 80, 120])
      for (const activity of ['sedentary', 'active', 'very'] as const)
        for (const aim of ['lean', 'maintain', 'build'] as const)
          for (const extras of [false, true])
            bodies.push({ sex, heightCm: 172, weightKg, age: 40, activity, aim, extras });
  for (const b of bodies) {
    const e = dinnerEstimate(b);
    // Within half a slider step of 55% (carbs) and 35% (fat) of the calories, 15 g of fibre per 1,000 kcal.
    assert.ok(Math.abs(e.carbs - (e.kcal * 0.55) / 4) <= 2.5, JSON.stringify(e));
    assert.ok(Math.abs(e.fat - (e.kcal * 0.35) / 9) <= 2.5, JSON.stringify(e));
    assert.ok(Math.abs(e.fibre - (e.kcal * 15) / 1000) <= 0.5, JSON.stringify(e));
    assert.deepEqual([e.carbs, e.fat, e.fibre], Object.values(dinnerLimits(e.kcal)));
  }
  // A dessert or a starter: the main dish's calories set them.
  const extras = dinnerEstimate({ ...her, extras: true });
  assert.deepEqual([extras.carbs, extras.fat, extras.fibre], [70, 20, 8]); // 525 kcal
  // A standard 750 kcal dinner, the goals screen's defaults.
  assert.deepEqual(dinnerLimits(750), { carbs: 105, fat: 30, fibre: 11 });
});

test('without a sex, the constant is the mean of the two', () => {
  const unsaid = { ...woman, sex: 'unsaid' as const };
  assert.equal(restingKcal(unsaid), (restingKcal(woman) + restingKcal({ ...woman, sex: 'male' })) / 2);
  assert.deepEqual(DEFAULT_BUILD.unsaid, { heightCm: 170, weightKg: 68 });
});

test('the number questions explain what they can’t use', () => {
  assert.equal(fieldIssue('age', 34), null);
  assert.equal(fieldIssue('age', 16), 'minor');
  assert.equal(fieldIssue('age', 120), 'range');
  assert.equal(fieldIssue('heightCm', Number.NaN), 'range');
  assert.equal(weightIssue(170, 68), null);
  assert.equal(weightIssue(170, 20), 'range');
  assert.equal(weightIssue(230, 31), 'bmi'); // a BMI of 5.9
  assert.equal(weightIssue(120, 240), 'bmi'); // 166.7
  assert.equal(weightIssue(100, 60), null); // the height is the height question's problem
});
