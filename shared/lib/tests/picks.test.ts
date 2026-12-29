import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isLike, mergeSwipes, orderPicks, ownDeckEnd, putOnDay } from '../picksLogic.ts';

test('a like is a yes or a must-have', () => {
  assert.deepEqual((['yes', 'must', 'pass'] as const).map(isLike), [true, true, false]);
});

test('must-haves first, then the best score, then the deck order', () => {
  const p = (id: string, verdict: 'yes' | 'must', score: number, position: number) => ({ id, verdict, score, position });
  const order = orderPicks([p('a', 'yes', 0.9, 1), p('b', 'yes', 0.5, 4), p('c', 'must', 0.2, 3), p('d', 'yes', 0.5, 2)]);
  assert.deepEqual(order.map((x) => x.id), ['c', 'a', 'd', 'b']);
});

test('one dinner a day: the second dish takes the day', () => {
  let days = putOnDay(new Map(), 'gnocchi', '2026-12-30');
  days = putOnDay(days, 'saag', '2026-12-31');
  days = putOnDay(days, 'gnocchi', '2027-01-01');
  assert.deepEqual([...days], [['saag', '2026-12-31'], ['gnocchi', '2027-01-01']]);
  days = putOnDay(days, 'thai', '2026-12-31');
  assert.deepEqual([...days], [['gnocchi', '2027-01-01'], ['thai', '2026-12-31']]);
});

const swipe = (recipe_id: string, verdict: 'yes' | 'must' | 'pass') => ({ recipe_id, verdict });

test('this screen\'s swipes go over the server\'s, and one taken back is gone', () => {
  const merged = mergeSwipes([swipe('a', 'yes'), swipe('b', 'pass')], new Map([['b', null], ['c', 'must' as const]]), swipe);
  assert.deepEqual(merged, [swipe('a', 'yes'), swipe('c', 'must')]);
  // The server has caught up: not counted twice.
  assert.deepEqual(mergeSwipes([swipe('c', 'must')], new Map([['c', 'must' as const]]), swipe), [swipe('c', 'must')]);
});

test('a deck for one ends as on_swipe() ends it', () => {
  assert.equal(ownDeckEnd(3, [swipe('a', 'yes'), swipe('b', 'yes')]), null);
  assert.deepEqual(ownDeckEnd(2, [swipe('a', 'pass'), swipe('b', 'pass')]), { status: 'no_match', dinner: null });
  assert.deepEqual(ownDeckEnd(2, [swipe('a', 'pass'), swipe('b', 'must')]), { status: 'matched', dinner: 'b' });
  assert.deepEqual(ownDeckEnd(2, [swipe('a', 'yes'), swipe('b', 'must')]), { status: 'open', dinner: null });
});
