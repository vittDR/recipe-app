// Allergy matching on recipe lines as people write them (deck.ts allergyLinesOf / allergicTo).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allergicTo, allergyLinesOf, allergyNames, type DeckMember, passesHardFilters } from '../deck.ts';
import { Catalog, type CatalogEntry } from '../ingredients.ts';
import { candidate } from './helpers.ts';

const entry = (name: string, over: Partial<CatalogEntry> = {}): CatalogEntry => ({ name, default_aisle: 'other', is_staple: false, ...over });
const catalog = new Catalog([
  entry('peanut', { name_fr: 'cacahuète', aliases: ['arachide', 'groundnut'] }),
  entry('peanut butter', { name_fr: 'beurre de cacahuète' }),
  entry('egg', { name_fr: 'œuf' }),
  entry('eggplant', { name_fr: 'aubergine' }),
  entry('coconut milk', { name_fr: 'lait de coco' }),
  entry('milk', { name_fr: 'lait' }),
  entry('chicken thigh', { name_fr: 'haut de cuisse de poulet' }),
  entry('soy sauce', { name_fr: 'sauce soja' }),
]);
const entryOf = (n: string) => catalog.exact(n);
// What deal-deck gives a member allergic to peanuts (allergen_ingredients) and one allergic to eggs.
const peanuts = allergyNames(['peanut', 'peanut butter'], entryOf);
const eggs = allergyNames(['egg'], entryOf);
const milk = allergyNames(['milk'], entryOf);

const check = (lines: { name: string; productIngredient?: string | null }[], allergies: string[]) => {
  const { allIngredients, looseIngredients } = allergyLinesOf(lines, catalog);
  return allergicTo(allIngredients, allergies, looseIngredients);
};

test('plural and accented lines match the allergy', () => {
  assert.equal(check([{ name: 'Peanuts' }], peanuts), true, 'plural');
  assert.equal(check([{ name: 'cacahuètes' }], peanuts), true, 'French plural with an accent');
  assert.equal(check([{ name: 'Cacahuetes' }], peanuts), true, 'French without its accent');
  assert.equal(check([{ name: 'arachides' }], peanuts), true, 'an alias');
  assert.equal(check([{ name: 'Œufs' }], eggs), true, 'œ ligature and plural');
  assert.equal(check([{ name: 'oeuf' }], eggs), true);
});

test("a line saved under a product name matches through the product's ingredient", () => {
  assert.equal(check([{ name: 'Skippy crunchy', productIngredient: 'peanut butter' }], peanuts), true);
  assert.equal(check([{ name: 'Skippy crunchy', productIngredient: null }], peanuts), false, 'nothing to go on');
});

test('a longer line naming the allergen inside it matches', () => {
  assert.equal(check([{ name: 'crushed roasted peanuts' }], peanuts), true);
  assert.equal(check([{ name: 'sauce aux cacahuètes maison' }], peanuts), true);
  assert.equal(check([{ name: 'chicken thighs with peanut sauce' }], peanuts), true, 'even when the catalogue reads it as chicken');
  assert.equal(check([{ name: '2 free-range eggs, beaten' }], eggs), true);
});

test('whole words only, and an exact catalogue name is taken at its word', () => {
  assert.equal(check([{ name: 'eggplant' }], eggs), false, 'eggplant is not egg');
  assert.equal(check([{ name: 'aubergines' }], eggs), false);
  assert.equal(check([{ name: 'coconut milk' }], milk), false, 'a known ingredient of its own');
  assert.equal(check([{ name: 'lait de coco' }], milk), false);
  assert.equal(check([{ name: 'whole milk' }], milk), true);
  assert.equal(check([{ name: 'sauce soja' }], peanuts), false);
});

test('the deck leaves the dish out for the allergic eater', () => {
  const lines = [{ name: 'rice noodles' }, { name: 'Cacahuètes grillées' }];
  const r = candidate('pad thai', { ingredientNames: ['rice noodles'], ...allergyLinesOf(lines, catalog) });
  const eater = (allergies: string[]): DeckMember => ({
    userId: 'u', dinnerKcal: 600, dinnerProteinG: 40, never: [], loves: [], diet: 'everything', weights: new Map(), allergies,
  });
  assert.equal(passesHardFilters(r, [eater(peanuts)], {}), false);
  assert.equal(passesHardFilters(r, [eater(eggs)], {}), true);
  assert.equal(passesHardFilters(r, [eater([])], { extraEaters: [{ never: [], allergies: peanuts }] }), false, 'extra eaters too');
});
