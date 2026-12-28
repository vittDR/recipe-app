import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isLike, orderPicks, putOnDay } from '../picksLogic.ts';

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
