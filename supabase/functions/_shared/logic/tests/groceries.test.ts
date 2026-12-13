import { test } from 'node:test';
import assert from 'node:assert/strict';
import { combineProposals, groupGroceries, mergeTarget, proposeListItems, scaleQuantity, splitCart, storeKey, type GroceryItem } from '../groceries.ts';
import { gramsOf, kitchenAmount, roundQuantity, toMetric } from '../ingredients.ts';

const item = (name: string, over: Partial<GroceryItem> = {}): GroceryItem => ({
  id: name, name, quantity: null, unit: null, aisle: 'other', recipe_id: null, checked_at: null, sort_key: 0, ...over,
});

test('groups by aisle in store order, checked items last', () => {
  const g = groupGroceries([
    item('milk', { aisle: 'dairy_eggs' }),
    item('spinach', { aisle: 'produce', checked_at: '2026-01-01T00:00:00Z', sort_key: 1 }),
    item('lemon', { aisle: 'produce', sort_key: 2 }),
    item('old', { aisle: 'produce', cleared_at: '2026-01-01T00:00:00Z' }),
  ], 'aisle');
  assert.deepEqual(g.map((s) => s.key), ['produce', 'dairy_eggs']);
  assert.deepEqual(g[0].items.map((i) => i.name), ['lemon', 'spinach']);
});

test('A-Z and recipe grouping', () => {
  const az = groupGroceries([item('bread'), item('apple'), item('avocado')], 'az');
  assert.deepEqual(az.map((s) => s.key), ['A', 'B']);
  assert.deepEqual(az[0].items.map((i) => i.name), ['apple', 'avocado']);
  const byRecipe = groupGroceries([item('x'), item('y', { recipe_id: 'r1' })], 'recipe');
  assert.deepEqual(byRecipe.map((s) => s.key), ['r1', '']);
});

test('proposes what to buy', () => {
  const now = new Date('2026-01-10T12:00:00Z');
  const ings = [
    { name: 'spinach', quantity: 150, unit: 'g', aisle: 'produce' as const, is_staple: false },
    { name: 'olive oil', product_id: 'p-oil', quantity: 1, unit: 'tbsp', aisle: 'pantry' as const, is_staple: true },
    // The recipe's own flag no longer counts: only the household's staples do.
    { name: 'cumin', quantity: 1, unit: 'tsp', aisle: 'pantry' as const, is_staple: true },
    { name: 'lemon', quantity: 1, unit: 'piece', aisle: 'produce' as const, is_staple: false },
    { name: 'rice', quantity: 150, unit: 'g', aisle: 'pantry' as const, is_staple: false },
    { name: 'eggs', quantity: 2, unit: 'piece', aisle: 'dairy_eggs' as const, is_staple: false },
  ];
  const list = [
    item('lemon', { checked_at: '2026-01-08T00:00:00Z' }),
    item('rice', { checked_at: '2025-12-01T00:00:00Z' }),
    item('eggs'),
  ];
  const p = proposeListItems(ings, list, ['p-oil'], now);
  assert.deepEqual(p.map((x) => [x.ingredient.name, x.add, x.why]), [
    ['spinach', true, 'to_buy'],
    ['olive oil', false, 'staple'],
    ['cumin', true, 'to_buy'],
    ['lemon', false, 'bought_recently'],
    ['rice', true, 'to_buy'],
    ['eggs', false, 'on_list'],
  ]);
});

test('staples are products: a recipe line that is the item starts unchecked', () => {
  const ings = [
    { name: 'sel', product_id: 'p-salt', quantity: null, unit: null, aisle: 'pantry' as const, is_staple: false },
    { name: 'salt', product_id: 'p-salt', quantity: null, unit: null, aisle: 'pantry' as const, is_staple: false },
    { name: 'p-salt', quantity: null, unit: null, aisle: 'pantry' as const, is_staple: false },
  ];
  const p = proposeListItems(ings, [], ['p-salt']);
  assert.deepEqual(p.map((x) => x.why), ['staple', 'staple', 'to_buy']);
});

test('scales quantities to the pot', () => {
  assert.equal(scaleQuantity(300, 2, 2.6, 'g'), 400);
  assert.equal(scaleQuantity(1, 2, 2.6), 1.5);
  assert.equal(scaleQuantity(null, 2, 3), null);
  // Unscaled amounts stay as written.
  assert.equal(scaleQuantity(263, 2, 2, 'g'), 263);
});

test('scaled amounts round to what a cook would use', () => {
  assert.equal(roundQuantity(263, 'g'), 250);
  assert.equal(roundQuantity(390, 'g'), 400);
  assert.equal(roundQuantity(175, 'g'), 175);
  assert.equal(roundQuantity(750, 'g'), 750);
  assert.equal(roundQuantity(450, 'ml'), 450);
  assert.equal(roundQuantity(137, 'g'), 140);
  assert.equal(roundQuantity(1040, 'g'), 1000);
  assert.equal(roundQuantity(13, 'g'), 13);
  assert.equal(roundQuantity(7.3, 'g'), 7);
  assert.equal(roundQuantity(1.3, 'kg'), 1.25);
  assert.equal(roundQuantity(2.8, null), 3);
  assert.equal(roundQuantity(1.3, 'tbsp'), 1.5);
  assert.equal(roundQuantity(1.1, 'tsp'), 1);
  assert.equal(roundQuantity(0.3, 'tsp'), 0.25);
  assert.equal(roundQuantity(0.7, 'tsp'), 0.75);
  assert.equal(roundQuantity(1.7, 'pinch'), 2);
  assert.equal(roundQuantity(2.3, 'clove'), 2.5);
  assert.equal(roundQuantity(0.3, 'cup'), 0.25);
  assert.equal(roundQuantity(1.3, 'cup'), 1.25);
  assert.equal(roundQuantity(12.4, 'piece'), 12);
  // Under half a piece: a quarter, not doubled to a half.
  assert.equal(roundQuantity(0.25, 'piece'), 0.25);
  assert.equal(roundQuantity(0.125, null), 0.25);
  assert.equal(roundQuantity(0.6, 'piece'), 0.5);
  // Too small for the spoon: kept as is, for kitchenAmount to restate.
  assert.equal(roundQuantity(0.1, 'tsp'), 0.1);
  assert.equal(roundQuantity(0.3, 'tbsp'), 0.3);
});

test('a sliver of a spoon reads in teaspoons or as a pinch', () => {
  assert.deepEqual(kitchenAmount(0.1, 'tsp'), { quantity: 1, unit: 'pinch' });
  assert.deepEqual(kitchenAmount(0.3, 'tbsp'), { quantity: 1, unit: 'tsp' });
  assert.deepEqual(kitchenAmount(0.1, 'tbsp'), { quantity: 0.25, unit: 'tsp' });
  assert.deepEqual(kitchenAmount(0.03, 'tbsp'), { quantity: 1, unit: 'pinch' });
  assert.deepEqual(kitchenAmount(0.5, 'tbsp'), { quantity: 0.5, unit: 'tbsp' });
  assert.deepEqual(kitchenAmount(0.25, 'tsp'), { quantity: 0.25, unit: 'tsp' });
  assert.deepEqual(kitchenAmount(80, 'g'), { quantity: 80, unit: 'g' });
  assert.deepEqual(kitchenAmount(null, 'tsp'), { quantity: null, unit: 'tsp' });
});

test('metric, the European way', () => {
  // Under a gram (saffron) stays in tenths; a scale reads grams above that.
  assert.equal(roundQuantity(0.13, 'g'), 0.1);
  assert.equal(roundQuantity(0.3, 'g'), 0.3);
  assert.equal(roundQuantity(6.5, 'g'), 7);
  assert.equal(roundQuantity(2.4, 'g'), 2.5);
  assert.equal(roundQuantity(1.3, 'g'), 1.5);
  assert.equal(roundQuantity(26, 'cl'), 25);
  // A splash of liquid is measured with spoons.
  assert.deepEqual(kitchenAmount(10, 'ml'), { quantity: 2, unit: 'tsp' });
  assert.deepEqual(kitchenAmount(7, 'ml'), { quantity: 1.5, unit: 'tsp' });
  assert.deepEqual(kitchenAmount(0.4, 'ml'), { quantity: 1, unit: 'pinch' });
  assert.deepEqual(kitchenAmount(15, 'ml'), { quantity: 15, unit: 'ml' });
  assert.deepEqual(kitchenAmount(14, 'ml'), { quantity: 1, unit: 'tbsp' });
  assert.deepEqual(kitchenAmount(12, 'ml'), { quantity: 2.5, unit: 'tsp' });
  // Never zero, however small.
  assert.ok(roundQuantity(0.0001, 'tsp') > 0);
  // A kilo and up reads in kilos, a litre and up in litres.
  assert.deepEqual(kitchenAmount(1250, 'g'), { quantity: 1.25, unit: 'kg' });
  assert.deepEqual(kitchenAmount(1000, 'ml'), { quantity: 1, unit: 'l' });
  assert.deepEqual(kitchenAmount(950, 'g'), { quantity: 950, unit: 'g' });
  // Spoons are the same 15 ml and 5 ml in both systems: left alone.
  assert.deepEqual(kitchenAmount(2, 'tbsp'), { quantity: 2, unit: 'tbsp' });
});

test('imperial amounts read in metric', () => {
  assert.deepEqual(toMetric(8, 'oz'), { quantity: 225, unit: 'g' });
  assert.deepEqual(toMetric(1, 'lb'), { quantity: 450, unit: 'g' });
  assert.deepEqual(toMetric(2.5, 'lb'), { quantity: 1.1, unit: 'kg' });
  assert.deepEqual(toMetric(1, 'cup'), { quantity: 250, unit: 'ml' });
  assert.deepEqual(toMetric(0.5, 'cup'), { quantity: 125, unit: 'ml' });
  assert.deepEqual(toMetric(null, 'cup'), { quantity: null, unit: 'ml' });
  assert.deepEqual(toMetric(200, 'g'), { quantity: 200, unit: 'g' });
  // A quarter cup is four tablespoons' worth: it stays in millilitres.
  assert.deepEqual(kitchenAmount(0.25, 'cup'), { quantity: 60, unit: 'ml' });
  assert.deepEqual(kitchenAmount(5, 'lb'), { quantity: 2.25, unit: 'kg' });
});

test('a cup of a solid reads in grams, a cup of a liquid in millilitres', () => {
  assert.deepEqual(toMetric(1, 'cup', { name: 'flour' }), { quantity: 125, unit: 'g' });
  assert.deepEqual(toMetric(2, 'cup', { name: 'flour' }), { quantity: 250, unit: 'g' });
  assert.deepEqual(toMetric(0.5, 'cup', { name: 'sugar' }), { quantity: 100, unit: 'g' });
  assert.deepEqual(toMetric(1, 'cup', { name: 'rice' }), { quantity: 175, unit: 'g' });
  assert.deepEqual(toMetric(1, 'cup', { name: 'parmesan' }), { quantity: 100, unit: 'g' });
  assert.deepEqual(toMetric(1, 'cup', { name: 'onion' }), { quantity: 150, unit: 'g' });
  assert.deepEqual(toMetric(6, 'cup', { name: 'flour' }), { quantity: 750, unit: 'g' });
  assert.deepEqual(toMetric(10, 'cup', { name: 'flour' }), { quantity: 1.25, unit: 'kg' });
  // Liquids and anything not listed: millilitres.
  assert.deepEqual(toMetric(1, 'cup', { name: 'milk' }), { quantity: 250, unit: 'ml' });
  assert.deepEqual(toMetric(1, 'cup', { name: 'chicken stock' }), { quantity: 250, unit: 'ml' });
  assert.deepEqual(toMetric(1, 'cup'), { quantity: 250, unit: 'ml' });
  // Spoons stay spoons: a European kitchen measures them the same way.
  assert.deepEqual(toMetric(2, 'tbsp', { name: 'flour' }), { quantity: 2, unit: 'tbsp' });
  assert.deepEqual(kitchenAmount(1, 'cup', { name: 'butter' }), { quantity: 225, unit: 'g' });
});

test('macros weigh a cup by the ingredient', () => {
  assert.equal(gramsOf({ quantity: 1, unit: 'cup' }, { name: 'flour', default_aisle: 'pantry', is_staple: false }), 125);
  assert.equal(gramsOf({ quantity: 1, unit: 'cup' }, { name: 'milk', default_aisle: 'dairy_eggs', is_staple: false }), 240);
});

test('stores are sections in the household order; unknown stores fall back to the aisle', () => {
  const g = groupGroceries([
    item('framboises', { aisle: 'produce', store_id: 'picard' }),
    item('citron', { aisle: 'produce' }),
    item('pain', { aisle: 'bakery', store_id: 'gone' }),
  ], 'aisle', [storeKey('picard'), 'produce', 'bakery']);
  assert.deepEqual(g.map((s) => [s.key, s.items.map((i) => i.name)]), [
    ['store:picard', ['framboises']], ['produce', ['citron']], ['bakery', ['pain']],
  ]);
});

test('recipe ingredients match list items through their product', () => {
  const p = proposeListItems(
    [{ name: 'chicken breast', quantity: 2, unit: 'piece', aisle: 'meat_fish' as const, is_staple: false }],
    [item('blanc de poulet', { ingredient: 'chicken breast' })],
    [],
  );
  assert.equal(p[0].why, 'on_list');
});

test('A-Z folds accents and œ', () => {
  const az = groupGroceries([item('Éponges'), item('Œufs'), item('Oignon')], 'az');
  assert.deepEqual(az.map((s) => [s.key, s.items.length]), [['E', 1], ['O', 2]]);
});

test('recipe ingredients match list items by product', () => {
  const p = proposeListItems(
    [{ name: 'framboises', product_id: 'p-framboises', quantity: 125, unit: 'g', aisle: 'produce' as const, is_staple: false }],
    [item('Framboises', { product_id: 'p-framboises' })],
    [],
  );
  assert.equal(p[0].why, 'on_list');
});

test('checked items go to the cart, last checked first', () => {
  const { toBuy, cart } = splitCart([
    item('milk'),
    item('eggs', { checked_at: '2026-01-01T10:00:00Z' }),
    item('bread', { checked_at: '2026-01-01T11:00:00Z' }),
    item('old', { checked_at: '2026-01-01T09:00:00Z', cleared_at: '2026-01-01T12:00:00Z' }),
  ]);
  assert.deepEqual(toBuy.map((i) => i.name), ['milk']);
  assert.deepEqual(cart.map((i) => i.name), ['bread', 'eggs']);
});

test('a recipe line adds to the same item in a unit it adds up in, not to a ticked one', () => {
  const lines = [
    { id: 'a', product_id: 'p1', unit: 'g', checked_at: '2026-01-01T00:00:00Z' },
    { id: 'b', product_id: 'p1', unit: 'g', checked_at: null },
    { id: 'c', product_id: 'p1', unit: null, checked_at: null },
    { id: 'd', product_id: null, unit: 'g', checked_at: null },
  ];
  assert.equal(mergeTarget(lines, 'p1', 'G ')?.id, 'b');
  assert.equal(mergeTarget(lines, 'p1', null)?.id, 'c');
  // Kilos add into the grams line; millilitres or pieces don't.
  assert.equal(mergeTarget(lines, 'p1', 'kg')?.id, 'b');
  assert.equal(mergeTarget(lines, 'p1', 'ml'), undefined);
  assert.equal(mergeTarget(lines, 'p1', 'piece'), undefined);
  assert.equal(mergeTarget(lines, null, 'g'), undefined);
  // The same unit first.
  assert.equal(mergeTarget([{ id: 'x', product_id: 'p1', unit: 'g', checked_at: null }, { id: 'y', product_id: 'p1', unit: 'kg', checked_at: null }], 'p1', 'kg')?.id, 'y');
});

test('several meals: one line per product and measure, amounts added up', () => {
  const ing = (name: string, over: Record<string, unknown> = {}) =>
    ({ name, product_id: null, quantity: null, unit: null, aisle: 'produce' as const, is_staple: false, ...over });
  const wed = [
    { ingredient: ing('onion', { product_id: 'p-onion', quantity: 2 }), add: true, why: 'to_buy' as const },
    { ingredient: ing('Basil', { quantity: 10, unit: 'g' }), add: false, why: 'bought_recently' as const },
    { ingredient: ing('salt', { product_id: 'p-salt' }), add: false, why: 'staple' as const },
  ];
  const thu = [
    { ingredient: ing('red onion', { product_id: 'p-onion', quantity: 1 }), add: true, why: 'to_buy' as const },
    { ingredient: ing('basil', { quantity: 5, unit: 'G' }), add: true, why: 'to_buy' as const },
    { ingredient: ing('onion', { product_id: 'p-onion', quantity: 200, unit: 'g' }), add: true, why: 'to_buy' as const },
    { ingredient: ing('salt', { product_id: 'p-salt' }), add: false, why: 'staple' as const },
    { ingredient: ing('onion', { product_id: 'p-onion', quantity: 0.1, unit: 'kg' }), add: true, why: 'to_buy' as const },
  ];
  // Thursday's pot is twice the recipe.
  const lines = combineProposals([wed, thu], (meal, i) => (i.quantity === null ? null : i.quantity * (meal === 1 ? 2 : 1)));
  assert.deepEqual(lines.map((l) => [l.key, l.quantity, l.meals, l.add]), [
    ['p-onion|', 4, [0, 1], true],
    ['name:basil|mass', 20, [0, 1], true],
    ['p-salt|', null, [0, 1], false],
    // 400 g, and 0.2 kg in grams: one line.
    ['p-onion|mass', 600, [1], true],
  ]);
  assert.equal(lines[0].ingredient.name, 'onion');
  // Bought recently for one meal: leaving basil out says nothing about the pantry. Salt does.
  assert.deepEqual(lines.map((l) => l.covered), [false, true, false, false]);
});
