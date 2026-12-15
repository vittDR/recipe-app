// Checks that the database's conversion engine, public.amount_in()
// (migrations/20270104000001_amounts.sql), reads every amount the way the
// apps' amountIn() does (logic/measures.ts), in both systems, and that the
// catalogue's weights per cup match logic/density.ts. Run it after changing
// either side:
//   PGDATABASE=<db or connection URL> node scripts/check-amounts.ts
// Cases: every line of every recipe in the database, and a grid of amounts in
// each unit, of ingredients with and without a weight per cup, scaled.

import { execFileSync } from 'node:child_process';
import { GRAMS_PER_CUP } from '../supabase/functions/_shared/logic/density.ts';
import { amountIn } from '../supabase/functions/_shared/logic/measures.ts';
import { KNOWN_UNITS } from '../supabase/functions/_shared/logic/units.ts';

const db = process.env.PGDATABASE ?? 'dineamite_test';
const psql = (sql: string) => execFileSync('psql', ['-At', '-v', 'ON_ERROR_STOP=1', '-d', db, '-f', '-'], { input: sql, encoding: 'utf8', maxBuffer: 1 << 28 });
const json = <T>(sql: string): T => JSON.parse(psql(sql));

let failures = 0;
const fail = (msg: string) => { failures++; if (failures <= 40) console.log(msg); };

// Weights per cup.
const dens = json<{ name: string; grams_per_cup: number | null }[]>(
  "select coalesce(json_agg(json_build_object('name', name, 'grams_per_cup', grams_per_cup)), '[]') from public.ingredient_catalog",
);
const inDb = new Map(dens.map((d) => [d.name, d.grams_per_cup]));
for (const [name, g] of Object.entries(GRAMS_PER_CUP)) {
  if (inDb.get(name) !== g) fail(`grams per cup of ${name}: density.ts ${g}, database ${inDb.get(name)}`);
}
for (const d of dens) if (d.grams_per_cup !== null && GRAMS_PER_CUP[d.name] === undefined) fail(`grams per cup of ${d.name}: only in the database`);

// Cases: (quantity as text, as the apps receive it; unit; ingredient).
type Case = { q: string | null; u: string | null; n: string | null };
const lines = json<Case[]>(
  "select coalesce(json_agg(distinct jsonb_build_object('q', quantity::text, 'u', unit, 'n', name)), '[]') from public.recipe_ingredients",
);
const names = ['flour', 'sugar', 'butter', 'ginger', 'salt', 'parsley', 'onion', 'chicken thigh', 'milk', 'cheddar', 'cumin', 'unknown thing', null];
const quantities = [0.05, 0.1, 0.125, 0.2, 0.25, 1 / 3, 0.4, 0.5, 0.6, 2 / 3, 0.75, 0.9, 1, 1.2, 1.25, 1.4, 1.5, 1.75, 2, 2.5, 3, 3.5, 4, 4.2, 5, 6, 7.5, 8, 10, 12, 14, 15, 16, 20, 25, 30, 33, 50, 75, 100, 125, 150, 180, 200, 250, 263, 300, 400, 450, 500, 750, 900, 1000, 1200, 1500, 2000, 2500, 4000, 5000];
const grid: Case[] = KNOWN_UNITS.flatMap((u) => names.flatMap((n) => quantities.map((q) => ({ q: String(q), u, n }))));
const odd: Case[] = [{ q: null, u: 'g', n: 'flour' }, { q: '2', u: null, n: 'onion' }, { q: '1', u: 'poignée', n: 'parsley' }, { q: '0', u: 'cup', n: 'flour' }, { q: '1', u: ' Cup ', n: 'flour' }];
const cases = [...lines, ...grid, ...odd];

const rows = json<{ m: { quantity: number | null; unit: string | null }; us: { quantity: number | null; unit: string | null } }[]>(`
  select json_agg(json_build_object('m', public.amount_in(c.q::double precision, c.u, c.n, 'metric'), 'us', public.amount_in(c.q::double precision, c.u, c.n, 'us')) order by c.i)
  from jsonb_to_recordset($cases$${JSON.stringify(cases.map((c, i) => ({ ...c, i })))}$cases$::jsonb) as c(q text, u text, n text, i int);
`);

const same = (a: { quantity: number | null; unit: string | null }, b: { quantity: number | null; unit: string | null }) =>
  a.unit === b.unit && (a.quantity === b.quantity || (a.quantity !== null && b.quantity !== null && Math.abs(a.quantity - b.quantity) < 1e-9));
cases.forEach((c, i) => {
  const q = c.q === null ? null : Number(c.q);
  for (const system of ['metric', 'us'] as const) {
    const ts = amountIn(system, q, c.u, c.n);
    const sql = rows[i][system === 'us' ? 'us' : 'm'];
    if (!same(ts, sql)) fail(`${system}: ${c.q} ${c.u} ${c.n}: apps ${ts.quantity} ${ts.unit}, database ${sql.quantity} ${sql.unit}`);
  }
});

console.log(`${cases.length} amounts (${lines.length} from recipes) in both systems, ${Object.keys(GRAMS_PER_CUP).length} weights per cup: ${failures} differences`);
process.exit(failures ? 1 : 0);
