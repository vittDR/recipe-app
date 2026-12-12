import { test } from 'node:test';
import assert from 'node:assert/strict';
import { combineProposals, roundLines, roundUpToStep, STEP_RULES, stepFor, type ListProposal, type RecipeIngredientLike, type RoundStep } from '../groceries.ts';
import type { CatalogEntry } from '../ingredients.ts';

const rice: RoundStep = { step_qty: 100, step_unit: 'g' };
const cream: RoundStep = { step_qty: 50, step_unit: 'ml' };
const byPiece: RoundStep = { step_qty: 1, step_unit: 'piece' };
const entry = (over: Partial<CatalogEntry>): CatalogEntry => ({ name: 'x', default_aisle: 'other', is_staple: false, ...over });

test('rounds up to the next step, in the step\'s unit', () => {
  assert.deepEqual(roundUpToStep(22, 'g', rice), { quantity: 100, unit: 'g', needed: 22 });
  assert.deepEqual(roundUpToStep(160, 'g', rice), { quantity: 200, unit: 'g', needed: 160 });
  assert.deepEqual(roundUpToStep(200, 'g', rice), { quantity: 200, unit: 'g', needed: 200 });
  assert.equal(roundUpToStep(201, 'g', rice)?.quantity, 300);
  assert.deepEqual(roundUpToStep(1.25, 'kg', rice), { quantity: 1300, unit: 'g', needed: 1250 });
  assert.deepEqual(roundUpToStep(130, 'ml', cream), { quantity: 150, unit: 'ml', needed: 130 });
  assert.equal(roundUpToStep(12, 'cl', cream)?.quantity, 150);
  // Grams and millilitres taken as equal; the recipe's one is kept.
  assert.deepEqual(roundUpToStep(180, 'g', cream), { quantity: 200, unit: 'g', needed: 180 });
  // Float dust isn't another step.
  assert.equal(roundUpToStep(0.1 + 0.2, 'g', { step_qty: 0.1, step_unit: 'g' })?.quantity, 0.3);
});

test('counts stay counts; parts of a piece go up to one', () => {
  assert.deepEqual(roundUpToStep(2, 'piece', byPiece), { quantity: 2, unit: 'piece', needed: 2 });
  assert.equal(roundUpToStep(2, null, byPiece)?.quantity, 2);
  assert.equal(roundUpToStep(0.5, 'piece', byPiece)?.quantity, 1);
  assert.deepEqual(roundUpToStep(150, 'g', byPiece, entry({ grams_per_unit: 100 })), { quantity: 2, unit: 'piece', needed: 1.5 });
  assert.equal(roundUpToStep(150, 'g', byPiece), null, 'no weight per piece: can\'t tell');
  // A count of something measured by weight stays a count, in whole pieces.
  assert.deepEqual(roundUpToStep(4, 'piece', rice), { quantity: 4, unit: 'piece', needed: 4 });
  assert.equal(roundUpToStep(1.5, null, rice)?.quantity, 2);
});

test('no step, no amount or no conversion keeps the line', () => {
  assert.equal(roundUpToStep(130, 'ml', null), null);
  assert.equal(roundUpToStep(130, 'ml', { step_qty: 50, step_unit: 'jar' }), null);
  assert.equal(roundUpToStep(null, null, rice), null);
  assert.equal(roundUpToStep(2, 'clove', rice), null);
  assert.equal(roundUpToStep(1, 'bunch', { step_qty: 10, step_unit: 'g' }, entry({ grams_per_unit: 1 })), null, 'a bunch isn\'t a piece\'s weight');
  // Spoons and pinches stay as written.
  assert.equal(roundUpToStep(2, 'tbsp', cream), null);
  assert.equal(roundUpToStep(1, 'pinch', rice), null);
});

type Ing = RecipeIngredientLike & { id: string };
const ing = (name: string, quantity: number | null, unit: string | null): Ing =>
  ({ id: `${name}${quantity}${unit}`, name, product_id: name, quantity, unit, aisle: 'other', is_staple: false });
const prop = (i: Ing, add = true): ListProposal<Ing> => ({ ingredient: i, add, why: add ? 'to_buy' : 'on_list' });

test('roundLines adds every meal\'s need before rounding, across units', () => {
  const combined = combineProposals([
    [prop(ing('cream', 130, 'ml')), prop(ing('rice', 80, 'g')), prop(ing('garlic', 2, 'clove'))],
    [prop(ing('cream', 10, 'cl')), prop(ing('rice', 60, 'g'), false), prop(ing('cream', null, null)), prop(ing('cream', 1, 'tbsp'))],
  ], (_m, i) => i.quantity);
  const steps: Record<string, RoundStep> = { cream, rice };
  const lines = roundLines(combined, (i) => (steps[i.name] ? { step: steps[i.name] } : null));
  const byKey = Object.fromEntries(lines.map((l) => [l.key, l]));
  // 130 ml + 10 cl: 250 ml, one line.
  assert.deepEqual([byKey['cream|ml'].quantity, byKey['cream|ml'].meals], [250, [0, 1]]);
  assert.deepEqual(byKey['cream|ml'].needed, { quantity: 230, unit: 'ml' });
  // 80 g + 60 g of rice: 200 g, ticked when any meal's is.
  assert.deepEqual([byKey['rice|g'].quantity, byKey['rice|g'].add, byKey['rice|g'].covered], [200, true, true]);
  // No amount, no step: as they were.
  assert.equal(byKey['cream|'].quantity, null);
  assert.equal(byKey['cream|tbsp'].quantity, 1);
  assert.deepEqual([byKey['garlic|clove'].quantity, byKey['garlic|clove'].needed], [2, undefined]);
  assert.equal(lines.length, 5);
});

test('stepFor: the rule, from how a product is bought and what it is', () => {
  const e = (over: Partial<CatalogEntry> = {}) => entry({ default_aisle: 'produce', ...over });
  assert.deepEqual(stepFor({ default_unit: 'piece' }, e({ grams_per_unit: 55 })), STEP_RULES.piece, 'eggs, lemons');
  assert.deepEqual(stepFor({ default_unit: 'bunch' }, e()), STEP_RULES.herb, 'parsley');
  assert.deepEqual(stepFor({ default_unit: 'jar' }, e({ traits: ['liquid'] })), STEP_RULES.liquid, 'cream');
  assert.deepEqual(stepFor({ default_unit: 'l' }, e()), STEP_RULES.liquid, 'milk');
  assert.deepEqual(stepFor({ default_unit: 'pack' }, e({ traits: ['starch:rice'] })), STEP_RULES.starch, 'rice');
  assert.deepEqual(stepFor({ default_unit: 'kg' }, e({ traits: ['starch:potato'] })), STEP_RULES.starch, 'potatoes');
  assert.deepEqual(stepFor({ default_unit: 'g' }, e({ traits: ['protein:pork'] })), STEP_RULES.other, 'lardons');
  // How it's bought comes first: a piece is a piece, even of a starch.
  assert.deepEqual(stepFor({ default_unit: 'piece' }, e({ traits: ['starch:bread'] })), STEP_RULES.piece);
});

test('stepFor: none for seasonings, spices and items without an ingredient', () => {
  assert.equal(stepFor({ default_unit: 'bottle' }, entry({ seasoning: true, traits: ['liquid'] })), null, 'soy sauce');
  assert.equal(stepFor({ default_unit: 'jar' }, entry({ default_aisle: 'spices' })), null, 'cumin');
  assert.equal(stepFor({ default_unit: 'piece' }, null), null);
});

test('stepFor: a step set by hand wins over the rule', () => {
  const e = entry({ traits: ['starch:rice'] });
  assert.deepEqual(stepFor({ default_unit: 'pack', step_qty: 250, step_unit: 'g' }, e), { step_qty: 250, step_unit: 'g' });
  // Half set, or in a unit a step can't be in: the rule.
  assert.deepEqual(stepFor({ default_unit: 'pack', step_qty: 250, step_unit: null }, e), STEP_RULES.starch);
  assert.deepEqual(stepFor({ default_unit: 'pack', step_qty: 1, step_unit: 'jar' }, e), STEP_RULES.starch);
  assert.deepEqual(stepFor({ step_qty: 1, step_unit: 'piece' }, null), { step_qty: 1, step_unit: 'piece' });
});
