import { test } from 'node:test';
import assert from 'node:assert/strict';
import { combineProposals } from '../groceries.ts';
import { addAmounts, convertAmount, COOK_UNITS, KNOWN_UNITS, measureKey, SHOP_UNITS, toShopAmount, unitKey } from '../units.ts';

test('the unit lists come from one table', () => {
  assert.deepEqual(SHOP_UNITS, ['piece', 'g', 'kg', 'ml', 'cl', 'l', 'pack', 'jar', 'bottle', 'can', 'bunch', 'bag', 'stalk']);
  assert.deepEqual(COOK_UNITS, ['piece', 'g', 'kg', 'ml', 'cl', 'l', 'tbsp', 'tsp', 'pinch', 'clove', 'slice', 'pack', 'can', 'bunch']);
  // Cups, ounces and pounds are only read, from imports.
  for (const u of ['cup', 'oz', 'lb'] as const) assert.ok(KNOWN_UNITS.includes(u) && !SHOP_UNITS.includes(u as never) && !COOK_UNITS.includes(u as never));
  assert.equal(unitKey(' G '), 'g');
  assert.equal(unitKey('poignée'), null);
});

test('convertAmount: within one measure only', () => {
  assert.equal(convertAmount(300, 'g', 'kg'), 0.3);
  assert.equal(convertAmount(1.5, 'l', 'cl'), 150);
  assert.equal(convertAmount(2, 'tbsp', 'ml'), 30);
  assert.equal(convertAmount(2, 'can', 'can'), 2);
  assert.equal(convertAmount(2, 'poignée', 'poignée'), 2, 'a typed unit is itself');
  assert.equal(convertAmount(100, 'g', 'ml'), null);
  assert.equal(convertAmount(2, 'piece', 'g'), null);
  assert.equal(convertAmount(1, 'can', 'jar'), null);
});

test('addAmounts: in the first one\'s unit', () => {
  assert.deepEqual(addAmounts({ quantity: 1, unit: 'kg' }, { quantity: 300, unit: 'g' }), { quantity: 1.3, unit: 'kg' });
  assert.deepEqual(addAmounts({ quantity: 2, unit: 'piece' }, { quantity: 1, unit: 'piece' }), { quantity: 3, unit: 'piece' });
  assert.deepEqual(addAmounts({ quantity: null, unit: 'g' }, { quantity: 50, unit: 'g' }), { quantity: 50, unit: 'g' });
  assert.deepEqual(addAmounts({ quantity: 50, unit: 'g' }, { quantity: null, unit: 'g' }), { quantity: 50, unit: 'g' });
  assert.equal(addAmounts({ quantity: 1, unit: 'kg' }, { quantity: 1, unit: 'piece' }), null);
  assert.equal(measureKey('kg'), measureKey('g'));
  assert.equal(measureKey('cl'), measureKey('l'));
  assert.notEqual(measureKey('g'), measureKey('ml'));
  assert.equal(measureKey('can'), 'can');
});

test('toShopAmount: recipe amounts in the list\'s units, not rounded', () => {
  // Spoons: grams, or millilitres for a liquid.
  assert.deepEqual(toShopAmount(2, 'tbsp'), { quantity: 30, unit: 'g' });
  assert.deepEqual(toShopAmount(1.5, 'tbsp', { liquid: true }), { quantity: 22.5, unit: 'ml' });
  assert.deepEqual(toShopAmount(1, 'tsp'), { quantity: 5, unit: 'g' });
  assert.deepEqual(toShopAmount(1, 'pinch'), { quantity: 0.5, unit: 'g' });
  // Cloves and slices through the weight of one; none known: as written.
  assert.deepEqual(toShopAmount(3, 'clove', { gramsPerUnit: 5 }), { quantity: 15, unit: 'g' });
  assert.deepEqual(toShopAmount(2, 'slice'), { quantity: 2, unit: 'slice' });
  // Cups by the ingredient's weight per cup, ounces by their factor.
  assert.deepEqual(toShopAmount(1, 'cup', { liquid: true }), { quantity: 240, unit: 'ml' });
  assert.deepEqual(toShopAmount(1, 'cup', { name: 'rice' }), { quantity: 185, unit: 'g' });
  assert.deepEqual(toShopAmount(3, 'oz'), { quantity: 85.05, unit: 'g' });
  // Shop units and counts stay as they are, never rounded.
  assert.deepEqual(toShopAmount(22, 'g'), { quantity: 22, unit: 'g' });
  assert.deepEqual(toShopAmount(1.25, 'KG'), { quantity: 1.25, unit: 'kg' });
  assert.deepEqual(toShopAmount(2, 'piece'), { quantity: 2, unit: 'piece' });
  assert.deepEqual(toShopAmount(2, null), { quantity: 2, unit: null });
  assert.deepEqual(toShopAmount(0.5, 'bunch'), { quantity: 0.5, unit: 'bunch' });
  assert.deepEqual(toShopAmount(2, 'poignée'), { quantity: 2, unit: 'poignée' });
  assert.deepEqual(toShopAmount(null, null), { quantity: null, unit: null });
});

test('identical ingredients add up on one line, whatever measure each recipe used', () => {
  const oil = (quantity: number, unit: string) => ({ name: 'olive oil', product_id: 'oil', aisle: 'pantry' as const, is_staple: false,
    ...toShopAmount(quantity, unit, { liquid: true }) });
  const lines = combineProposals([
    [{ ingredient: oil(2, 'tbsp'), add: true, why: 'to_buy' }],
    [{ ingredient: oil(2, 'cl'), add: true, why: 'to_buy' }],
  ], (_m, i) => i.quantity);
  assert.deepEqual(lines.map((l) => [l.quantity, l.unit, l.meals]), [[50, 'ml', [0, 1]]]);
});
