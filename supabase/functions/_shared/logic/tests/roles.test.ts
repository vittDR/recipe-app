import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { CatalogEntry } from '../ingredients.ts';
import { draftRoles, safest, type RoleLine } from '../roles.ts';

const entry = (name: string, kcal: number, protein: number, traits: string[] = [], extra: Partial<CatalogEntry> = {}) =>
  ({ name, kcal_100g: kcal, protein_100g: protein, carbs_100g: 0, fat_100g: 0, fiber_100g: 0, traits, default_aisle: 'pantry', ...extra }) as unknown as CatalogEntry;
const PASTA = entry('pasta', 371, 13, ['starch:pasta']);
const PARMESAN = entry('parmesan', 431, 38, ['protein:dairy', 'sauce:cheese@20']);
const BUTTER = entry('butter', 717, 0.9, [], { fat_100g: 81 });
const EGGS = entry('eggs', 143, 12.6, ['protein:eggs']);
const line = (id: string, catalog: CatalogEntry, g: number, raw?: string): RoleLine => ({ id, raw: raw ?? `${g} g ${catalog.name}`, catalog, gramsPerServing: g });
const draft = (lines: RoleLine[], title: string, steps: string[] = [], starchIsDish = true) => draftRoles(lines, { title, steps, starchIsDish });
const roles = (lines: RoleLine[], title: string, steps: string[] = [], starchIsDish = true) =>
  Object.fromEntries(draft(lines, title, steps, starchIsDish).lines.map((d) => [d.id, d.role]));

test('five roles: pasta with butter and parmesan is starch, fat and flavour', () => {
  assert.deepEqual(roles([line('p', PASTA, 80), line('b', BUTTER, 20), line('c', PARMESAN, 25)], 'Pasta with butter and parmesan'), { p: 'starch', b: 'fat', c: 'flavour' });
});

test('the main is the clear protein; cheese and lemon only flavour it', () => {
  const r = roles([line('m', entry('chicken breast', 110, 23, ['protein:poultry']), 150), line('c', PARMESAN, 10), line('l', entry('lemon', 29, 1, ['sauce:citrus']), 30)], 'Chicken with lemon');
  assert.deepEqual(r, { m: 'main', c: 'flavour', l: 'flavour' });
});

test('carbonara: the eggs make the sauce, the guanciale is the main', () => {
  const r = roles([line('p', PASTA, 100), line('g', entry('bacon', 400, 14, ['protein:pork']), 50), line('e', EGGS, 55), line('c', PARMESAN, 20)],
    'Spaghetti alla carbonara', ['Whisk the yolks with the pecorino.']);
  assert.deepEqual(r, { p: 'starch', g: 'main', e: 'flavour', c: 'flavour' });
});

test('part of something takes its role: dough egg is starch, meatball crumbs are main', () => {
  assert.equal(roles([line('f', entry('flour', 364, 10), 100), line('e', EGGS, 55)], 'Tagliatelle', ['Knead the flour and egg into a dough.']).e, 'starch');
  const mince = entry('ground beef', 250, 26, ['protein:beef']);
  const r = roles([line('m', mince, 125), line('b', entry('breadcrumbs', 395, 13), 20), line('e', EGGS, 25)], 'Meatballs', ['Mix the mince, breadcrumbs and egg and roll into meatballs.']);
  assert.deepEqual(r, { m: 'main', b: 'main', e: 'main' });
});

test('yogurt is flavour wherever it goes; peas with no other protein are veg', () => {
  const r = roles([line('r', entry('rice', 360, 7, ['starch:rice']), 75), line('y', entry('greek yogurt', 97, 9, ['protein:dairy', 'sauce:yogurt']), 60), line('v', entry('frozen peas', 81, 5.4, ['protein:legumes']), 150)], 'Pea pulao with raita', [], false);
  assert.deepEqual(r, { r: 'starch', y: 'flavour', v: 'veg' });
});

test('cured meat: up to 20 g a serving is flavour, more is a main', () => {
  const bacon = entry('bacon', 400, 14, ['protein:pork']);
  assert.equal(roles([line('p', PASTA, 80), line('b', bacon, 20)], 'Pasta with peas').b, 'flavour');
  assert.equal(roles([line('p', PASTA, 80), line('b', bacon, 50)], 'Amatriciana').b, 'main');
});

test('a quiche scales whole, and says it is a guess', () => {
  const d = draft([line('e', EGGS, 100), line('p', entry('puff pastry', 550, 7), 80)], 'Leek quiche');
  assert.equal(d.whole, true);
  assert.ok(d.wholeUnsure);
  assert.equal(draft([line('p', PASTA, 80)], 'Pasta with peas').whole, false);
});

test('safest: of two roles, the one that moves the plate least', () => {
  assert.equal(safest('main', 'flavour'), 'flavour');
  assert.equal(safest('veg', 'starch'), 'veg');
});

test('tomatoes are veg in pieces, flavour once cooked into the sauce', () => {
  const tomato = entry('tomato', 18, 0.9, [], { is_vegetable: true } as any);
  const passata = entry('passata', 30, 1.4, [], { is_vegetable: true } as any);
  assert.equal(roles([line('t', tomato, 120, '2 tomato, in wedges')], 'Greek salad', ['Arrange the tomato wedges on the plate.']).t, 'veg');
  assert.equal(roles([line('t', tomato, 120, '2 tomato, chopped')], 'Keema', ['Cook the tomato until it breaks down.']).t, 'flavour');
  assert.equal(roles([line('p', passata, 100)], 'Matar paneer').p, 'flavour');
});

test('dishes made as one unit: quiche, ravioli, stuffed peppers; not pizzaiola or a tian-ending word', () => {
  for (const t of ['Leek quiche', 'Ricotta and lemon ravioli', 'Paneer-stuffed peppers', 'Italian baked pasta']) assert.equal(draft([], t).whole, true, t);
  for (const t of ['Turkey alla pizzaiola', 'Alsatian sauerkraut', 'Herb omelette']) assert.equal(draft([], t).whole, false, t);
});

test('dairy is the main only when there is no other main and it is 100 g a serving or more', () => {
  const skyr = entry('skyr', 63, 11, ['protein:dairy', 'sauce:yogurt']);
  const potato = entry('potatoes', 77, 2, ['starch:potato']);
  assert.equal(roles([line('s', skyr, 200), line('p', potato, 200)], 'Kadhi with rice', [], false).s, 'main');
  assert.equal(roles([line('s', skyr, 60), line('p', potato, 200)], 'Potatoes with herb dip', [], false).s, 'flavour');
  const fish = entry('smoked mackerel', 260, 19, ['protein:fish']);
  assert.deepEqual(roles([line('f', fish, 80), line('s', skyr, 125)], 'Mackerel salad with skyr dressing'), { f: 'main', s: 'flavour' });
});

test('grated or crumbled paneer is still the main', () => {
  const paneer = entry('paneer', 296, 18, ['protein:dairy']);
  assert.equal(roles([line('p', paneer, 90, '180 g paneer, grated')], 'Paneer-stuffed peppers').p, 'main');
});

test('rolesOfRecipe: one role per line in order, from quantities as written', async () => {
  const { rolesOfRecipe } = await import('../roles.ts');
  const r = rolesOfRecipe({ title: 'Pasta with butter and parmesan', steps: [], servings: 2, ingredients: [
    { quantity: 160, unit: 'g', raw_text: '160 g pasta', catalog: PASTA },
    { quantity: 40, unit: 'g', raw_text: '40 g butter', catalog: BUTTER },
    { quantity: 50, unit: 'g', raw_text: '50 g parmesan, grated', catalog: PARMESAN },
    { quantity: null, unit: null, raw_text: 'salt', catalog: null },
  ] });
  assert.deepEqual(r, { whole: false, roles: ['starch', 'fat', 'flavour', 'flavour'] });
});

test('legumes beside a main: main from 100 g dry a serving (canned counts at 1/2.5), else veg; alone they are the main', () => {
  const chicken = line('m', entry('chicken breast', 110, 23, ['protein:poultry']), 150);
  const canned = entry('black beans', 132, 8.9, ['protein:legumes']);
  const lentils = entry('green lentils', 352, 24, ['protein:legumes']);
  assert.equal(roles([chicken, line('b', canned, 120)], 'Chicken with rice and beans').b, 'veg');
  assert.equal(roles([chicken, line('b', canned, 250)], 'Chicken with beans').b, 'main');
  assert.equal(roles([chicken, line('l', lentils, 60)], 'Chicken with lentils').l, 'veg');
  assert.equal(roles([chicken, line('l', lentils, 100)], 'Chicken with lentils').l, 'main');
  assert.equal(roles([line('b', canned, 120)], 'Black bean tacos').b, 'main');
});

test('a pickled vegetable is flavour; a dressed salad stays veg', () => {
  const cucumber = entry('cucumber', 15, 0.7, [], { default_aisle: 'produce' });
  const fish = line('m', entry('salmon', 208, 20, ['protein:fish']), 150);
  assert.equal(roles([fish, line('c', cucumber, 75)], 'Salmon bowl', ['Toss the cucumber with the rice vinegar and a pinch of sugar; set aside to quick-pickle.']).c, 'flavour');
  assert.equal(roles([fish, line('c', cucumber, 75, '1 cucumber, pickled')], 'Salmon bowl').c, 'flavour');
  assert.equal(roles([fish, line('c', cucumber, 75)], 'Salmon bowl', ['Serve with the cucumber and the pickled ginger.']).c, 'veg');
  assert.equal(roles([fish, line('c', cucumber, 75)], 'Salmon bowl', ['For the salad, toss the cucumber with vinegar, sugar and oil.']).c, 'veg');
});

test('filled flatbreads, wraps and rolls scale whole; lettuce wraps and burrito bowls do not', () => {
  for (const t of ['Spinach and cheese gözleme', 'Arayes (spiced beef-stuffed pitta)', 'Chicken enchiladas', 'Prawn rice paper rolls', 'Cajun chicken wraps', 'Turkey burritos', 'Haemul pajeon (seafood pancake)', 'Black bean quesadillas'])
    assert.equal(draft([], t).whole, true, t);
  for (const t of ['Turkey taco lettuce wraps', 'Beef burrito bowls', 'Pork belly-wrapped asparagus', 'Soya keema pav (spiced soy mince & bread rolls)', 'Fish tacos'])
    assert.equal(draft([], t).whole, false, t);
});

test('tuned on the reviewed library: carrot, onion wedges, coatings, eggs, edamame', () => {
  const chicken = line('m', entry('chicken breast', 110, 23, ['protein:poultry']), 150);
  const produce = (n: string, kcal = 40) => entry(n, kcal, 1, [], { default_aisle: 'produce' });
  const r = roles([chicken, line('c', produce('carrot'), 35, '1 carrot, grated'), line('o', produce('onion'), 75, '1 onion, red, in wedges'),
    line('a', entry('avocado', 160, 2, [], { default_aisle: 'produce' }), 50), line('e', EGGS, 55), line('d', entry('edamame', 121, 12, ['protein:legumes']), 75)], 'Chicken traybake');
  assert.deepEqual(r, { m: 'main', c: 'veg', o: 'veg', a: 'veg', e: 'main', d: 'veg' });
  const soffritto = roles([chicken, line('c', produce('carrot'), 35, '1 carrot, finely diced'), line('s', produce('celery', 15), 20, '1 celery stick, diced')], 'Chicken stew');
  assert.equal(soffritto.c, 'flavour');
  assert.equal(roles([chicken, line('f', entry('cornstarch', 381, 0), 8)], 'Crispy chicken', ['Coat the chicken in the cornstarch.']).f, 'main');
  for (const t of ['Spanish potato omelette', 'Danish egg cake', 'Mushroom potstickers', 'Beef and orzo bake', 'Four-cheese baked macaroni']) assert.equal(draft([], t).whole, true, t);
});
