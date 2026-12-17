import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanCode, CODE_LENGTH, formatCode, isCompleteCode } from '../invite.ts';

test('invite codes: typed or pasted, only the code\'s own characters are kept', () => {
  assert.equal(cleanCode('abcde-fghjk'), 'ABCDEFGHJK');
  assert.equal(cleanCode(' ABCDE FGHJK '), 'ABCDEFGHJK');
  // I, L, O, 0 and 1 are never in a code.
  assert.equal(cleanCode('ILO01ABC'), 'ABC');
  assert.equal(cleanCode('ABCDEFGHJKMNPQ').length, CODE_LENGTH);
});

test('invite codes read in groups of five', () => {
  assert.equal(formatCode('ABCDEFGHJK'), 'ABCDE-FGHJK');
  assert.equal(formatCode('ABC'), 'ABC');
  assert.equal(formatCode(''), '');
});

test('isCompleteCode: ten characters, or six for codes made before the change', () => {
  assert.equal(isCompleteCode('ABCDEFGHJK'), true);
  assert.equal(isCompleteCode('ABCDEF'), true);
  assert.equal(isCompleteCode('ABCDEFG'), false);
});
