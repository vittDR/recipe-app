// The amounts the apps' amountIn() (logic/measures.ts) and the database's
// amount_in() must read the same way, in both systems: supabase/tests/fixtures/amounts.json.
// amounts_parity_test.sql holds the SQL to the same expected amounts.
// UPDATE_AMOUNT_FIXTURES=1 rewrites them from measures.ts (check the diff).
// scripts/check-amounts.ts compares every recipe line against a live database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { amountIn } from '../measures.ts';

interface Amount { quantity: number | null; unit: string | null }
interface Case {
  q: string | null;
  u: string | null;
  n: string | null;
  expected?: { metric: Amount; us: Amount };
}

const FILE = new URL('../../../../tests/fixtures/amounts.json', import.meta.url);
const fixtures = JSON.parse(readFileSync(FILE, 'utf8')) as { about: string; cases: Case[] };

const r6 = (x: number | null) => (x == null ? null : Math.round(x * 1e6) / 1e6);
function run(c: Case) {
  const q = c.q === null ? null : Number(c.q);
  const read = (system: 'metric' | 'us') => {
    const a = amountIn(system, q, c.u, c.n);
    return { quantity: r6(a.quantity), unit: a.unit };
  };
  return { metric: read('metric'), us: read('us') };
}

if (process.env.UPDATE_AMOUNT_FIXTURES) {
  for (const c of fixtures.cases) c.expected = run(c);
  writeFileSync(FILE, JSON.stringify(fixtures, null, 2) + '\n');
}

for (const c of fixtures.cases) {
  test(`amounts parity: ${c.q} ${c.u} ${c.n}`, () => {
    assert.ok(c.expected, 'no expected amounts: run with UPDATE_AMOUNT_FIXTURES=1');
    assert.deepEqual(run(c), c.expected);
  });
}

test('amounts parity: the cases cover what the SQL has to agree on', () => {
  const all = fixtures.cases.map(run);
  assert.ok(fixtures.cases.length >= 40);
  const usUnits = new Set(all.map((x) => x.us.unit));
  for (const u of ['cup', 'tbsp', 'tsp', 'oz', 'lb']) assert.ok(usUnits.has(u), `a US amount in ${u}`);
  const metricUnits = new Set(all.map((x) => x.metric.unit));
  for (const u of ['g', 'ml']) assert.ok(metricUnits.has(u), `a metric amount in ${u}`);
  assert.ok(fixtures.cases.some((c) => c.q === null), 'no quantity');
  assert.ok(fixtures.cases.some((c) => c.u === null), 'no unit');
  assert.ok(fixtures.cases.some((c) => c.n === null), 'no ingredient');
});
