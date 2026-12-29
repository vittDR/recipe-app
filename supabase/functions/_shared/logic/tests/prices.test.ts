import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  differsFromReference, householdPrice, linePrice, ownPriceUnit, perUnitOfPack, priceFromText, priceUnitOf,
  formatPriceRange, isUsable, priceTier, listCost, packsFor, priceIndex, pricesShown, quantityIn, recipeCost,
  type CostInput, type ProductPrice,
} from '../prices.ts';

const now = new Date('2026-12-16T12:00:00Z');
const price = (over: Partial<ProductPrice> = {}): ProductPrice => ({
  product_id: 'p', market: 'fr', unit: 'kg', median: 10, pack_size: null, sample_size: 12,
  observed_to: '2026-12-01', source: 'open_prices', ...over,
});
const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ≈ ${b}`);

test('a price is usable when recent and seen often enough', () => {
  assert.ok(isUsable(price(), now));
  assert.ok(!isUsable(price({ sample_size: 2 }), now));
  assert.ok(isUsable(price({ sample_size: 1, source: 'manual' }), now));
  assert.ok(isUsable(price({ sample_size: 1, source: 'estimate' }), now));
  assert.ok(!isUsable(price({ observed_to: '2025-11-01' }), now));
  assert.ok(!isUsable(null, now));
  assert.deepEqual([...priceIndex([price(), price({ product_id: 'q', sample_size: 1 })], now).keys()], ['p']);
});

test('prices show only with a market that has usable prices', () => {
  assert.ok(pricesShown('fr', [price()], now));
  assert.ok(!pricesShown(null, [price()], now));
  assert.ok(!pricesShown('us', [price()], now));
  assert.ok(!pricesShown('fr', [price({ sample_size: 1 })], now));
  assert.ok(!pricesShown('fr', [], now));
});

test('amounts in the price unit', () => {
  const kg = price();
  close(quantityIn({ quantity: 340, unit: 'g' }, kg)!, 0.34);
  close(quantityIn({ quantity: 2, unit: 'tbsp' }, price({ unit: 'l' }), { liquid: true })!, 0.03);
  close(quantityIn({ quantity: 3, unit: null }, kg, { gramsPerUnit: 150 })!, 0.45);
  close(quantityIn({ quantity: 2, unit: 'clove' }, kg, { gramsPerUnit: 5 })!, 0.01);
  close(quantityIn({ quantity: 1, unit: 'can' }, price({ pack_size: 0.4 }))!, 0.4);
  close(quantityIn({ quantity: 300, unit: 'g' }, price({ unit: 'piece' }), { gramsPerUnit: 60 })!, 5);
  assert.equal(quantityIn({ quantity: 8, unit: 'piece' }, price({ unit: 'piece' })), 8);
  assert.equal(quantityIn({ quantity: 3, unit: 'piece' }, kg), null, 'a piece with no known weight');
  assert.equal(quantityIn({ quantity: null, unit: 'g' }, kg), null);
});

test('no price rather than a guess for a unit that doesn\'t fit', () => {
  const kg = price();
  const eggs = price({ unit: 'piece' });
  // A unit typed on the list: "2 dozen" isn't 2 eggs.
  assert.equal(quantityIn({ quantity: 2, unit: 'dozen' }, eggs, { gramsPerUnit: 60 }), null);
  assert.equal(quantityIn({ quantity: 2, unit: 'dozen' }, kg, { gramsPerUnit: 60 }), null);
  // A volume of a solid of unknown density: a litre of eggs, of something not in density.ts.
  assert.equal(quantityIn({ quantity: 1, unit: 'l' }, eggs, { name: 'eggs', gramsPerUnit: 60 }), null);
  assert.equal(quantityIn({ quantity: 500, unit: 'ml' }, kg, { name: 'mystery mix' }), null);
  // With a known density, by weight: a litre of flour is 125 g a cup, about 0.52 kg.
  close(quantityIn({ quantity: 1, unit: 'l' }, kg, { name: 'flour' })!, 1000 * 125 / 240 / 1000);
  close(quantityIn({ quantity: 1, unit: 'cup' }, kg, { name: 'flour' })!, 0.125);
  // A liquid by volume, priced by weight: a millilitre is a gram.
  close(quantityIn({ quantity: 50, unit: 'cl' }, kg, { liquid: true })!, 0.5);
  // A spoon of a solid weighs what water does.
  close(quantityIn({ quantity: 2, unit: 'tbsp' }, kg, { name: 'curry paste' })!, 0.03);
  // A bunch priced by the piece is one.
  assert.equal(quantityIn({ quantity: 2, unit: 'bunch' }, price({ unit: 'piece' })), 2);
});

test('a list line in a unit that doesn\'t fit loses its price, not the total', () => {
  const c = listCost([
    line('a'), line('b'), line('c'),
    line('eggs', { amount: { quantity: 1, unit: 'l' }, price: price({ product_id: 'eggs', unit: 'piece', median: 0.3 }), item: { name: 'eggs', gramsPerUnit: 60 } }),
  ]);
  assert.equal(c.lines[3].cost, null);
  assert.equal(c.unpriced, 1);
  assert.ok(c.shown);
});

test('rounds up to whole packs, with a little tolerance', () => {
  assert.deepEqual(packsFor(0.34, 0.2), { packs: 2, bought: 0.4 });
  assert.deepEqual(packsFor(0.21, 0.2), { packs: 1, bought: 0.2 });
  assert.deepEqual(packsFor(0.05, 0.2), { packs: 1, bought: 0.2 });
  assert.deepEqual(packsFor(0.4, 0.2), { packs: 2, bought: 0.4 });
  assert.deepEqual(packsFor(0.34, null), { packs: null, bought: 0.34 });
});

const line = (key: string, over: Partial<CostInput> = {}): CostInput => ({
  key, name: key, amount: { quantity: 340, unit: 'g' }, price: price({ product_id: key }), counts: true, ...over,
});

test('a list costs whole packs, as a range', () => {
  const c = listCost([line('cream', { price: price({ product_id: 'cream', unit: 'l', median: 5, pack_size: 0.2 }) })]);
  assert.equal(c.lines[0].packs, 2);
  close(c.total.low, 0.4 * 5 * 0.9);
  close(c.total.high, 0.4 * 5 * 1.1);
  assert.ok(c.shown);
});

test('a list total hides under 70 % of lines priced; lines that never count are left out', () => {
  const some = listCost([line('a'), line('b'), line('c', { price: null })]);
  assert.equal(some.priced, 2);
  assert.equal(some.unpriced, 1);
  assert.ok(!some.shown, '2 of 3 is under 70 %');
  const soap = listCost([line('a'), line('b'), line('c'), line('soap', { price: null, counts: false })]);
  assert.ok(soap.shown);
  assert.ok(!listCost([]).shown);
});

test('a recipe costs what it uses, per serving, only when every line that counts is priced', () => {
  const r = recipeCost([
    line('chicken', { amount: { quantity: 500, unit: 'g' }, price: price({ product_id: 'chicken', median: 12, pack_size: 0.6 }) }),
    line('salt', { price: null, counts: false }),
  ], 4)!;
  close(r.total.low, 6 * 0.9);
  close(r.perServing.high, (6 * 1.1) / 4);
  assert.equal(r.lines[0].packs, null, 'not rounded to packs');
  assert.equal(recipeCost([line('a'), line('b', { price: null })], 2), null);
  assert.equal(recipeCost([line('salt', { counts: false })], 2), null);
});

test('formats a range', () => {
  assert.equal(formatPriceRange({ low: 2.83, high: 3.41 }, 'EUR', 'en'), '€2.80–3.50');
  assert.equal(formatPriceRange({ low: 42.6, high: 51.2 }, 'EUR', 'en'), '€42–52');
  assert.equal(formatPriceRange({ low: 2.83, high: 3.41 }, 'EUR', 'fr'), '2,80–3,50 €');
  assert.equal(formatPriceRange({ low: 3, high: 3 }, 'EUR', 'en'), '€3.00');
});

test('price tiers by cost per serving', () => {
  assert.equal(priceTier({ low: 1, high: 1.4 }), 1);
  assert.equal(priceTier({ low: 3.8, high: 4.4 }), 2, 'the middle, 4.1, is past 4');
  assert.equal(priceTier({ low: 5, high: 5 }), 3);
  assert.equal(priceTier({ low: 9, high: 11 }), 4);
  assert.equal(priceTier(null), null);
});

test('a few grams of an unpriced herb do not hide a recipe\'s cost', () => {
  const chicken = line('chicken', { amount: { quantity: 500, unit: 'g' }, grams: 500 });
  const parsley = line('parsley', { amount: { quantity: 10, unit: 'g' }, price: null, grams: 10 });
  const r = recipeCost([chicken, parsley], 2)!;
  close(r.total.low, 5 * 0.9);
  const lots = line('kale', { amount: { quantity: 200, unit: 'g' }, price: null, grams: 200 });
  assert.equal(recipeCost([chicken, lots], 2), null, '100 g a serving is major');
  const unknown = line('herbs', { amount: { quantity: 1, unit: 'bunch' }, price: null });
  assert.equal(recipeCost([chicken, unknown], 2), null, 'unknown weight is major');
  assert.equal(recipeCost([parsley], 2), null, 'nothing priced');
});

// --- Your price, missing prices, price checks ---------------------------------

test('the household\'s price replaces the reference, exact, keeping the pack', () => {
  const ref = price({ unit: 'kg', median: 2, pack_size: 0.5 });
  const own = { product_id: 'p', unit: 'kg' as const, price: 3, nudge_dismissed: false };
  const p = householdPrice(ref, own)!;
  assert.equal(p.source, 'household');
  assert.equal(p.pack_size, 0.5);
  assert.equal(householdPrice(ref, null), ref);
  assert.equal(householdPrice(null, null), null);
  // No reference: still a price.
  assert.equal(householdPrice(null, own)!.median, 3);
  const cost = listCost([{ key: 'a', name: 'Carrots', amount: { quantity: 400, unit: 'g' }, price: p, counts: true }]);
  // 400 g rounds up to one 500 g pack, at exactly 3 €/kg.
  assert.deepEqual(cost.lines[0].cost, { low: 1.5, high: 1.5 });
});

test('a list counts the lines left out of its total', () => {
  const inputs: CostInput[] = [
    { key: 'a', name: 'A', amount: { quantity: 1, unit: 'kg' }, price: price(), counts: true },
    { key: 'b', name: 'B', amount: { quantity: 1, unit: 'kg' }, price: null, counts: true },
    // A price, but no amount to cost: left out too.
    { key: 'c', name: 'C', amount: { quantity: null, unit: null }, price: price(), counts: true },
    { key: 'd', name: 'Soap', amount: { quantity: 1, unit: 'piece' }, price: null, counts: false },
  ];
  const cost = listCost(inputs);
  assert.equal(cost.costed, 1);
  assert.equal(cost.left, 3);
  assert.equal(cost.unpriced, 2);
});

test('a shampoo the household priced adds to the total, never towards coverage; without a price it leaves the total incomplete', () => {
  const own = householdPrice(null, { product_id: 'shampoo', unit: 'piece', price: 3.5, nudge_dismissed: false });
  const shampoo: CostInput = { key: 's', name: 'Shampoo', amount: { quantity: 2, unit: 'bottle' }, price: own, counts: false };
  const cost = listCost([shampoo]);
  assert.deepEqual(cost.total, { low: 7, high: 7 });
  assert.equal(cost.costed, 1);
  assert.equal(cost.priced, 0);
  assert.equal(cost.left, 0);
  const without = listCost([{ ...shampoo, price: null }]);
  assert.equal(without.costed, 0);
  assert.equal(without.left, 1);
  assert.equal(without.unpriced, 0);
});

test('a new price is per the unit on the list', () => {
  assert.equal(ownPriceUnit('bottle', 'piece'), 'bottle');
  assert.equal(ownPriceUnit('pack', 'kg'), 'pack');
  assert.equal(ownPriceUnit('g', 'piece'), 'kg');
  assert.equal(ownPriceUnit('cl', 'kg'), 'l');
  assert.equal(ownPriceUnit('piece', 'kg'), 'piece');
  // None, or one typed by someone: the product's.
  assert.equal(ownPriceUnit(null, 'kg'), 'kg');
  assert.equal(ownPriceUnit('dozen', 'l'), 'l');
});

test('a price per container costs that container, whole, or by its size when known', () => {
  const own = { product_id: 'p', unit: 'bottle' as const, price: 3.5, nudge_dismissed: false };
  const alone = linePrice({ quantity: 2, unit: 'bottle' }, {}, null, own);
  const cost = (amount: CostInput['amount'], p: ProductPrice | null) => listCost([{ key: 'a', name: 'A', amount, price: p, counts: true }]).lines[0].cost;
  assert.deepEqual(cost({ quantity: 2, unit: 'bottle' }, alone), { low: 7, high: 7 });
  assert.deepEqual(cost({ quantity: 1.5, unit: 'bottle' }, alone), { low: 7, high: 7 });
  // Another container, or a volume: no guess.
  assert.equal(cost({ quantity: 1, unit: 'pack' }, alone), null);
  assert.equal(cost({ quantity: 200, unit: 'ml' }, alone), null);
  // 2 € a pack of 500 g: also costs 400 g.
  const ref = price({ unit: 'kg', median: 3, pack_size: 0.5 });
  const pack = { ...own, unit: 'pack' as const, price: 2 };
  for (const amount of [{ quantity: 1, unit: 'pack' }, { quantity: 400, unit: 'g' }]) {
    const p = linePrice(amount, {}, ref, pack)!;
    assert.equal(p.source, 'household');
    assert.deepEqual(cost(amount, p), { low: 2, high: 2 });
  }
  // Loose, no size: the reference where the household's price doesn't fit.
  const loose = price({ unit: 'kg', median: 3, pack_size: null });
  assert.equal(linePrice({ quantity: 400, unit: 'g' }, {}, loose, pack), loose);
  assert.equal(linePrice({ quantity: 1, unit: 'pack' }, {}, loose, pack)!.source, 'household');
});

test('your price differs when it is outside the range shown', () => {
  const mine = (unit: 'kg' | 'piece' | 'pack', p: number) => ({ product_id: 'p', unit, price: p, nudge_dismissed: false });
  assert.ok(!differsFromReference(mine('kg', 2.15), price({ unit: 'kg', median: 2 })));
  assert.ok(differsFromReference(mine('kg', 2.5), price({ unit: 'kg', median: 2 })));
  assert.ok(differsFromReference(mine('kg', 1.5), price({ unit: 'kg', median: 2 })));
  assert.ok(!differsFromReference(mine('piece', 9), price({ unit: 'kg', median: 2 })));
  // A pack of a known size compares too: 500 g at 1 € is 2 €/kg.
  assert.ok(!differsFromReference(mine('pack', 1), price({ unit: 'kg', median: 2, pack_size: 0.5 })));
  assert.ok(differsFromReference(mine('pack', 2), price({ unit: 'kg', median: 2, pack_size: 0.5 })));
});

test('what a household item is priced by', () => {
  assert.equal(priceUnitOf('l', 'g'), 'l');
  assert.equal(priceUnitOf(null, 'g'), 'kg');
  assert.equal(priceUnitOf(null, 'ml'), 'l');
  assert.equal(priceUnitOf(null, 'jar'), 'piece');
  assert.equal(priceUnitOf(null, null), 'piece');
});

test('a pack\'s price per kg, litre or piece', () => {
  close(perUnitOfPack(2.85, 6, '', 'piece')!, 0.475);
  close(perUnitOfPack(1.2, 500, 'g', 'kg')!, 2.4);
  close(perUnitOfPack(0.99, 50, 'cl', 'l')!, 1.98);
  assert.equal(perUnitOfPack(1.2, 500, 'g', 'piece'), null);
  assert.equal(perUnitOfPack(1.2, null, 'g', 'kg'), null);
});

test('the price on a photo', () => {
  assert.equal(priceFromText(['KIWIS VERTS x6', '2,85 €', '0,48 € / pce']), 2.85);
  assert.equal(priceFromText(['Prix au kg 4,75 €/kg', 'CAROTTES', '1€19']), 1.19);
  assert.equal(priceFromText(['Carottes vrac', '1,49 € le kg'], 'kg'), 1.49);
  assert.equal(priceFromText(['Kiwi', '0.45'], 'piece'), 0.45);
  assert.equal(priceFromText(['Code 3017620422003', 'Nutella']), null);
  // A plain number with two decimals counts when nothing is marked as money.
  assert.equal(priceFromText(['TOTAL 12.40']), 12.4);
});
