// Back office tests. The config tests need nothing; the others need the
// database npm run test:sql builds (DATABASE_URL, e.g.
// postgresql://postgres:postgres@localhost/dineamite_test) and are skipped without it.

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { envFor, projectRef } from '../lib/config.ts';
import { createPool, introspect, connectionOptions, type Pool, type Table } from '../lib/db.ts';
import { RULES, updatableColumns, lockedColumns } from '../lib/policy.ts';
import { readRow, readRows, runSql } from '../lib/browse.ts';
import { deleteRow, insertRow, updateRow, revertUpdate } from '../lib/writes.ts';
import type { Config } from '../lib/config.ts';
import { cronInterval, databaseHealth, healthChecks, historyShape, requestHealthCheck } from '../lib/health.ts';
import { usage } from '../lib/usage.ts';
import { opClass } from '../lib/cloudflare.ts';
import { Settings, type SecretStore } from '../lib/settings.ts';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const DEV_REF = 'grvkstzctekisscvfroy';
const known = { [DEV_REF]: 'dev' };

describe('environment from the database address', () => {
  test('local databases are dev', () => {
    assert.equal(envFor('postgresql://postgres:pw@localhost:5432/dineamite_test', known).env, 'dev');
    assert.equal(envFor('postgresql://u@127.0.0.1/db', known).env, 'dev');
    assert.equal(envFor('postgresql:///db?host=/var/run/postgresql', known).env, 'dev');
  });
  test('the listed Supabase project is dev, direct or through the pooler', () => {
    assert.equal(envFor(`postgresql://postgres:pw@db.${DEV_REF}.supabase.co:5432/postgres`, known).env, 'dev');
    const pooler = `postgresql://postgres.${DEV_REF}:pw@aws-0-eu-west-3.pooler.supabase.com:5432/postgres`;
    assert.equal(projectRef(new URL(pooler)), DEV_REF);
    assert.deepEqual(envFor(pooler, known), { env: 'dev', target: DEV_REF });
  });
  test('any other project or host is prod', () => {
    assert.equal(envFor('postgresql://postgres.abcdefghijklmnopqrst:pw@aws-0-eu-west-3.pooler.supabase.com:5432/postgres', known).env, 'prod');
    assert.equal(envFor('postgresql://postgres:pw@db.abcdefghijklmnopqrst.supabase.co/postgres', known).env, 'prod');
    assert.equal(envFor('postgresql://postgres:pw@db.example.com/postgres', known).env, 'prod');
  });
  test('a dev ref in a non-Supabase host does not count', () => {
    assert.equal(envFor(`postgresql://postgres.${DEV_REF}:pw@evil.example.com/postgres`, known).env, 'prod');
  });
});

describe('TLS to the database', () => {
  const cfg = (databaseUrl: string, ca?: string) =>
    ({ databaseUrl, ...envFor(databaseUrl, known), ca }) as unknown as Config;
  const prodUrl = 'postgresql://postgres.abcdefghijklmnopqrst:pw@aws-0-eu-west-3.pooler.supabase.com:5432/postgres';
  test('prod without a CA is refused', () => {
    assert.throws(() => connectionOptions(cfg(prodUrl)), /BACKOFFICE_DB_CA/);
  });
  test('prod with a CA verifies the certificate', () => {
    assert.deepEqual(connectionOptions(cfg(prodUrl, 'PEM')).ssl, { ca: 'PEM' });
  });
  test('a local database needs no TLS', () => {
    assert.equal(connectionOptions(cfg('postgresql://postgres@localhost/dineamite_test')).ssl, undefined);
  });
});

const url = process.env.DATABASE_URL;

describe('against the test database', { skip: !url && 'DATABASE_URL not set' }, () => {
  let pool: Pool;
  let tables: Map<string, Table>;
  const config = { databaseUrl: url!, env: 'dev' } as Config;

  before(async () => {
    pool = createPool(config);
    const c = await pool.connect();
    tables = await introspect(c);
    c.release();
  });
  after(() => pool.end());

  test('every table rule names tables and columns that exist', async () => {
    for (const [id, rule] of Object.entries(RULES)) {
      const t = tables.get(id);
      assert.ok(t, `RULES.${id}: no such table`);
      const names = new Set(t.columns.map((c) => c.name));
      for (const c of rule.columns ?? []) assert.ok(names.has(c), `RULES.${id}.columns: no column ${c}`);
      if (rule.label) assert.ok(names.has(rule.label), `RULES.${id}.label: no column ${rule.label}`);
      if (rule.rows) await pool.query(`select (${rule.rows}) from ${t.schema}.${t.name} t limit 1`);
      if (rule.update) assert.ok(updatableColumns(t, rule).length, `RULES.${id}: update allowed but no column is`);
    }
  });

  test('ownership, keys and foreign keys are never updatable', () => {
    for (const t of tables.values()) {
      const rule = RULES[t.id];
      if (!rule?.update) continue;
      const cols = updatableColumns(t, rule);
      for (const c of ['household_id', 'user_id', 'owner_id', 'id', ...t.primaryKey]) {
        assert.ok(!cols.includes(c), `${t.id}.${c} is updatable`);
      }
      const locked = lockedColumns(t, rule);
      for (const fk of t.foreignKeys) for (const c of fk.columns) {
        if (!rule.columns?.includes(c)) assert.ok(locked.has(c), `${t.id}.${c} (foreign key) is not locked`);
      }
    }
  });

  async function first(table: string, where = 'true') {
    const { rows } = await pool.query(`select * from public.${table} t where ${where} limit 1`);
    assert.ok(rows.length, `no ${table} row (${where}) in the test database`);
    return rows[0];
  }

  test('reads a page with labels and a total', async () => {
    const r = await readRows(pool, tables, 'recipes', { filters: [{ column: 'household_id', op: 'null' }], limit: 5 });
    assert.equal(r.rows.length, 5);
    assert.ok(r.total! > 1000);
    assert.match(r.rows[0].version, /^[0-9a-f]{32}$/);
  });

  test('a preview runs and rolls back; applying needs the loaded version', async () => {
    const product = await first('products', 't.household_id is null');
    const key = { id: product.id };
    const { version } = await readRow(pool, tables, 'products', key);
    const preview = await updateRow(pool, tables, true, 'products', key, version, { name_en: 'Backoffice test' }, false);
    assert.equal(preview.applied, false);
    assert.equal(preview.after!.name_en, 'Backoffice test');
    assert.equal((await first('products', `t.id = '${product.id}'`)).name_en, product.name_en);

    const applied = await updateRow(pool, tables, true, 'products', key, version, { name_en: 'Backoffice test' }, true);
    assert.equal((await first('products', `t.id = '${product.id}'`)).name_en, 'Backoffice test');
    await assert.rejects(
      updateRow(pool, tables, true, 'products', key, version, { name_en: 'Again' }, true),
      /changed since you loaded it/,
    );
    // Undo, as the Changes page does.
    await revertUpdate(pool, tables, true, {
      id: 'x', at: '', target: '', table: 'products', op: 'update', key, effects: [],
      before: { name_en: applied.before!.name_en }, after: { name_en: 'Backoffice test' },
    }, true);
    assert.equal((await first('products', `t.id = '${product.id}'`)).name_en, product.name_en);
  });

  test('locked columns, read-only tables and seed recipes are refused', async () => {
    const item = await first('grocery_items');
    const v = (await readRow(pool, tables, 'grocery_items', { id: item.id })).version;
    await assert.rejects(updateRow(pool, tables, true, 'grocery_items', { id: item.id }, v, { household_id: null }, false), /can't be changed/);
    const deck = await first('decks');
    const dv = (await readRow(pool, tables, 'decks', { id: deck.id })).version;
    await assert.rejects(updateRow(pool, tables, true, 'decks', { id: deck.id }, dv, { status: 'closed' }, false), /read-only/);
    const seed = await first('recipes', 't.household_id is null');
    const s = await readRow(pool, tables, 'recipes', { id: seed.id });
    assert.deepEqual(s.editable, []);
    await assert.rejects(updateRow(pool, tables, true, 'recipes', { id: seed.id }, s.version, { title: 'x' }, false), /Seed library/);
    await assert.rejects(deleteRow(pool, tables, true, 'recipes', { id: seed.id }, s.version, false), /Seed library/);
  });

  test('a bad value is refused by Postgres, not saved', async () => {
    const item = await first('grocery_items');
    const v = (await readRow(pool, tables, 'grocery_items', { id: item.id })).version;
    await assert.rejects(updateRow(pool, tables, true, 'grocery_items', { id: item.id }, v, { aisle: 'nowhere' }, true), /enum/);
  });

  test('a delete preview reports cascades and deletes nothing', async () => {
    const recipe = await first('recipes',
      't.household_id is not null and exists (select 1 from public.recipe_ingredients i where i.recipe_id = t.id)');
    const { version } = await readRow(pool, tables, 'recipes', { id: recipe.id });
    const r = await deleteRow(pool, tables, true, 'recipes', { id: recipe.id }, version, false);
    assert.ok(r.effects.some((e) => e.table === 'recipe_ingredients' && e.deleted > 0));
    await first('recipes', `t.id = '${recipe.id}'`);
  });

  test('with writes off (prod), nothing commits, previews still run', async () => {
    const product = await first('products', 't.household_id is null');
    const { version } = await readRow(pool, tables, 'products', { id: product.id });
    await updateRow(pool, tables, false, 'products', { id: product.id }, version, { name_en: 'x' }, false);
    await assert.rejects(updateRow(pool, tables, false, 'products', { id: product.id }, version, { name_en: 'x' }, true), /Writes are off/);
    await assert.rejects(insertRow(pool, tables, false, 'product_regions', {}, true), /Writes are off/);
  });

  test('the SQL console reads and cannot write', async () => {
    const opts = connectionOptions(config);
    const r = await runSql(opts, 'select count(*) from public.recipes');
    assert.equal(r.rows.length, 1);
    for (const sql of [
      'delete from public.ai_cache',
      'commit; delete from public.ai_cache',
      'set transaction read write',
      "do $$ begin perform set_config('transaction_read_only', 'off', true); delete from public.ai_cache; end $$",
    ]) {
      await assert.rejects(runSql(opts, sql), undefined, sql);
    }
  });

  describe('dashboard', () => {
    // People made in 2001, far from any other test's rows: two real, one dev by email, one test account.
    const ids = { real1: '', real2: '', dev: '', test: '' };
    const dash = { ...config, devEmails: ['@dev.example'], supabasePlan: 'free' } as Config;
    before(async () => {
      for (const [k, email, day] of [
        ['real1', 'one@people.example', '2001-03-05'], ['real2', 'two@people.example', '2001-03-20'],
        ['dev', 'me@dev.example', '2001-03-06'], ['test', 'tester@people.example', '2001-04-02'],
      ] as const) {
        const { rows } = await pool.query(`insert into auth.users (email) values ($1) returning id`, [email]);
        ids[k] = rows[0].id;
        await pool.query(`insert into public.profiles (id, first_name, created_at) values ($1, 'x', $2::date + time '12:00') on conflict (id) do update set created_at = excluded.created_at`, [ids[k], day]);
      }
      await pool.query(`insert into public.test_accounts (user_id) values ($1)`, [ids.test]);
      await pool.query(`insert into public.households (name, owner_id, created_at) values ('Real', $1, '2001-03-21 10:00'), ('Dev', $2, '2001-03-07 10:00')`, [ids.real2, ids.dev]);
      await pool.query(`insert into public.health_checks (run_id, checked_at, service, name, status, latency_ms, http_status, error) values
        (gen_random_uuid(), now() - interval '20 minutes', 'Test', 'probe', 'up', 100, 200, null),
        (gen_random_uuid(), now() - interval '10 minutes', 'Test', 'probe', 'down', 50, 503, 'HTTP 503')`);
    });
    after(async () => {
      await pool.query(`delete from public.health_checks where service = 'Test'`);
      await pool.query(`delete from public.households where owner_id = any($1::uuid[])`, [Object.values(ids)]);
      await pool.query(`delete from public.test_accounts where user_id = any($1::uuid[])`, [Object.values(ids)]);
      await pool.query(`delete from auth.users where id = any($1::uuid[])`, [Object.values(ids)]);
    });

    test('usage counts real accounts and households per period, without dev ones', async () => {
      const u = await usage(pool, dash, { from: '2001-03-01', to: '2001-04-30', bucket: 'month', tz: 'UTC' });
      assert.deepEqual(u.accounts.series, [{ start: '2001-03-01', n: 2 }, { start: '2001-04-01', n: 0 }]);
      assert.equal(u.accounts.total, 2);
      assert.deepEqual(u.households.series, [{ start: '2001-03-01', n: 1 }, { start: '2001-04-01', n: 0 }]);
      assert.deepEqual(u.previous, { from: '2000-12-30', to: '2001-02-28' }, 'the same number of days, just before');
      const days = await usage(pool, dash, { from: '2001-03-05', to: '2001-03-07', bucket: 'day', tz: 'UTC' });
      assert.deepEqual(days.accounts.series.map((p) => p.n), [1, 0, 0], 'the dev account of the 6th is left out');
      assert.ok(days.totals.listed >= 1 && days.totals.test >= 1);
      const weeks = await usage(pool, dash, { from: '2001-03-05', to: '2001-03-25', bucket: 'week', tz: 'UTC' });
      assert.deepEqual(weeks.accounts.series.map((p) => p.start), ['2001-03-05', '2001-03-12', '2001-03-19'], 'weeks start on Monday');
    });

    test('usage counts days in the given time zone', async () => {
      // 12:00 UTC on the 5th is still the 5th in Tokyo (21:00), and in Honolulu (02:00) too.
      const tokyo = await usage(pool, dash, { from: '2001-03-05', to: '2001-03-05', bucket: 'day', tz: 'Asia/Tokyo' });
      assert.equal(tokyo.accounts.total, 1);
      const kiritimati = await usage(pool, dash, { from: '2001-03-06', to: '2001-03-06', bucket: 'day', tz: 'Pacific/Kiritimati' });
      assert.equal(kiritimati.accounts.total, 1, '12:00 UTC on the 5th is the 6th at UTC+14');
    });

    test('usage refuses bad input', async () => {
      await assert.rejects(usage(pool, dash, { bucket: 'year' as never }), /bucket/);
      await assert.rejects(usage(pool, dash, { from: '5 March' }), /YYYY-MM-DD/);
      await assert.rejects(usage(pool, dash, { tz: 'Mars/Olympus' }), /time zone/);
      await assert.rejects(usage(pool, dash, { from: '2001-03-05', to: '2001-03-01' }), /after/);
      await assert.rejects(usage(pool, dash, { from: '1990-01-01', to: '2001-01-01', bucket: 'day' }), /longer step/);
    });

    test('health checks: the latest result, hourly worst status and uptime per check', async () => {
      const h = await healthChecks(pool);
      assert.equal(h.installed, true);
      const c = (h.checks as Record<string, unknown>[]).find((x) => x.service === 'Test' && x.name === 'probe')!;
      assert.equal(c.status, 'down');
      assert.equal(c.error, 'HTTP 503');
      // No pg_cron here: the interval comes from the runs of the week (two), so the history is by day.
      assert.equal(h.history!.bucket, 'day');
      assert.deepEqual(c.uptime, [50, 50]);
      assert.ok((c.cells as { status: string }[]).some((x) => x.status === 'down'));
    });

    test('check now says why it can’t run without pg_net', async () => {
      const r = await requestHealthCheck(pool);
      assert.equal(r.requested, false);
      assert.ok(r.why);
    });

    test('database health reads without extensions', async () => {
      const d = await databaseHealth(pool, dash);
      assert.ok(d.size > 0);
      assert.ok(d.connections.max > 0);
      assert.ok(d.tables.length > 0);
      assert.equal(d.limits.db, 500 * 1024 ** 2);
    });
  });
});

describe('Cloudflare R2 operation classes', () => {
  test('writes are A, reads are B, deletes are free', () => {
    assert.equal(opClass('PutObject'), 'A');
    assert.equal(opClass('ListObjects'), 'A');
    assert.equal(opClass('GetObject'), 'B');
    assert.equal(opClass('HeadObject'), 'B');
    assert.equal(opClass('DeleteObject'), 'free');
  });
});

describe('how often the checks run', () => {
  test('minutes between runs, from the cron schedule', () => {
    assert.equal(cronInterval('*/10 * * * *'), 10);
    assert.equal(cronInterval('* * * * *'), 1);
    assert.equal(cronInterval('7 * * * *'), 60);
    assert.equal(cronInterval('0 */6 * * *'), 360);
    assert.equal(cronInterval('17 6 * * *'), 1440);
    assert.equal(cronInterval('0 6,18 * * *'), 720);
    assert.equal(cronInterval('0 6 * * 1'), null);
    assert.equal(cronInterval('nonsense'), null);
  });
  test('frequent checks are shown by hour, daily ones by day', () => {
    assert.equal(historyShape(10).bucket, 'hour');
    assert.deepEqual(historyShape(10).windows.map((w) => w.label), ['24 h', '7 d']);
    assert.equal(historyShape(1440).bucket, 'day');
    assert.deepEqual(historyShape(1440).windows.map((w) => w.label), ['7 d', '30 d']);
  });
});

describe('dashboard settings', () => {
  const memory = (): SecretStore & { data: Map<string, string> } => {
    const data = new Map<string, string>();
    return {
      kind: 'keychain', data,
      get: async (k) => data.get(k) ?? null,
      set: async (k, v) => { data.set(k, v); },
      remove: async (k) => { data.delete(k); },
    };
  };
  const make = async (env = {}) => {
    const store = memory();
    const file = join(mkdtempSync(join(tmpdir(), 'bo-settings-')), 'settings.local.json');
    return { store, file, settings: await new Settings(file, store, env).load() };
  };
  const TOKEN = 'sbp_fc0123456789abcdef0123456789abcd';

  test('tokens go to the secret store, never to the file or the page', async () => {
    const { store, file, settings } = await make();
    await settings.save({ supabaseAccessToken: TOKEN, cloudflareAccountId: 'ac7242ee40a8be50a6caaef4d3c064e9' });
    assert.equal(store.data.get('supabaseAccessToken'), TOKEN);
    const { readFileSync } = await import('node:fs');
    assert.ok(!readFileSync(file, 'utf8').includes(TOKEN), 'not in settings.local.json');
    const view = JSON.stringify(settings.view());
    assert.ok(!view.includes(TOKEN), 'not in what the page sees');
    assert.match(view, /…abcd/);
  });

  test('applied to the config; .env is the fallback; removing goes back to it', async () => {
    const { settings } = await make({ cloudflareApiToken: 'env-token-0123456789abcdef', devEmails: 'a@b.example' });
    const config = {} as Config;
    settings.apply(config);
    assert.equal(config.cloudflare, undefined, 'a token without an account id is not enough');
    await settings.save({ cloudflareAccountId: 'ac7242ee40a8be50a6caaef4d3c064e9', devEmails: 'Me@X.example, @team.example' });
    settings.apply(config);
    assert.equal(config.cloudflare?.token, 'env-token-0123456789abcdef');
    assert.equal(config.cloudflare?.pagesProject, 'dineamite');
    assert.deepEqual(config.devEmails, ['me@x.example', '@team.example']);
    await settings.save({ devEmails: null });
    settings.apply(config);
    assert.deepEqual(config.devEmails, ['a@b.example']);
    assert.equal((settings.view().devEmails as { source: string }).source, 'env');
  });

  test('bad values are refused and nothing is saved', async () => {
    const { store, settings } = await make();
    await assert.rejects(settings.save({ supabaseAccessToken: TOKEN, cloudflareAccountId: 'nope' }), /32 hexadecimal/);
    assert.equal(store.data.size, 0, 'the valid token in the same save was not kept either');
    await assert.rejects(settings.save({ supabasePlan: 'enterprise' }), /free or pro/);
    await assert.rejects(settings.save({ supabaseAccessToken: 'has a space in it 1234567890' }), /token/);
    await assert.rejects(settings.save({ devEmails: 'not-an-email' }), /email/);
    await assert.rejects(settings.save({ somethingElse: 'x' }), /Unknown setting/);
  });
});
