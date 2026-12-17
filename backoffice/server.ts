// The back office: a local web page to browse the database and change it
// carefully. Run `npm start` in backoffice/ and open the address it prints.
//
// It listens on this machine only (127.0.0.1), answers only requests for
// localhost (no DNS rebinding), and every API call needs the token in the
// printed address, so no other site open in the browser can use it.

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFileSync } from 'node:fs';
import { timingSafeEqual } from 'node:crypto';
import { loadConfig, type Config } from './lib/config.ts';
import { connectionOptions, createPool, introspect, type Pool, type Table } from './lib/db.ts';
import { GROUPS, ruleFor, updatableColumns, lockedColumns } from './lib/policy.ts';
import { counts, getTable, readRow, readRows, runSql, UserError } from './lib/browse.ts';
import { Audit, changedOnly, deleteRow, insertRow, revertUpdate, updateRow } from './lib/writes.ts';
import { accountAction, getAccount, listAccounts, type AccountAction } from './lib/accounts.ts';
import { databaseHealth, healthChecks, requestHealthCheck, supabaseApi } from './lib/health.ts';
import { cloudflareHealth } from './lib/cloudflare.ts';
import { usage, type UsageQuery } from './lib/usage.ts';
import { clearCache } from './lib/health.ts';
import { defaultSecretStore, envDefaults, Settings } from './lib/settings.ts';

const STATIC: Record<string, string> = {
  '/': 'index.html',
  '/app.js': 'app.js',
  '/style.css': 'style.css',
};
const TYPES: Record<string, string> = { html: 'text/html', js: 'text/javascript', css: 'text/css' };

export interface App {
  config: Config;
  pool: Pool;
  tables: Map<string, Table>;
  audit: Audit;
  settings?: Settings;
}

function tableInfo(t: Table) {
  const rule = ruleFor(t.id);
  const isTable = t.kind === 'table';
  return {
    id: t.id, schema: t.schema, name: t.name, kind: t.kind, group: rule.group, about: rule.about || t.comment || '',
    note: rule.note ?? null, rowsWhy: rule.rowsWhy ?? null, label: rule.label ?? null,
    columns: t.columns, primaryKey: t.primaryKey, foreignKeys: t.foreignKeys, triggers: t.triggers,
    referencedBy: t.referencedBy.map((r) => ({ table: r.id, columns: r.columns, refColumns: r.refColumns, onDelete: r.onDelete })),
    can: {
      update: isTable && !!rule.update && t.primaryKey.length > 0,
      insert: isTable && !!rule.insert,
      delete: isTable && !!rule.delete && t.primaryKey.length > 0,
    },
    updatable: isTable && t.primaryKey.length ? updatableColumns(t, rule) : [],
    locked: [...lockedColumns(t, rule)].filter((c) => t.columns.some((col) => col.name === c)),
  };
}

async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 2_000_000) throw new UserError('Request too large', 413);
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new UserError('Body is not JSON');
  }
}

function send(res: ServerResponse, status: number, data: unknown) {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(data));
}

function tokenOk(req: IncomingMessage, token: string) {
  const given = Buffer.from(String(req.headers['x-backoffice-token'] ?? ''));
  const want = Buffer.from(token);
  return given.length === want.length && timingSafeEqual(given, want);
}

function devOnly(app: App) {
  if (!app.config.devTools) throw new UserError('Only on a dev database.', 403);
}

export async function route(app: App, method: string, path: string, input: Record<string, unknown>) {
  const { config, pool, audit } = app;
  const parts = path.split('/').filter(Boolean).map(decodeURIComponent); // ['api', ...]
  const [, area, id, action] = parts;

  if (area === 'meta' && method === 'GET') {
    const n = await counts(pool, app.tables);
    return {
      env: config.env, target: config.target, writes: config.writes, devTools: config.devTools, groups: GROUPS,
      tables: [...app.tables.values()].map((t) => {
        const info = tableInfo(t);
        return { id: t.id, kind: t.kind, group: info.group, about: info.about, can: info.can, ...n[t.id] };
      }),
    };
  }
  if (area === 'refresh' && method === 'POST') {
    const c = await pool.connect();
    try {
      app.tables = await introspect(c);
    } finally {
      c.release();
    }
    return { ok: true };
  }
  if (area === 'tables' && id) {
    if (!action && method === 'GET') return tableInfo(getTable(app.tables, id));
    if (method !== 'POST') throw new UserError('Not found', 404);
    const commit = input.commit === true;
    switch (action) {
      case 'rows':
        return readRows(pool, app.tables, id, input);
      case 'row':
        return readRow(pool, app.tables, id, input.key as Record<string, unknown>);
      case 'update': {
        const key = input.key as Record<string, unknown>;
        const r = await updateRow(pool, app.tables, config.writes, id, key, String(input.version),
          input.changes as Record<string, unknown>, commit);
        if (commit) audit.log({ table: id, op: 'update', key, ...changedOnly(r), effects: r.effects });
        return r;
      }
      case 'delete': {
        const key = input.key as Record<string, unknown>;
        const r = await deleteRow(pool, app.tables, config.writes, id, key, String(input.version), commit);
        if (commit) audit.log({ table: id, op: 'delete', key, before: r.before, after: null, effects: r.effects });
        return r;
      }
      case 'insert': {
        const r = await insertRow(pool, app.tables, config.writes, id, input.values as Record<string, unknown>, commit);
        if (commit) {
          const t = getTable(app.tables, id);
          const key = Object.fromEntries(t.primaryKey.map((k) => [k, r.after?.[k]]));
          audit.log({ table: id, op: 'insert', key, before: null, after: r.after, effects: r.effects });
        }
        return r;
      }
    }
  }
  if (area === 'audit') {
    if (!id && method === 'GET') return audit.list();
    if (id && action === 'revert' && method === 'POST') {
      const entry = audit.get(id);
      if (!entry) throw new UserError('No such change', 404);
      const commit = input.commit === true;
      const r = await revertUpdate(pool, app.tables, config.writes, entry, commit);
      if (commit) audit.log({ table: entry.table, op: 'update', key: entry.key, ...changedOnly(r), effects: r.effects, revertOf: entry.id });
      return r;
    }
  }
  if (area === 'accounts') {
    devOnly(app);
    if (!id && method === 'POST') return listAccounts(pool, input.search as string | undefined);
    if (id && !action && method === 'GET') return getAccount(pool, id);
    if (id && action === 'action' && method === 'POST') {
      const what = input.action as AccountAction;
      const note = await accountAction(pool, id, what);
      audit.log({ table: 'accounts', op: 'account', key: { user_id: id }, before: null, after: { action: what }, effects: [], note });
      return { ok: true, note };
    }
  }
  // The dashboard: statistics and counts only, so available on prod too.
  if (area === 'health') {
    if (id === 'checks' && method === 'GET') return healthChecks(pool);
    if (id === 'run' && method === 'POST') return requestHealthCheck(pool);
    if (id === 'database' && method === 'GET') return databaseHealth(pool, config);
    if (id === 'supabase' && method === 'GET') return supabaseApi(config);
    if (id === 'cloudflare' && method === 'GET') return cloudflareHealth(config);
  }
  if (area === 'settings' && app.settings) {
    if (!id && method === 'GET') return app.settings.view();
    if (!id && method === 'POST') {
      await app.settings.save((input.changes ?? {}) as Record<string, unknown>);
      app.settings.apply(config);
      clearCache();
      return app.settings.view();
    }
  }
  if (area === 'usage' && method === 'POST') return usage(pool, config, input as UsageQuery);
  if (area === 'sql' && method === 'POST') {
    devOnly(app);
    const sql = String(input.sql ?? '').trim();
    if (!sql) throw new UserError('Write a query first.');
    return runSql(connectionOptions(config), sql);
  }
  throw new UserError('Not found', 404);
}

export function handler(app: App) {
  const allowedHosts = new Set([`localhost:${app.config.port}`, `127.0.0.1:${app.config.port}`]);
  return async (req: IncomingMessage, res: ServerResponse) => {
    try {
      if (!allowedHosts.has(String(req.headers.host))) return send(res, 403, { error: 'Open the back office at localhost.' });
      const url = new URL(req.url ?? '/', 'http://localhost');
      const file = STATIC[url.pathname];
      if (file && req.method === 'GET') {
        res.writeHead(200, {
          'content-type': `${TYPES[file.split('.').pop()!]}; charset=utf-8`,
          'cache-control': 'no-store',
          'content-security-policy': "default-src 'self'; style-src 'self'; img-src 'self' data:; frame-ancestors 'none'",
          'x-content-type-options': 'nosniff',
        });
        return res.end(readFileSync(new URL(`./public/${file}`, import.meta.url)));
      }
      if (!url.pathname.startsWith('/api/')) return send(res, 404, { error: 'Not found' });
      if (!tokenOk(req, app.config.token)) return send(res, 401, { error: 'Open the address the server printed (it carries the access token).' });
      const input = req.method === 'POST' ? await body(req) : Object.fromEntries(url.searchParams);
      send(res, 200, await route(app, req.method ?? 'GET', url.pathname, input));
    } catch (e) {
      const err = e as Error & { status?: number; code?: string; detail?: string; hint?: string };
      // Postgres refusing a value (a check, a type, a foreign key, a trigger) is the user's to fix.
      const status = err.status ?? (err.code && /^(22|23|P0|42)/.test(err.code) ? 400 : 500);
      if (status === 500) console.error(err);
      send(res, status, { error: err.message, detail: err.detail ?? null, hint: err.hint ?? null, code: err.code ?? null });
    }
  };
}

export async function start(config = loadConfig()) {
  const pool = createPool(config);
  const c = await pool.connect().catch((e) => {
    throw new Error(`Couldn't connect to the database (${config.target}): ${e.message}`);
  });
  let tables: Map<string, Table>;
  try {
    tables = await introspect(c);
  } finally {
    c.release();
  }
  const dir = new URL('./', import.meta.url);
  const settings = await new Settings(new URL('settings.local.json', dir).pathname, defaultSecretStore(dir), envDefaults(process.env)).load();
  settings.apply(config);
  const app: App = { config, pool, tables, audit: new Audit(config.auditFile, config.target), settings };
  const server = createServer(handler(app));
  await new Promise<void>((resolve) => server.listen(config.port, '127.0.0.1', resolve));
  return { app, server };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    const { app } = await start();
    const { env, target, writes, port, token } = app.config;
    console.log(`\nBack office for ${target} (${env}${writes ? '' : ', read-only'}), ${app.tables.size} tables.`);
    console.log(`Open: http://localhost:${port}/#token=${token}\n`);
  } catch (e) {
    console.error((e as Error).message);
    process.exit(1);
  }
}
