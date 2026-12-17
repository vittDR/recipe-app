import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  amountIn, convertMeasure, fractionText, measuresIn, renderMeasures, shopAmountIn, stepIngredients, toCelsius, toFahrenheit, tokeniseMeasures,
  untokenise, usKitchenAmount, usShopAmount, type MeasureFormat,
} from '../measures.ts';
import { detectRegion, measureSystemOf, regionalAllergens } from '../region.ts';
import { forRegion, listedIn, packSizeColumns, unitsFor, unitsInRegion, type ProductRegion } from '../products.ts';
import { addAmounts, measureKey, shopUnitsFor } from '../units.ts';
import { toMetric } from '../ingredients.ts';

const fmt = (system: 'metric' | 'us'): MeasureFormat => ({
  system,
  number: (n) => (system === 'us' ? fractionText(n) ?? String(n) : String(n)),
  unitLabel: (u, q) => (u === 'cup' && q > 1 ? 'cups' : u === 'floz' ? 'fl oz' : u),
});

test('detectRegion: the time zone first, then the language tag', () => {
  assert.equal(detectRegion('America/Chicago'), 'us');
  assert.equal(detectRegion('America/Indiana/Indianapolis'), 'us');
  assert.equal(detectRegion('Pacific/Honolulu'), 'us');
  assert.equal(detectRegion('Europe/Paris', ['en-US']), 'eu', 'a European in an en-US browser');
  assert.equal(detectRegion('America/Toronto'), 'eu', 'Canada measures metric');
  assert.equal(detectRegion('America/Mexico_City'), 'eu');
  assert.equal(detectRegion(null, ['en-US']), 'us');
  assert.equal(detectRegion(undefined, ['fr-FR']), 'eu');
  assert.equal(detectRegion(undefined, []), 'eu');
  assert.equal(measureSystemOf('us'), 'us');
  assert.equal(measureSystemOf(null), 'metric');
});

test('US units: the list writes in ounces, pounds, fluid ounces, quarts and gallons, and they add up with grams', () => {
  assert.deepEqual(shopUnitsFor('us'), ['piece', 'pack', 'jar', 'bottle', 'can', 'bunch', 'bag', 'stalk', 'oz', 'lb', 'floz', 'qt', 'gal']);
  assert.equal(measureKey('lb'), measureKey('g'));
  assert.equal(measureKey('floz'), measureKey('ml'));
  assert.deepEqual(addAmounts({ quantity: 1, unit: 'lb' }, { quantity: 8, unit: 'oz' }), { quantity: 1.5, unit: 'lb' });
  // Fluid ounces, quarts and gallons from an import read as millilitres.
  assert.deepEqual(toMetric(2, 'qt'), { quantity: 2, unit: 'l' });
  assert.deepEqual(toMetric(8, 'floz'), { quantity: 250, unit: 'ml' });
});

test('usKitchenAmount: cups for what a US cook measures by the cup, ounces and pounds for the rest', () => {
  assert.deepEqual(usKitchenAmount(125, 'g', 'flour'), { quantity: 1, unit: 'cup' });
  assert.deepEqual(usKitchenAmount(140, 'g', 'rice'), { quantity: 0.75, unit: 'cup' });
  assert.deepEqual(usKitchenAmount(30, 'g', 'parmesan'), { quantity: 0.3333, unit: 'cup' });
  assert.deepEqual(usKitchenAmount(450, 'g', 'chicken thigh'), { quantity: 1, unit: 'lb' });
  assert.deepEqual(usKitchenAmount(500, 'g', 'pasta'), { quantity: 1, unit: 'lb' }, 'pasta by weight');
  assert.deepEqual(usKitchenAmount(1.2, 'kg', 'potato'), { quantity: 2.5, unit: 'lb' });
  assert.deepEqual(usKitchenAmount(200, 'g', 'cherry tomatoes'), { quantity: 7, unit: 'oz' });
  // Butter in tablespoons, cups from a stick and a half up.
  assert.deepEqual(usKitchenAmount(60, 'g', 'butter'), { quantity: 4, unit: 'tbsp' });
  assert.deepEqual(usKitchenAmount(10, 'g', 'butter'), { quantity: 2, unit: 'tsp' });
  assert.deepEqual(usKitchenAmount(227, 'g', 'butter'), { quantity: 1, unit: 'cup' });
  // Liquids: spoons under a quarter cup, cups up to a quart.
  assert.deepEqual(usKitchenAmount(200, 'ml'), { quantity: 0.75, unit: 'cup' });
  assert.deepEqual(usKitchenAmount(30, 'ml'), { quantity: 2, unit: 'tbsp' });
  assert.deepEqual(usKitchenAmount(1, 'l'), { quantity: 1, unit: 'qt' });
  // Under half an ounce, no kitchen scale reads it: spoons, by the ingredient's density.
  assert.deepEqual(usKitchenAmount(10, 'g', 'ginger'), { quantity: 1.5, unit: 'tbsp' });
  assert.deepEqual(usKitchenAmount(5, 'g', 'ginger'), { quantity: 2.5, unit: 'tsp' });
  assert.deepEqual(usKitchenAmount(8, 'g', 'fresh mint'), { quantity: 2.5, unit: 'tbsp' });
  assert.deepEqual(usKitchenAmount(2, 'g', 'thyme'), { quantity: 2, unit: 'tsp' });
  assert.deepEqual(usKitchenAmount(6, 'g', 'salt'), { quantity: 1, unit: 'tsp' });
  assert.deepEqual(usKitchenAmount(10, 'g', 'onion'), { quantity: 1, unit: 'tbsp' }, 'small, so spoons, though onions go by weight');
  assert.deepEqual(usKitchenAmount(150, 'g', 'onion'), { quantity: 5, unit: 'oz' });
  // No density known: ¼ oz steps, then teaspoons of something ground.
  assert.deepEqual(usKitchenAmount(10, 'g', 'wood ear mushrooms'), { quantity: 0.25, unit: 'oz' });
  assert.deepEqual(usKitchenAmount(2, 'g', 'mystery spice'), { quantity: 0.75, unit: 'tsp' });
  assert.deepEqual(usKitchenAmount(0.2, 'g'), { quantity: 1, unit: 'pinch' });
  // Spoons, pieces, cloves, cans and typed units as they are.
  for (const [q, u] of [[2, 'tbsp'], [1, 'pinch'], [2, 'piece'], [3, 'clove'], [1, 'can'], [2, 'poignée']] as const) {
    assert.deepEqual(usKitchenAmount(q, u, 'x'), { quantity: q, unit: u });
  }
  assert.deepEqual(usKitchenAmount(null, 'g'), { quantity: null, unit: 'g' });
});

test('amountIn: as typed in the reader\'s own system, converted for the other', () => {
  // US typed, US reader: untouched.
  for (const [q, u, n] of [[1.5, 'cup', 'flour'], [1 / 3, 'cup', 'sugar'], [8, 'oz', 'cheddar'], [0.75, 'lb', 'ground beef'], [4, 'tbsp', 'butter'], [0.25, 'tsp', 'salt'], [12, 'floz', 'milk'], [2, 'pinch', 'salt']] as const) {
    assert.deepEqual(amountIn('us', q, u, n), { quantity: q, unit: u }, `${q} ${u} ${n}`);
  }
  // Metric typed, metric reader: untouched.
  for (const [q, u] of [[263, 'g'], [125, 'ml'], [1.5, 'tbsp'], [2, 'piece']] as const) {
    assert.deepEqual(amountIn('metric', q, u, 'flour'), { quantity: q, unit: u });
  }
  // Across: converted for the reader.
  assert.deepEqual(amountIn('metric', 1.5, 'cup', 'flour'), { quantity: 200, unit: 'g' });
  assert.deepEqual(amountIn('metric', 8, 'oz', 'cheddar'), { quantity: 225, unit: 'g' });
  assert.deepEqual(amountIn('metric', 1, 'cup', 'milk'), { quantity: 250, unit: 'ml' });
  assert.deepEqual(amountIn('us', 125, 'g', 'flour'), { quantity: 1, unit: 'cup' });
  assert.deepEqual(amountIn('us', 450, 'g', 'chicken thigh'), { quantity: 1, unit: 'lb' });
  // A scaled US amount that no longer reads well: the nearest measure.
  assert.deepEqual(amountIn('us', 1.4, 'cup', 'flour'), { quantity: 1.3333, unit: 'cup' });
  assert.deepEqual(amountIn('us', 0.2, 'tbsp'), { quantity: 0.625, unit: 'tsp' });
  assert.deepEqual(amountIn('us', 0.1, 'cup', 'milk'), { quantity: 1.5, unit: 'tbsp' });
  assert.deepEqual(amountIn('us', 2.6, 'oz', 'cheddar'), { quantity: 2.5, unit: 'oz' });
  assert.deepEqual(amountIn('us', 1.4, 'pinch'), { quantity: 1, unit: 'pinch' });
});

test('usShopAmount: rounded to what a shopper writes, close to what the recipe needs', () => {
  assert.deepEqual(usShopAmount(450, 'g'), { quantity: 1, unit: 'lb' });
  assert.deepEqual(usShopAmount(800, 'g'), { quantity: 1.75, unit: 'lb' });
  assert.deepEqual(usShopAmount(1, 'kg'), { quantity: 2.25, unit: 'lb' });
  assert.deepEqual(usShopAmount(250, 'g'), { quantity: 9, unit: 'oz' });
  assert.deepEqual(usShopAmount(30, 'ml'), { quantity: 1, unit: 'floz' });
  assert.deepEqual(usShopAmount(2, 'l'), { quantity: 2, unit: 'qt' });
  assert.deepEqual(usShopAmount(4, 'l'), { quantity: 1, unit: 'gal' });
  assert.deepEqual(usShopAmount(2, 'lb'), { quantity: 2, unit: 'lb' }, 'already US');
  assert.deepEqual(usShopAmount(2, 'can'), { quantity: 2, unit: 'can' });
  assert.deepEqual(shopAmountIn('metric', 263, 'g'), { quantity: 263, unit: 'g' }, 'the metric list never rounds');
});

test('fractionText: common fractions, else null', () => {
  assert.equal(fractionText(1.5), '1½');
  assert.equal(fractionText(0.75), '¾');
  assert.equal(fractionText(1 / 3), '⅓');
  assert.equal(fractionText(2), '2');
  assert.equal(fractionText(0.4), null);
});

test('temperatures: ovens to 25 °F, a food\'s core to 5 °F', () => {
  assert.equal(toFahrenheit(200), 400);
  assert.equal(toFahrenheit(180), 350);
  assert.equal(toFahrenheit(220), 425);
  assert.equal(toFahrenheit(190), 375);
  assert.equal(toFahrenheit(75), 165);
  assert.equal(toFahrenheit(63), 145);
  assert.equal(toCelsius(350), 180);
  assert.equal(toCelsius(425), 220);
  assert.equal(toCelsius(165), 74);
});

test('tokeniseMeasures: temperatures, volumes, weights and lengths, in any of the recipe languages', () => {
  assert.equal(tokeniseMeasures('Heat the oven to 200 °C.'), 'Heat the oven to [[200 °C]].');
  assert.equal(tokeniseMeasures('Air-fry at 200°C for 8–10 min'), 'Air-fry at [[200 °C]] for 8–10 min');
  assert.equal(tokeniseMeasures('juste pris (52-55 °C à cœur)'), 'juste pris ([[52-55 °C]] à cœur)');
  assert.equal(tokeniseMeasures('Line a 20–22 cm tart tin'), 'Line a [[20-22 cm]] tart tin');
  assert.equal(tokeniseMeasures('et 1,5 l d\'eau'), 'et [[1.5 l]] d\'eau');
  assert.equal(tokeniseMeasures('a 9x13-inch dish at 350°F'), 'a [[9 in]] × [[13 in]] dish at [[350 °F]]');
  assert.equal(tokeniseMeasures('add 1 1/2 cups of stock'), 'add [[1.5 cup]] of stock');
  assert.equal(tokeniseMeasures('Scaldare l\'olio e 10 g di burro'), 'Scaldare l\'olio e [[10 g]] di burro');
  // Not measures: minutes, cloves, lemons, grams of garlic in a word...
  for (const s of ['Roast 18-20 min.', 'Add 2 cloves garlic', 'Squeeze 2 lemons', 'Add 3 gousses d\'ail', 'Step 2 is easy', 'cut into 2 in the pan']) {
    assert.equal(tokeniseMeasures(s), s);
  }
  // Safe to run twice.
  const once = tokeniseMeasures('Bake at 180 °C in a 20 cm tin with 150 ml cream.');
  assert.equal(tokeniseMeasures(once), once);
  assert.deepEqual(measuresIn(once), [{ from: 180, to: undefined, unit: '°C' }, { from: 20, to: undefined, unit: 'cm' }, { from: 150, to: undefined, unit: 'ml' }]);
});

test('renderMeasures: the reader\'s system', () => {
  const step = tokeniseMeasures('Heat the oven to 200 °C. Simmer the rice in 300 ml water, then roll the dough 2-3 mm thick and cut 12 cm rounds.');
  assert.equal(renderMeasures(step, fmt('metric')), 'Heat the oven to 200 °C. Simmer the rice in 300 ml water, then roll the dough 2–3 mm thick and cut 12 cm rounds.');
  assert.equal(renderMeasures(step, fmt('us')), 'Heat the oven to 400 °F. Simmer the rice in 1¼ cups water, then roll the dough ⅛ in thick and cut 5 in rounds.');
  // A US import read in metric.
  const us = tokeniseMeasures('Bake at 375°F with 2 cups stock in a 9-inch pan.');
  assert.equal(renderMeasures(us, fmt('metric')), 'Bake at 190 °C with 500 ml stock in a 23 cm pan.');
  assert.equal(renderMeasures(us, fmt('us')), 'Bake at 375 °F with 2 cups stock in a 9 in pan.');
  assert.equal(untokenise(step), 'Heat the oven to 200 °C. Simmer the rice in 300 ml water, then roll the dough 2–3 mm thick and cut 12 cm rounds.');
  // Text without tokens is shown as it is.
  assert.equal(renderMeasures('Bake at 200 °C', fmt('us')), 'Bake at 200 °C');
});

test('renderMeasures: a weight read by the ingredient after it', () => {
  const after = stepIngredients([
    { name: 'butter', labels: ['butter', 'beurre'] },
    { name: 'flour', labels: ['plain flour', 'farine'] },
    { name: 'ginger', labels: ['ginger', 'gingembre'] },
  ]);
  const us = (text: string) => renderMeasures(tokeniseMeasures(text), fmt('us'), after);
  assert.equal(us('Heat the oil and 10 g butter.'), 'Heat the oil and 2 tsp butter.');
  assert.equal(us('Ajouter 10 g de beurre.'), 'Ajouter 2 tsp de beurre.');
  assert.equal(us('Whisk in 250 g plain flour.'), 'Whisk in 2 cups plain flour.');
  assert.equal(us('Add 10 g grated ginger.'), 'Add 1½ tbsp grated ginger.', 'one word before the name');
  assert.equal(us('Add 10 g of the butter.'), 'Add 2 tsp of the butter.');
  assert.equal(us('Add 200-250 g flour.'), 'Add 1⅔–2 cups flour.');
  // Not an ingredient of the recipe: by weight, as before.
  assert.equal(us('Add 200 g chicken.'), 'Add 7 oz chicken.');
  assert.equal(us('Season with 2 g of it.'), 'Season with ¾ tsp of it.');
  // Metric readers see the recipe's own weights.
  assert.equal(renderMeasures(tokeniseMeasures('Heat 10 g butter.'), fmt('metric'), after), 'Heat 10 g butter.');
});

test('convertMeasure: a range in one unit', () => {
  assert.deepEqual(convertMeasure({ from: 20, to: 22, unit: 'cm' }, 'us'), { from: 8, to: 9, unit: 'in' });
  assert.deepEqual(convertMeasure({ from: 1, to: 2, unit: 'l' }, 'us'), { from: 1, to: 2, unit: 'qt' });
  assert.deepEqual(convertMeasure({ from: 52, to: 55, unit: '°C' }, 'us'), { from: 125, to: 130, unit: '°F' });
});

test('regionalAllergens: the region\'s major ones first, in its order and words, then the rest', () => {
  const all = [
    { key: 'gluten', name_fr: 'Gluten', name_en: 'Gluten' }, { key: 'milk', name_fr: 'Lactose', name_en: 'Lactose' },
    { key: 'celery', name_fr: 'Céleri', name_en: 'Celery' }, { key: 'wheat', name_fr: 'Blé', name_en: 'Wheat' },
  ];
  const us = regionalAllergens(all, [
    { allergen: 'milk', position: 1, name_fr: 'Lait', name_en: 'Milk' }, { allergen: 'wheat', position: 7, name_fr: null, name_en: null },
  ]);
  assert.deepEqual(us.map((a) => [a.key, a.name_en, a.major]), [
    ['milk', 'Milk', true], ['wheat', 'Wheat', true], ['gluten', 'Gluten', false], ['celery', 'Celery', false],
  ]);
  // An older server without the regions' lists: everything, as it comes.
  assert.ok(regionalAllergens(all, []).every((a) => a.major));
});

test('forRegion: a region\'s own pack size, else the EU\'s in its measures', () => {
  const us = (o: Partial<ProductRegion>): ProductRegion =>
    ({ region: 'us', default_unit: null, default_qty: null, suggested_units: [], listed: true, ...o });
  const milk = { default_unit: 'l', default_qty: 2, suggested_units: ['l', 'bottle'],
    product_regions: [us({ default_unit: 'gal', default_qty: 0.5, suggested_units: ['gal', 'qt'] })] };
  assert.deepEqual(forRegion(milk, 'eu'), milk);
  assert.deepEqual(pick(forRegion(milk, 'us')), { default_unit: 'gal', default_qty: 0.5, suggested_units: ['gal', 'qt'] });
  const mince = { default_unit: 'g', default_qty: 400, suggested_units: ['g', 'kg', 'pack'], product_regions: [] };
  assert.deepEqual(pick(forRegion(mince, 'us')), { default_unit: 'oz', default_qty: 14, suggested_units: ['oz', 'lb', 'pack'] });
  // A row that only unlists it keeps the EU's, converted.
  const unlisted = { ...mince, product_regions: [us({ listed: false })] };
  assert.deepEqual(pick(forRegion(unlisted, 'us')), { default_unit: 'oz', default_qty: 14, suggested_units: ['oz', 'lb', 'pack'] });
  assert.equal(listedIn(unlisted, 'us'), false);
  assert.equal(listedIn(unlisted, 'eu'), true);
  assert.equal(listedIn({}, 'us'), true, 'no rows: sold everywhere');
  const herbs = { default_unit: 'bunch', default_qty: 1, suggested_units: [] };
  assert.deepEqual(pick(forRegion(herbs, 'us')), { default_unit: 'bunch', default_qty: 1, suggested_units: [] });
  assert.deepEqual(unitsFor({ default_aisle: 'meat_fish' }, 'us'), ['oz', 'lb', 'piece', 'pack']);
  assert.deepEqual(unitsInRegion(['l', 'bottle', 'ml'], 'us'), ['qt', 'gal', 'bottle', 'floz']);
});

test('packSizeColumns: the EU\'s in the columns, another region\'s in product_regions', () => {
  const d = { default_qty: 1, default_unit: 'lb', suggested_units: ['lb', 'oz'] };
  const row = { region: 'us' as const, default_unit: 'lb', default_qty: 1, suggested_units: ['lb', 'oz'], listed: true };
  assert.deepEqual(packSizeColumns({ household_id: null }, 'eu', d), { product: d, region: null });
  assert.deepEqual(packSizeColumns({ household_id: null, product_regions: [{ ...row, default_unit: 'oz' }] }, 'us', d), { product: {}, region: row });
  assert.deepEqual(packSizeColumns({ household_id: null, product_regions: [{ ...row, listed: false }] }, 'us', d),
    { product: {}, region: { ...row, listed: false } }, 'keeps it unlisted');
  assert.deepEqual(packSizeColumns({ household_id: 'h' }, 'us', d), { product: d, region: null }, 'a household\'s own item');
  assert.deepEqual(packSizeColumns(null, 'us', d), { product: {}, region: row }, 'new shared item');
});

const pick = (p: { default_unit?: string | null; default_qty?: number | null; suggested_units?: string[] }) =>
  ({ default_unit: p.default_unit, default_qty: p.default_qty, suggested_units: p.suggested_units });
