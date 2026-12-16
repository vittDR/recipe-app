// Changing rows: update, insert, delete, each previewed before it's applied.
//
// A preview runs the change for real, with the table's triggers and the
// database's cascades, then rolls back. What it reports (the row after, and
// every other table the change touched) is therefore what applying it does.
// Applying runs it again and commits, only if the row is still the version
// the editor loaded (an md5 of the whole row), so a change made meanwhile by
// the app is never overwritten.

import { appendFileSync, readFileSync, existsSync } from 'node:fs';
import { ident, qname, writeTx, type Client, type Pool, type Table } from './db.ts';
import { ruleFor, updatableColumns } from './policy.ts';
import { bind, getColumn, getTable, keyWhere, UserError } from './browse.ts';

export interface Effect {
  table: string;
  inserted: number;
  updated: number;
  deleted: number;
}

export interface WriteResult {
  applied: boolean;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  /** Rows touched in every table, by triggers and cascades, the change itself left out. */
  effects: Effect[];
}

export interface AuditEntry {
  id: string;
  at: string;
  target: string;
  table: string;
  op: 'update' | 'insert' | 'delete' | 'account';
  key: Record<string, unknown> | null;
  /** update: the changed columns only. */
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  effects: Effect[];
  note?: string;
  revertOf?: string;
}

type Stats = Map<string, { ins: number; upd: number; del: number }>;

async function stats(c: Client): Promise<Stats> {
  const { rows } = await c.query(
    `select schemaname, relname, n_tup_ins::int as ins, n_tup_upd::int as upd, n_tup_del::int as del
       from pg_stat_xact_user_tables where n_tup_ins + n_tup_upd + n_tup_del > 0`,
  );
  return new Map(rows.map((r) => [r.schemaname === 'public' ? r.relname : `${r.schemaname}.${r.relname}`, r]));
}

function diff(before: Stats, after: Stats, own: { table: string; op: 'ins' | 'upd' | 'del' }): Effect[] {
  const out: Effect[] = [];
  for (const [table, a] of after) {
    const b = before.get(table) ?? { ins: 0, upd: 0, del: 0 };
    const e = { table, inserted: a.ins - b.ins, updated: a.upd - b.upd, deleted: a.del - b.del };
    if (table === own.table) {
      if (own.op === 'ins') e.inserted -= 1;
      if (own.op === 'upd') e.updated -= 1;
      if (own.op === 'del') e.deleted -= 1;
    }
    if (e.inserted || e.updated || e.deleted) out.push(e);
  }
  return out.sort((x, y) => x.table.localeCompare(y.table));
}

function assertWrites(enabled: boolean) {
  if (!enabled) {
    throw new UserError('Writes are off on this database (prod). Set BACKOFFICE_PROD_WRITES=1 to allow them.', 403);
  }
}

/** Locks the row and checks it's the version the editor loaded and that the rule lets it change. */
async function lockRow(c: Client, table: Table, key: Record<string, unknown>, version: string) {
  const rule = ruleFor(table.id);
  const params: unknown[] = [];
  const { rows } = await c.query(
    `select md5(t::text) as "__v", ${rule.rows ? `(${rule.rows})` : 'true'} as "__w", t.*
       from ${qname(table.schema, table.name)} t where ${keyWhere(table, key, params)} for update`,
    params,
  );
  if (!rows.length) throw new UserError('This row no longer exists.', 409);
  const { __v, __w, ...row } = rows[0];
  if (__v !== version) throw new UserError('This row changed since you loaded it. Reload it and make your change again.', 409);
  if (!__w) throw new UserError(rule.rowsWhy ?? 'This row is read-only.', 403);
  return row as Record<string, unknown>;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export async function updateRow(
  pool: Pool, tables: Map<string, Table>, writes: boolean,
  id: string, key: Record<string, unknown>, version: string, changes: Record<string, unknown>, commit: boolean,
): Promise<WriteResult & { changed: string[] }> {
  if (commit) assertWrites(writes);
  const table = getTable(tables, id);
  const rule = ruleFor(table.id);
  if (!rule.update || table.kind !== 'table') throw new UserError(`${table.id} is read-only.`, 403);
  const allowed = new Set(updatableColumns(table, rule));
  for (const col of Object.keys(changes)) {
    getColumn(table, col);
    if (!allowed.has(col)) throw new UserError(`${col} can't be changed from here.`, 403);
  }
  return writeTx(pool, commit, async (c) => {
    const before = await lockRow(c, table, key, version);
    const changed = Object.keys(changes).filter((col) => !same(before[col], changes[col]));
    if (!changed.length) throw new UserError('Nothing changed.');
    const s0 = await stats(c);
    const params: unknown[] = [];
    const sets = changed.map((col) => `${ident(col)} = ${bind(getColumn(table, col), changes[col], params)}`);
    const { rows } = await c.query(
      `update ${qname(table.schema, table.name)} as t set ${sets.join(', ')} where ${keyWhere(table, key, params)} returning t.*`,
      params,
    );
    if (rows.length !== 1) throw new UserError(`Expected to change 1 row, would change ${rows.length}. Nothing was saved.`, 409);
    const effects = diff(s0, await stats(c), { table: table.id, op: 'upd' });
    return { applied: commit, before, after: rows[0], effects, changed };
  });
}

export async function deleteRow(
  pool: Pool, tables: Map<string, Table>, writes: boolean,
  id: string, key: Record<string, unknown>, version: string, commit: boolean,
): Promise<WriteResult> {
  if (commit) assertWrites(writes);
  const table = getTable(tables, id);
  if (!ruleFor(table.id).delete || table.kind !== 'table') throw new UserError(`Rows of ${table.id} can't be deleted from here.`, 403);
  return writeTx(pool, commit, async (c) => {
    const before = await lockRow(c, table, key, version);
    const s0 = await stats(c);
    const params: unknown[] = [];
    const { rowCount } = await c.query(
      `delete from ${qname(table.schema, table.name)} as t where ${keyWhere(table, key, params)}`, params,
    );
    if (rowCount !== 1) throw new UserError(`Expected to delete 1 row, would delete ${rowCount}. Nothing was deleted.`, 409);
    const effects = diff(s0, await stats(c), { table: table.id, op: 'del' });
    return { applied: commit, before, after: null, effects };
  });
}

export async function insertRow(
  pool: Pool, tables: Map<string, Table>, writes: boolean,
  id: string, values: Record<string, unknown>, commit: boolean,
): Promise<WriteResult> {
  if (commit) assertWrites(writes);
  const table = getTable(tables, id);
  const rule = ruleFor(table.id);
  if (!rule.insert || table.kind !== 'table') throw new UserError(`Rows can't be added to ${table.id} from here.`, 403);
  const cols = Object.keys(values).filter((k) => values[k] !== undefined);
  for (const col of cols) {
    if (getColumn(table, col).generated) throw new UserError(`${col} is computed by the database.`, 403);
  }
  return writeTx(pool, commit, async (c) => {
    const s0 = await stats(c);
    const params: unknown[] = [];
    const exprs = cols.map((col) => bind(getColumn(table, col), values[col], params));
    const { rows } = await c.query(
      cols.length
        ? `insert into ${qname(table.schema, table.name)} as t (${cols.map(ident).join(', ')}) values (${exprs.join(', ')}) returning t.*`
        : `insert into ${qname(table.schema, table.name)} as t default values returning t.*`,
      params,
    );
    if (rule.rows) {
      const p: unknown[] = [];
      const key = Object.fromEntries(table.primaryKey.map((k) => [k, rows[0][k]]));
      const { rows: ok } = await c.query(
        `select (${rule.rows}) as ok from ${qname(table.schema, table.name)} t where ${keyWhere(table, key, p)}`, p,
      );
      if (!ok[0]?.ok) throw new UserError(rule.rowsWhy ?? 'This row is read-only.', 403);
    }
    const effects = diff(s0, await stats(c), { table: table.id, op: 'ins' });
    return { applied: commit, before: null, after: rows[0], effects };
  });
}

// ---------------------------------------------------------------------------
// The audit file: one JSON line per applied change, kept next to the back office
// (git-ignored). It holds the values before and after, so an update can be undone.

export class Audit {
  file: string;
  target: string;
  constructor(file: string, target: string) {
    this.file = file;
    this.target = target;
  }

  log(entry: Omit<AuditEntry, 'id' | 'at' | 'target'>): AuditEntry {
    const at = new Date().toISOString();
    const full = { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, at, target: this.target, ...entry };
    appendFileSync(this.file, `${JSON.stringify(full)}\n`);
    return full;
  }

  /** This database's entries, newest first. */
  list(limit = 200): AuditEntry[] {
    if (!existsSync(this.file)) return [];
    return readFileSync(this.file, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l) as AuditEntry)
      .filter((e) => e.target === this.target)
      .reverse()
      .slice(0, limit);
  }

  get(id: string): AuditEntry | undefined {
    return this.list(Infinity).find((e) => e.id === id);
  }
}

/** What an applied update changed, before → after, for the audit file. */
export function changedOnly(r: WriteResult & { changed: string[] }) {
  const pick = (row: Record<string, unknown> | null) =>
    row && Object.fromEntries(r.changed.map((c) => [c, row[c]]));
  return { before: pick(r.before), after: pick(r.after) };
}

/**
 * Undoes an update from the audit file: sets the columns back, only if they
 * still hold what the update wrote (otherwise someone changed them since).
 */
export async function revertUpdate(
  pool: Pool, tables: Map<string, Table>, writes: boolean, entry: AuditEntry, commit: boolean,
) {
  if (entry.op !== 'update' || !entry.key || !entry.before || !entry.after) {
    throw new UserError('Only updates can be undone from here.');
  }
  const table = getTable(tables, entry.table);
  const params: unknown[] = [];
  const { rows } = await pool.query(
    `select md5(t::text) as v, t.* from ${qname(table.schema, table.name)} t where ${keyWhere(table, entry.key, params)}`,
    params,
  );
  if (!rows.length) throw new UserError('That row no longer exists.', 409);
  for (const [col, value] of Object.entries(entry.after)) {
    if (!same(rows[0][col], value)) {
      throw new UserError(`${col} changed again since (it is now ${JSON.stringify(rows[0][col])}). Edit the row instead.`, 409);
    }
  }
  return updateRow(pool, tables, writes, entry.table, entry.key, rows[0].v, entry.before, commit);
}
