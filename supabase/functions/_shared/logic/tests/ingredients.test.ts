import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Catalog, combineAmounts, estimateCost, estimateMacros, gramsOf, parseIngredientLine, priceTier, dietClassOf } from '../ingredients.ts';

const catalog = new Catalog([
  { name: 'spinach', name_fr: 'épinards', name_it: 'spinaci', aliases: ['baby spinach'], default_aisle: 'produce', is_staple: false, kcal_100g: 23, protein_100g: 2.9, grams_per_unit: 30, diet_class: 'veg' },
  { name: 'chicken breast', name_fr: 'blanc de poulet', aliases: ['chicken'], default_aisle: 'meat_fish', is_staple: false, kcal_100g: 120, protein_100g: 22.5, grams_per_unit: 150, diet_class: 'meat' },
  { name: 'garlic', name_fr: 'ail', name_it: 'aglio', aliases: [], default_aisle: 'produce', is_staple: true, kcal_100g: 149, protein_100g: 6.4, grams_per_unit: 5, diet_class: 'veg' },
  { name: 'salt', name_fr: 'sel', aliases: [], default_aisle: 'spices', is_staple: true, kcal_100g: 0, protein_100g: 0, grams_per_unit: 6, diet_class: 'veg' },
  { name: 'olive oil', name_fr: "huile d'olive", name_it: "olio d'oliva", aliases: [], default_aisle: 'pantry', is_staple: true, kcal_100g: 884, protein_100g: 0, grams_per_unit: 14, diet_class: 'veg' },
  { name: 'bouquet garni', name_fr: 'bouquet garni', name_it: 'mazzetto aromatico', aliases: [], default_aisle: 'spices', is_staple: true, kcal_100g: 50, protein_100g: 2, grams_per_unit: 10, diet_class: 'veg' },
  { name: 'parsley', name_fr: 'persil', name_it: 'prezzemolo', aliases: [], default_aisle: 'produce', is_staple: false, kcal_100g: 36, protein_100g: 3, grams_per_unit: 1, diet_class: 'veg' },
]);

test('parses English lines', () => {
  assert.deepEqual(
    (({ name, quantity, unit }) => ({ name, quantity, unit }))(parseIngredientLine('200 g baby spinach, washed')),
    { name: 'baby spinach', quantity: 200, unit: 'g' },
  );
  const l = parseIngredientLine('1 1/2 tbsp olive oil');
  assert.equal(l.quantity, 1.5);
  assert.equal(l.unit, 'tbsp');
  assert.equal(parseIngredientLine('½ cup rice').quantity, 0.5);
  assert.equal(parseIngredientLine('2-3 cloves garlic').quantity, 3);
  assert.equal(parseIngredientLine('2-3 cloves garlic').unit, 'clove');
  assert.equal(parseIngredientLine('Salt').quantity, null);
  assert.equal(parseIngredientLine('Salt').unit, null);
});

test('parses French lines', () => {
  const a = parseIngredientLine("2 c. à soupe d'huile d'olive");
  assert.equal(a.unit, 'tbsp');
  assert.equal(a.name, "huile d'olive");
  const b = parseIngredientLine('3 gousses d’ail');
  assert.equal(b.unit, 'clove');
  assert.equal(b.name, 'ail');
  const c = parseIngredientLine('1,5 kg de blanc de poulet');
  assert.equal(c.quantity, 1.5);
  assert.equal(c.unit, 'kg');
  assert.equal(c.name, 'blanc de poulet');
  assert.equal(parseIngredientLine("l'ail").name, 'ail');
});

test('parses Italian lines', () => {
  const a = parseIngredientLine("2 cucchiai olio d'oliva");
  assert.deepEqual([a.quantity, a.unit, a.name], [2, 'tbsp', "olio d'oliva"]);
  assert.equal(parseIngredientLine('0.5 cucchiaino curry').unit, 'tsp');
  const b = parseIngredientLine("2 spicchi d'aglio, tritati");
  assert.deepEqual([b.unit, b.name], ['clove', 'aglio']);
  assert.equal(parseIngredientLine('1 pizzico sale').unit, 'pinch');
  assert.equal(parseIngredientLine('1 mazzetto prezzemolo').unit, 'bunch');
  assert.equal(parseIngredientLine('4 fette pancetta').unit, 'slice');
  assert.equal(parseIngredientLine('1 scatola ceci').unit, 'can');
  assert.equal(parseIngredientLine('200 g di spinaci').name, 'spinaci');
});

test('a unit word can start a catalogue name', () => {
  const a = catalog.normalise(parseIngredientLine('1 bouquet garni (thym, laurier)'));
  assert.deepEqual([a.name, a.quantity, a.unit], ['bouquet garni', 1, 'piece']);
  assert.equal(catalog.normalise(parseIngredientLine('1 mazzetto aromatico')).name, 'bouquet garni');
  // A real unit still wins when the rest is a known name.
  const b = catalog.normalise(parseIngredientLine('1 bouquet persil'));
  assert.deepEqual([b.name, b.unit], ['parsley', 'bunch']);
});

test('normalises to catalogue in all three languages', () => {
  assert.equal(catalog.find('spinaci')?.name, 'spinach');
  assert.equal(catalog.find("olio d'oliva")?.name, 'olive oil');
  assert.equal(catalog.find('Épinards')?.name, 'spinach');
  assert.equal(catalog.find('boneless chicken breasts')?.name, 'chicken breast');
  assert.equal(catalog.find('ail')?.name, 'garlic');
  assert.equal(catalog.find('dragonfruit'), undefined);
});

test('estimates macros from ingredients', () => {
  const ings = ['300 g chicken breast', '150 g spinach', '2 cloves garlic', 'salt'].map((l) =>
    catalog.normalise(parseIngredientLine(l)),
  );
  const m = estimateMacros(ings, 2);
  // chicken 360 kcal / 67.5 g, spinach 34.5 / 4.35, garlic 14.9 / 0.64
  assert.equal(m.kcalPerServing, Math.round((360 + 34.5 + 14.9) / 2));
  assert.equal(m.estimated, false);
  assert.deepEqual(m.unknown, []);
  const g = estimateMacros([{ ...ings[0], guessed: true }], 2);
  assert.equal(g.estimated, true);
});

test('diet class of a recipe', () => {
  assert.equal(dietClassOf([catalog.find('spinach'), catalog.find('chicken')]), 'meat');
  assert.equal(dietClassOf([catalog.find('spinach')]), 'veg');
});

test('combineAmounts: one unit per item', () => {
  const garlic = { name: 'garlic', default_aisle: 'produce', is_staple: false, grams_per_unit: 5 } as const;
  assert.deepEqual(combineAmounts([{ quantity: 1.5, unit: 'clove' }, { quantity: 1, unit: 'tsp' }, { quantity: 0.5, unit: 'clove' }], garlic),
    { quantity: 3, unit: 'clove' });
  // Same unit: added up as is.
  assert.deepEqual(combineAmounts([{ quantity: 0.33, unit: 'cup' }, { quantity: 0.5, unit: 'cup' }]), { quantity: 0.83, unit: 'cup' });
  // Spoons convert without the catalogue, into the heaviest line's unit, to the whole or half.
  assert.deepEqual(combineAmounts([{ quantity: 0.5, unit: 'tbsp' }, { quantity: 1, unit: 'tsp' }]), { quantity: 1, unit: 'tbsp' });
  assert.deepEqual(combineAmounts([{ quantity: 1.5, unit: 'tsp' }, { quantity: 1, unit: 'pinch' }]), { quantity: 1.5, unit: 'tsp' });
  assert.deepEqual(combineAmounts([{ quantity: 15, unit: 'g' }, { quantity: 40, unit: 'g' }]), { quantity: 55, unit: 'g' });
  // No quantity anywhere: no amount; lines without one don't count.
  assert.equal(combineAmounts([{ quantity: null, unit: null }]), null);
  assert.deepEqual(combineAmounts([{ quantity: 0.5, unit: 'tbsp' }, { quantity: null, unit: null }]), { quantity: 0.5, unit: 'tbsp' });
});

test('packs are a unit in every language', () => {
  for (const line of ['1 paquet lardons', '1 pack lardons', '1 pacchetto lardons']) {
    const p = parseIngredientLine(line);
    assert.equal(p.unit, 'pack', line);
    assert.equal(p.quantity, 1, line);
    assert.equal(p.name, 'lardons', line);
  }
});

test('names match whatever their ligatures or punctuation: "œufs" finds the "oeufs" alias', () => {
  const eggs = new Catalog([{ name: 'egg', name_fr: 'œuf', aliases: ['oeufs'], default_aisle: 'dairy_eggs', is_staple: false, diet_class: 'veg' }]);
  assert.equal(eggs.find('œufs')?.name, 'egg');
  assert.equal(eggs.find('oeufs')?.name, 'egg');
  assert.equal(eggs.find('Œufs (bio)')?.name, 'egg');
  assert.equal(catalog.find('épinards, frais')?.name, 'spinach');
});

test('a zero denominator is no amount, not infinity', () => {
  assert.equal(parseIngredientLine('1/0 cup sugar').quantity, null);
  assert.equal(parseIngredientLine('1 1/0 cup sugar').quantity, null);
  assert.equal(parseIngredientLine('1/2 cup sugar').quantity, 0.5);
});

test('a recipe with nothing measured has unknown calories, not zero', () => {
  const lines = ['Salt', 'Garlic'].map((l) => catalog.normalise(parseIngredientLine(l)));
  const m = estimateMacros(lines, 2);
  assert.equal(m.kcalPerServing, null);
  assert.deepEqual(m.unknown, []);
});

test('combining amounts never divides by a weightless line', () => {
  const r = combineAmounts([{ quantity: 2, unit: 'clove' }, { quantity: 1, unit: 'tsp' }], { name: 'x', default_aisle: 'other', is_staple: false });
  assert.ok(r && Number.isFinite(r.quantity));
});

test('estimateCost prices the amounts used at the reference prices', () => {
  const priced = new Catalog([
    { name: 'pasta', default_aisle: 'pantry', is_staple: false, price_eur_kg: 2, grams_per_unit: 85 },
    { name: 'chicken breast', default_aisle: 'meat_fish', is_staple: false, price_eur_kg: 13, grams_per_unit: 150 },
    { name: 'olive oil', default_aisle: 'pantry', is_staple: true, price_eur_kg: 9, grams_per_unit: 14 },
    { name: 'salt', default_aisle: 'spices', is_staple: true, price_eur_kg: 1 },
    { name: 'parsley', default_aisle: 'produce', is_staple: false, price_eur_kg: 30, grams_per_unit: 1 },
    { name: 'mystery herb', default_aisle: 'produce', is_staple: false },
  ]);
  const line = (name: string, quantity: number | null, unit: string | null, optional = false) =>
    ({ name, quantity, unit, optional, catalog: priced.find(name) });
  // 400 g pasta (0.80) + 2 breasts, 300 g (3.90) + 2 tbsp oil, 30 g (0.27); salt without an amount says nothing.
  const c = estimateCost([line('pasta', 400, 'g'), line('chicken breast', 2, null), line('olive oil', 2, 'tbsp'), line('salt', null, null)]);
  assert.deepEqual(c, { eur: 4.97, partial: false, unknown: [] });
  // Optional lines don't count; an item with no price, or not in the catalogue, makes the figure partial.
  const p = estimateCost([line('pasta', 400, 'g'), line('parsley', 10, 'g', true), line('mystery herb', 5, 'g'),
    { name: 'dragon fruit', quantity: 1, unit: null }]);
  assert.deepEqual(p, { eur: 0.8, partial: true, unknown: ['mystery herb', 'dragon fruit'] });
  // A non-staple without an amount can't be priced either.
  assert.deepEqual(estimateCost([line('parsley', null, null)]), { eur: null, partial: true, unknown: ['parsley'] });
  assert.deepEqual(estimateCost([]), { eur: null, partial: false, unknown: [] });
});

test('gramsOf weighs spoons of spices and a pinch of saffron by the ingredient', () => {
  const spice = (name: string) => ({ name, default_aisle: 'spices' as const, is_staple: false });
  // Ground cumin: 2.1 g a teaspoon, three times that a tablespoon; dried oregano 1 g.
  assert.equal(gramsOf({ quantity: 1, unit: 'tsp' }, spice('cumin')), 2.1);
  assert.equal(Math.round(gramsOf({ quantity: 1, unit: 'tbsp' }, spice('cumin'))! * 10) / 10, 6.3);
  assert.equal(gramsOf({ quantity: 2, unit: 'tsp' }, spice('dried oregano')), 2);
  // A pinch of saffron is a 0.1 g dose; a pinch of anything else stays 0.5 g.
  assert.equal(gramsOf({ quantity: 1, unit: 'pinch' }, spice('saffron')), 0.1);
  assert.equal(gramsOf({ quantity: 1, unit: 'pinch' }, spice('cumin')), 0.5);
  // Salt and liquids keep 5 g a teaspoon, 15 a tablespoon.
  assert.equal(gramsOf({ quantity: 1, unit: 'tsp' }, spice('salt')), 5);
  assert.equal(gramsOf({ quantity: 1, unit: 'tbsp' }, { name: 'olive oil', default_aisle: 'pantry', is_staple: true }), 15);
});

test('priceTier: under 3 € a portion cheap, 3 to 5 normal, 5 and over pricey', () => {
  const full = (eur: number | null) => ({ eur, partial: false });
  assert.equal(priceTier(full(5.9), 2), 'cheap'); // 2.95 a portion
  assert.equal(priceTier(full(6), 2), 'normal'); // 3.00
  assert.equal(priceTier(full(9.98), 2), 'normal'); // 4.99
  assert.equal(priceTier(full(10), 2), 'pricey'); // 5.00
  assert.equal(priceTier(full(40), 2), 'pricey');
  // A partial cost is a floor: it proves pricey, never cheap or normal.
  assert.equal(priceTier({ eur: 12, partial: true }, 2), 'pricey');
  assert.equal(priceTier({ eur: 4, partial: true }, 2), null);
  assert.equal(priceTier({ eur: 8, partial: true }, 2), null);
  // Nothing priced, or no portions: unknown.
  assert.equal(priceTier(full(null), 2), null);
  assert.equal(priceTier(full(6), 0), null);
});
