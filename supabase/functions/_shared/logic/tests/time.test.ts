import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, DAY_MS, daysBetween, decay, isIsoDate } from '../time.ts';
import { foldKey } from '../text.ts';

test('isIsoDate takes real calendar dates only', () => {
  assert.ok(isIsoDate('2026-12-10'));
  assert.ok(isIsoDate('2028-02-29'));
  assert.ok(!isIsoDate('2026-13-01'));
  assert.ok(!isIsoDate('2026-02-30'));
  assert.ok(!isIsoDate('2026-1-01'));
  assert.ok(!isIsoDate(20261210));
  assert.ok(!isIsoDate(undefined));
});

test('days between dates and days added, across DST and year ends', () => {
  assert.equal(daysBetween('2026-03-28', '2026-03-30'), 2);
  assert.equal(daysBetween('2026-10-26', '2026-10-24'), -2);
  assert.equal(addDays('2026-12-30', 3), '2027-01-02');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
});

test('decay halves every half-life and never grows', () => {
  assert.equal(decay(0, 30), 1);
  assert.equal(decay(30, 30), 0.5);
  assert.equal(decay(-5, 30), 1);
  assert.equal(DAY_MS, 86_400_000);
});

test('foldKey: lowercase, ligatures spelled out, no accents or punctuation', () => {
  assert.equal(foldKey('Œufs brouillés (x2)'), 'oeufs brouilles x2');
  assert.equal(foldKey('  Ex-æquo!  '), 'ex aequo');
});
