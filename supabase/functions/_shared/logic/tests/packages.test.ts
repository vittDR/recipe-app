import { test } from 'node:test';
import assert from 'node:assert/strict';
import { combineProposals, packLines, toPackages, type ListProposal, type PackInfo, type RecipeIngredientLike } from '../groceries.ts';
import type { CatalogEntry } from '../ingredients.ts';

const cream: PackInfo = { default_unit: 'jar', pack_qty: 20, pack_unit: 'cl' };
const lardons: PackInfo = { default_unit: 'g', pack_qty: 200, pack_unit: 'g' };
const eggs: PackInfo = { default_unit: 'piece', pack_qty: 6, pack_unit: 'piece' };
const potatoes: PackInfo = { default_unit: 'kg', pack_qty: 1, pack_unit: 'kg' };
const tomatoes: PackInfo = { default_unit: 'can', pack_qty: 400, pack_unit: 'g' };
const mozzarella: PackInfo = { default_unit: 'piece', pack_qty: 125, pack_unit: 'g' };
const lemon: PackInfo = { default_unit: 'piece', pack_qty: 1, pack_unit: 'piece' };
const entry = (over: Partial<CatalogEntry>): CatalogEntry => ({ name: 'x', default_aisle: 'other', is_staple: false, ...over });

test('a container product counts its packages', () => {
  assert.deepEqual(toPackages(130, 'ml', cream), { quantity: 1, unit: 'jar', needed: 130 });
  assert.deepEqual(toPackages(30, 'cl', cream), { quantity: 2, unit: 'jar', needed: 300 });
  assert.equal(toPackages(2, 'tbsp', cream)?.quantity, 1);
  assert.deepEqual(toPackages(600, 'g', tomatoes), { quantity: 2, unit: 'can', needed: 600 });
  // Already in cans: as many cans.
  assert.deepEqual(toPackages(2, 'can', tomatoes), { quantity: 2, unit: 'can', needed: null });
});

test('a product bought by weight or count shows the packages\' total', () => {
  assert.deepEqual(toPackages(140, 'g', lardons), { quantity: 200, unit: 'g', needed: 140 });
  assert.deepEqual(toPackages(300, 'g', lardons), { quantity: 400, unit: 'g', needed: 300 });
  assert.deepEqual(toPackages(3, 'piece', eggs), { quantity: 6, unit: 'piece', needed: 3 });
  assert.deepEqual(toPackages(7, null, eggs), { quantity: 12, unit: 'piece', needed: 7 });
  assert.deepEqual(toPackages(300, 'g', potatoes), { quantity: 1, unit: 'kg', needed: 300 });
  assert.deepEqual(toPackages(1.4, 'kg', potatoes), { quantity: 2, unit: 'kg', needed: 1400 });
});

test('a little over one package stays one package', () => {
  assert.equal(toPackages(210, 'g', lardons)?.quantity, 200);
  assert.equal(toPackages(230, 'g', lardons)?.quantity, 400);
});

test('pieces convert through the catalogue weight', () => {
  const l = entry({ grams_per_unit: 100 });
  assert.deepEqual(toPackages(150, 'g', lemon, l), { quantity: 2, unit: 'piece', needed: 1.5 });
  assert.equal(toPackages(150, 'g', lemon), null, 'no weight per piece: can\'t tell');
  // Mozzarella counted in balls of 125 g.
  assert.deepEqual(toPackages(200, 'g', mozzarella), { quantity: 2, unit: 'piece', needed: 200 });
  assert.equal(toPackages(1, 'piece', mozzarella, entry({ grams_per_unit: 125 }))?.quantity, 1);
});

test('no amount is one package; no package size keeps the line exact', () => {
  assert.deepEqual(toPackages(null, null, cream), { quantity: 1, unit: 'jar', needed: null });
  assert.equal(toPackages(130, 'ml', { default_unit: 'jar' }), null);
  assert.equal(toPackages(130, 'ml', null), null);
  assert.equal(toPackages(2, 'clove', lardons), null);
});

type Ing = RecipeIngredientLike & { id: string };
const ing = (name: string, quantity: number | null, unit: string | null, product_id: string | null = name): Ing =>
  ({ id: `${name}${quantity}${unit}`, name, product_id, quantity, unit, aisle: 'other', is_staple: false });
const prop = (i: Ing, add = true): ListProposal<Ing> => ({ ingredient: i, add, why: add ? 'to_buy' : 'on_list' });

test('packLines adds every meal\'s need before rounding, across units', () => {
  const combined = combineProposals([
    [prop(ing('cream', 130, 'ml')), prop(ing('lardons', 150, 'g')), prop(ing('garlic', 2, 'clove'))],
    [prop(ing('cream', 2, 'tbsp')), prop(ing('lardons', 100, 'g'), false)],
  ], (_m, i) => i.quantity);
  const packs: Record<string, PackInfo> = { cream, lardons };
  const lines = packLines(combined, (i) => (packs[i.name] ? { pack: packs[i.name] } : null));
  const byName = Object.fromEntries(lines.map((l) => [l.ingredient.name, l]));
  assert.equal(lines.length, 3);
  // 130 ml + 30 ml: one pot, not one per unit.
  assert.deepEqual([byName.cream.quantity, byName.cream.unit, byName.cream.meals], [1, 'jar', [0, 1]]);
  assert.deepEqual(byName.cream.needed, { quantity: 160, unit: 'ml' });
  assert.equal(byName.cream.key, 'cream|jar');
  // 250 g of lardons: two 200 g packs.
  assert.deepEqual([byName.lardons.quantity, byName.lardons.unit, byName.lardons.add, byName.lardons.covered], [400, 'g', true, true]);
  // No package size: as it was.
  assert.deepEqual([byName.garlic.quantity, byName.garlic.unit, byName.garlic.needed], [2, 'clove', undefined]);
});
