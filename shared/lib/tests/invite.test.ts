import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanCode, CODE_LENGTH } from '../invite.ts';

test('invite codes: typed or pasted, only the code\'s own characters are kept', () => {
  assert.equal(CODE_LENGTH, 6);
  assert.equal(cleanCode('abc-def'), 'ABCDEF');
  assert.equal(cleanCode(' ABC DEF '), 'ABCDEF');
  // I, L, O, 0 and 1 are never in a code.
  assert.equal(cleanCode('ILO01ABC'), 'ABC');
});

test('invite codes: a ten-character code sent before the change keeps its first six', () => {
  assert.equal(cleanCode('ABCDE-FGHJK'), 'ABCDEF');
});
