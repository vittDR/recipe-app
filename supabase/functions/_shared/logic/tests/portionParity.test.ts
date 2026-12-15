// The portion cases logic/portions.ts and the SQL (my_portion() and the
// functions under it) must agree on: supabase/tests/fixtures/portions.json.
// portion_parity_test.sql holds the SQL to the same expected numbers.
// UPDATE_PORTION_FIXTURES=1 rewrites them from portions.ts (check the diff).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import type { PlateParts } from '../classify.ts';
import { macrosOf, plainPlate, splitPot, tableGuests, tablePot, targetsOf, type PartFactors } from '../portions.ts';

type Goals = Parameters<typeof targetsOf>[1];
interface Case {
  name: string;
  recipe: {
    kcal_per_serving: number;
    protein_g_per_serving: number;
    nutrition?: { carbs_g?: number; fat_g?: number; fiber_g?: number };
    parts?: PlateParts;
  };
  eaters: Goals[];
  extra?: number;
  guests?: number;
  expected?: unknown;
}

const FILE = new URL('../../../../tests/fixtures/portions.json', import.meta.url);
const fixtures = JSON.parse(readFileSync(FILE, 'utf8')) as { about: string; cases: Case[] };

const r4 = (x: number | null) => (x == null ? null : Math.round(x * 1e4) / 1e4);
const factors = (f: PartFactors) => ({ protein: r4(f.protein), starch: r4(f.starch), veg: r4(f.veg), fat: r4(f.fat), rest: r4(f.rest) });

function run(c: Case) {
  const macros = macrosOf(c.recipe, c.recipe.nutrition ?? null, c.recipe.parts ?? null);
  const split = splitPot(macros, c.eaters.map((g, i) => targetsOf(`e${i}`, g)));
  assert.ok(split, c.name);
  const others = [];
  if ((c.extra ?? 0) > 0) others.push(plainPlate(macros, c.extra!, split.fat));
  const guests = tableGuests(c.guests);
  if (guests > 0) others.push(plainPlate(macros, guests, split.fat));
  const pot = tablePot(split, others);
  return {
    fat: split.fat,
    pot_servings: r4(pot.potServings),
    pot_factors: factors(pot.potFactors),
    plates: split.plates.map((p) => ({
      servings: r4(p.servings), factors: factors(p.factors), kcal: r4(p.kcal), protein_g: r4(p.proteinG),
      carbs_g: r4(p.carbsG), fat_g: r4(p.fatG), fibre_g: r4(p.fibreG), fits: p.fits,
    })),
  };
}

if (process.env.UPDATE_PORTION_FIXTURES) {
  for (const c of fixtures.cases) c.expected = run(c);
  writeFileSync(FILE, JSON.stringify(fixtures, null, 2) + '\n');
}

for (const c of fixtures.cases) {
  test(`portion parity: ${c.name}`, () => {
    assert.ok(c.expected, 'no expected numbers: run with UPDATE_PORTION_FIXTURES=1');
    assert.deepEqual(run(c), c.expected);
  });
}

test('portion parity: the cases cover what the SQL has to agree on', () => {
  const all = fixtures.cases.map(run);
  assert.ok(fixtures.cases.length >= 10);
  assert.ok(all.some((x) => x.fat < 1), 'a pot whose fat is cut');
  assert.ok(all.some((x) => x.plates.some((p) => !p.fits)), 'a plate that does not fit');
  assert.ok(all.some((x) => x.plates.some((p) => (p.factors.protein ?? 0) > 2)), 'protein past two servings');
  assert.ok(all.some((x) => x.plates.some((p) => (p.factors.starch ?? 1) < 0.75)), 'a side starch under the dish minimum');
  assert.ok(fixtures.cases.some((c) => (c.guests ?? 0) > 20), 'guests over the cap');
  assert.ok(fixtures.cases.some((c) => !c.recipe.nutrition && c.recipe.parts && c.eaters.some((e) => e?.dinner_carbs_g)),
    'a carbs goal held by the parts sum');
});
