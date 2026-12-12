import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { CatalogEntry } from '../ingredients.ts';
import { draftRoles, type RoleLine } from '../roles.ts';

const entry = (name: string, kcal: number, protein: number, traits: string[] = [], extra: Partial<CatalogEntry> = {}) =>
  ({ name, kcal_100g: kcal, protein_100g: protein, carbs_100g: 0, fat_100g: 0, fiber_100g: 0, traits, default_aisle: 'pantry', ...extra }) as unknown as CatalogEntry;
const PASTA = entry('pasta', 371, 13, ['starch:pasta']);
const PARMESAN = entry('parmesan', 431, 38, ['protein:dairy', 'sauce:cheese@20']);
const BUTTER = entry('butter', 717, 0.9, [], { fat_100g: 81 });
const line = (id: string, catalog: CatalogEntry, g: number): RoleLine => ({ id, raw: `${g} g ${catalog.name}`, catalog, gramsPerServing: g });
const roles = (lines: RoleLine[], title: string, steps: string[] = []) =>
  Object.fromEntries(draftRoles(lines, { title, steps, starchIsDish: true }).map((d) => [d.id, d.role]));

test('pasta with butter and parmesan: the butter is the sauce, the parmesan a topping', () => {
  const r = roles([line('p', PASTA, 80), line('b', BUTTER, 20), line('c', PARMESAN, 25)], 'Pasta with butter and parmesan');
  assert.deepEqual(r, { p: 'starch', b: 'sauce', c: 'topping' });
});

test('chicken with parmesan: the chicken is the main, the cheese stays a topping', () => {
  const r = roles([line('m', entry('chicken breast', 110, 23, ['protein:poultry']), 150), line('c', PARMESAN, 10), line('o', BUTTER, 10)], 'Chicken milanese');
  assert.deepEqual(r, { m: 'main', c: 'topping', o: 'fat' });
});

test('carbonara: the only meat is the main, even cured', () => {
  const r = roles([line('p', PASTA, 100), line('g', entry('bacon', 400, 14, ['protein:pork']), 50), line('e', entry('eggs', 143, 12.6, ['protein:eggs']), 55), line('c', PARMESAN, 20)], 'Carbonara');
  assert.equal(r.g, 'main');
  assert.equal(r.c, 'topping');
});

test('fresh pasta: the egg holds the dough and follows the flour\'s starch', () => {
  const d = draftRoles([line('f', entry('flour', 364, 10), 100), line('e', entry('eggs', 143, 12.6, ['protein:eggs']), 55), line('t', entry('canned tomatoes', 32, 1, ['sauce:tomato', 'liquid']), 200)],
    { title: 'Tagliatelle', steps: ['Knead the flour and egg into a dough.'], starchIsDish: true });
  assert.equal(d[1].role, 'structure');
  assert.equal(d[2].role, 'sauce');
});

test('unsure: the role that moves the plate least, with the reason', () => {
  const peas = draftRoles([line('p', PASTA, 80), line('v', entry('frozen peas', 81, 5.4, ['protein:legumes']), 150)], { title: 'Pasta with peas', steps: [], starchIsDish: true });
  assert.equal(peas[1].role, 'veg', 'not pushed to the protein goal');
  assert.ok(peas[1].unsure);
  const gorgonzola = draftRoles([line('p', PASTA, 80), line('g', entry('blue cheese', 355, 20, ['protein:dairy', 'sauce:cheese']), 50)], { title: 'Pasta with gorgonzola', steps: [], starchIsDish: true });
  assert.equal(gorgonzola[1].role, 'sauce');
  assert.ok(gorgonzola[1].unsure);
  const onion = draftRoles([line('o', entry('onion', 40, 1.1, [], { default_aisle: 'produce' }), 75)], { title: 'Soup', steps: [], starchIsDish: true });
  assert.equal(onion[0].role, 'seasoning');
  assert.ok(onion[0].unsure);
});
