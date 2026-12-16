// Reading: table lists, pages of rows with filters, one row with what points to it.
// Every read runs in a read-only transaction.

import pg from 'pg';
import { ident, qname, readTx, type Client, type Pool, type Table, type Column } from './db.ts';
import { ruleFor, updatableColumns } from './policy.ts';

export interface Filter {
  column: string;
  op: 'eq' | 'neq' | 'lt' | 'gt' | 'lte' | 'gte' | 'contains' | 'null' | 'notnull' | 'has';
  value?: string;
}

export interface RowsQuery {
  filters?: Filter[];
  search?: string;
  sort?: string;
  dir?: 'asc' | 'desc';
  limit?: number;
  offset?: number;
}

export class UserError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export function getTable(tables: Map<string, Table>, id: string): Table {
  const t = tables.get(id);
  if (!t) throw new UserError(`No table ${id}`, 404);
  return t;
}

export function getColumn(table: Table, name: string): Column {
  const c = table.columns.find((c) => c.name === name);
  if (!c) throw new UserError(`No column ${name} in ${table.id}`);
  return c;
}

/** A parameter for a value of this column, and the SQL that casts it. */
export function bind(col: Column, value: unknown, params: unknown[]): string {
  if (value === null || value === undefined) {
    params.push(null);
  } else if (col.kind === 'json' && !col.array) {
    params.push(JSON.stringify(value));
  } else if (col.array) {
    if (!Array.isArray(value)) throw new UserError(`${col.name} takes a list`);
    params.push(value.map((v) => (v === null ? null : typeof v === 'object' ? JSON.stringify(v) : String(v))));
  } else {
    if (typeof value === 'object') throw new UserError(`${col.name} takes a single value`);
    params.push(String(value));
  }
  return `$${params.length}::${col.type}`;
}

function whereFor(table: Table, q: RowsQuery, params: unknown[]): string {
  const parts: string[] = [];
  for (const f of q.filters ?? []) {
    const col = getColumn(table, f.column);
    const c = `t.${ident(col.name)}`;
    const scalar = !col.array && col.kind !== 'json';
    switch (f.op) {
      case 'null': parts.push(`${c} is null`); break;
      case 'notnull': parts.push(`${c} is not null`); break;
      case 'contains':
        params.push(f.value ?? '');
        parts.push(`${c}::text ilike '%' || $${params.length} || '%'`);
        break;
      case 'has': {
        if (!col.array) throw new UserError(`${col.name} is not a list`);
        params.push(f.value ?? '');
        parts.push(`$${params.length} = any(${c}::text[])`);
        break;
      }
      default: {
        const ops = { eq: '=', neq: '<>', lt: '<', gt: '>', lte: '<=', gte: '>=' } as const;
        const op = ops[f.op as keyof typeof ops];
        if (!op) throw new UserError(`Unknown filter ${f.op}`);
        if (scalar) {
          parts.push(`${c} ${op} ${bind(col, f.value ?? '', params)}`);
        } else {
          params.push(f.value ?? '');
          parts.push(`${c}::text ${op} $${params.length}`);
        }
      }
    }
  }
  if (q.search?.trim()) {
    params.push(q.search.trim());
    parts.push(`t::text ilike '%' || $${params.length} || '%'`);
  }
  return parts.length ? `where ${parts.join(' and ')}` : '';
}

/** Primary key values as a where clause on alias t. */
export function keyWhere(table: Table, key: Record<string, unknown>, params: unknown[]): string {
  if (!table.primaryKey.length) throw new UserError(`${table.id} has no primary key: its rows can't be addressed one by one`);
  return table.primaryKey
    .map((k) => {
      if (!(k in key)) throw new UserError(`Missing key column ${k}`);
      return `t.${ident(k)} = ${bind(getColumn(table, k), key[k], params)}`;
    })
    .join(' and ');
}

/** For single-column foreign keys to a table with a label: id → label, for the values in rows. */
async function labelsFor(c: Client, tables: Map<string, Table>, table: Table, rows: Record<string, unknown>[]) {
  const out: Record<string, Record<string, string>> = {};
  for (const fk of table.foreignKeys) {
    if (fk.columns.length !== 1) continue;
    const refId = fk.refSchema === 'public' ? fk.refTable : `${fk.refSchema}.${fk.refTable}`;
    const ref = tables.get(refId);
    const label = ruleFor(refId).label;
    if (!ref || !label || label === fk.refColumns[0]) continue;
    const col = fk.columns[0];
    const values = [...new Set(rows.flatMap((r) => (r[col] == null ? [] : [String(r[col])])))];
    if (!values.length) continue;
    const refCol = getColumn(ref, fk.refColumns[0]);
    const { rows: found } = await c.query(
      `select t.${ident(refCol.name)}::text as k, t.${ident(label)}::text as l
         from ${qname(ref.schema, ref.name)} t where t.${ident(refCol.name)}::text = any($1::text[])`,
      [values],
    );
    out[col] = Object.fromEntries(found.map((r) => [r.k, r.l]));
  }
  return out;
}

export async function counts(pool: Pool, tables: Map<string, Table>) {
  // Exact counts for small tables, the planner's estimate for big ones.
  return readTx(pool, async (c) => {
    const out: Record<string, { rows: number; exact: boolean }> = {};
    for (const t of tables.values()) {
      if (t.kind === 'view' || t.estimate > 50_000) {
        out[t.id] = { rows: t.estimate, exact: false };
        continue;
      }
      const { rows } = await c.query(`select count(*)::int as n from ${qname(t.schema, t.name)}`);
      out[t.id] = { rows: rows[0].n, exact: true };
    }
    return out;
  });
}

export async function readRows(pool: Pool, tables: Map<string, Table>, id: string, q: RowsQuery) {
  const table = getTable(tables, id);
  const params: unknown[] = [];
  const where = whereFor(table, q, params);
  const limit = Math.min(Math.max(Number(q.limit) || 50, 1), 500);
  const offset = Math.max(Number(q.offset) || 0, 0);
  const sortCol = q.sort ? getColumn(table, q.sort).name : null;
  const order = sortCol
    ? `order by t.${ident(sortCol)} ${q.dir === 'desc' ? 'desc' : 'asc'} nulls last`
    : table.primaryKey.length ? `order by ${table.primaryKey.map((k) => `t.${ident(k)}`).join(', ')}` : '';
  return readTx(pool, async (c) => {
    const { rows } = await c.query(
      `select md5(t::text) as "__v", t.* from ${qname(table.schema, table.name)} t ${where} ${order} limit ${limit} offset ${offset}`,
      params,
    );
    let total: number | null = null;
    await c.query('savepoint count');
    try {
      await c.query("set local statement_timeout = '4s'");
      const { rows: n } = await c.query(`select count(*)::int as n from ${qname(table.schema, table.name)} t ${where}`, params);
      total = n[0].n;
      await c.query('release savepoint count');
    } catch {
      await c.query('rollback to savepoint count');
    }
    const labels = await labelsFor(c, tables, table, rows);
    return { rows: rows.map(({ __v, ...r }) => ({ version: __v, row: r })), total, labels };
  });
}

export async function readRow(pool: Pool, tables: Map<string, Table>, id: string, key: Record<string, unknown>) {
  const table = getTable(tables, id);
  const rule = ruleFor(table.id);
  return readTx(pool, async (c) => {
    const params: unknown[] = [];
    const writable = rule.rows ? `(${rule.rows})` : 'true';
    const { rows } = await c.query(
      `select md5(t::text) as "__v", ${writable} as "__w", t.* from ${qname(table.schema, table.name)} t where ${keyWhere(table, key, params)}`,
      params,
    );
    if (!rows.length) throw new UserError('This row no longer exists', 404);
    const { __v, __w, ...row } = rows[0];
    const references = [];
    for (const fk of table.referencedBy) {
      const child = tables.get(fk.id);
      if (!child) continue;
      const p: unknown[] = [];
      const cond = fk.columns
        .map((col, i) => `t.${ident(col)} = ${bind(getColumn(child, col), row[fk.refColumns[i]], p)}`)
        .join(' and ');
      if (fk.refColumns.some((col) => row[col] == null)) continue;
      const { rows: n } = await c.query(`select count(*)::int as n from ${qname(child.schema, child.name)} t where ${cond}`, p);
      references.push({
        table: child.id, columns: fk.columns, onDelete: fk.onDelete, count: n[0].n,
        filters: fk.columns.map((col, i) => ({ column: col, op: 'eq', value: String(row[fk.refColumns[i]]) })),
      });
    }
    const labels = await labelsFor(c, tables, table, [row]);
    return {
      version: __v, row, labels, references,
      editable: __w ? updatableColumns(table, rule) : [],
      readOnlyWhy: __w ? null : rule.rowsWhy ?? null,
    };
  });
}

/**
 * The SQL console: one statement, in a read-only transaction, on a connection
 * of its own that is closed afterwards (so nothing it sets outlives it), at
 * most `max` rows back. The extended protocol refuses a second statement, so
 * "commit; delete …" can't step out of the read-only transaction.
 */
export async function runSql(options: pg.ClientConfig, sql: string, max = 1000) {
  const c = new pg.Client(options);
  await c.connect();
  try {
    await c.query('begin transaction read only');
    await c.query("set local statement_timeout = '15s'");
    // Takes the snapshot, after which the transaction can't be switched to read-write.
    await c.query('select 1');
    const started = Date.now();
    const res = await c.query({ text: sql, rowMode: 'array', queryMode: 'extended' } as pg.QueryConfig);
    const rows = res.rows ?? [];
    return {
      columns: (res.fields ?? []).map((f) => f.name),
      rows: rows.slice(0, max),
      total: rows.length || res.rowCount || 0,
      truncated: rows.length > max,
      ms: Date.now() - started,
    };
  } finally {
    await c.end().catch(() => {});
  }
}
