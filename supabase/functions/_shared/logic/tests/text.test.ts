// The name folding the app and the SQL share: foldKey() here, public.product_key()
// in SQL (fold_keys_test.sql reads the same fixture), and the plural folding on top.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { foldKey, matchKey, singular } from '../text.ts';

const fixtures = JSON.parse(readFileSync(new URL('../../../../tests/fixtures/fold_keys.json', import.meta.url), 'utf8')) as
  { text: string; key: string }[];

test('foldKey agrees with the SQL fixture', () => {
  for (const { text, key } of fixtures) assert.equal(foldKey(text), key, text);
});

test('singular: English and French plurals meet their singular', () => {
  for (const [a, b] of [['berries', 'berry'], ['orties', 'ortie'], ['tomatoes', 'tomato'], ['oeufs', 'oeuf'],
    ['poireaux', 'poireau'], ['pies', 'pie'], ['cerises', 'cerise']]) assert.equal(singular(a), singular(b), `${a} / ${b}`);
  assert.equal(singular('jus'), 'jus');
  assert.equal(singular('cress'), 'cress');
  assert.equal(matchKey('Tomates cerises'), matchKey('tomate cerise'));
});
