// The connection, and what the database looks like (tables, columns, keys).

import pg from 'pg';
import type { Config } from './config.ts';

// Dates, times and timestamps come back as Postgres wrote them, not as JS Dates:
// a Date drops microseconds and the time zone, and the values go back to the
// database unchanged when a row is edited.
for (const oid of [1082, 1083, 1114, 1184, 1266, 1186]) pg.types.setTypeParser(oid, (v: string) => v);

export type Pool = pg.Pool;
export type Client = pg.PoolClient;

export function connectionOptions(config: Config): pg.ClientConfig {
  const url = new URL(config.databaseUrl);
  const remote = url.hostname.includes('supabase') || config.env === 'prod';
  // Prod is only reached over a verified connection: without the CA anyone on
  // the path could stand in for the database and read the postgres password.
  if (config.env === 'prod' && !config.ca) {
    throw new Error(
      `Refusing to connect to ${config.target} (prod) without verifying its TLS certificate. ` +
        'Download the CA (Dashboard › Database › SSL configuration) and set BACKOFFICE_DB_CA to its path (backoffice/README.md).',
    );
  }
  // node-postgres lets sslmode in the address override the ssl option: drop it.
  url.searchParams.delete('sslmode');
  return {
    connectionString: url.toString(),
    application_name: 'dineamite-backoffice',
    statement_timeout: 20_000,
    // Supabase signs its certificates with its own CA. Prod always has it (above);
    // the dev project without it is encrypted but not verified; local is plain.
    ssl: !remote ? undefined : config.ca ? { ca: config.ca } : { rejectUnauthorized: false },
  };
}

export function createPool(config: Config): pg.Pool {
  const pool = new pg.Pool({ ...connectionOptions(config), max: 4 });
  pool.on('error', (err) => console.error('database:', err.message));
  return pool;
}

/** A quoted identifier. */
export const ident = (s: string) => `"${s.replace(/"/g, '""')}"`;

/** "schema"."table" */
export const qname = (schema: string, table: string) => `${ident(schema)}.${ident(table)}`;

/** Runs fn in a read-only transaction: nothing it does can change data. */
export async function readTx<T>(pool: pg.Pool, fn: (c: Client) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('begin transaction read only');
    const out = await fn(c);
    await c.query('commit');
    return out;
  } catch (e) {
    await c.query('rollback').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

/**
 * Runs fn in a transaction with short timeouts, then commits, or rolls back when
 * `commit` is false (a preview: everything runs, triggers included, nothing stays).
 */
export async function writeTx<T>(pool: pg.Pool, commit: boolean, fn: (c: Client) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('begin');
    await c.query("set local statement_timeout = '10s'");
    await c.query("set local lock_timeout = '3s'");
    const out = await fn(c);
    await c.query(commit ? 'commit' : 'rollback');
    return out;
  } catch (e) {
    await c.query('rollback').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

// ---------------------------------------------------------------------------
// Introspection

export interface Column {
  name: string;
  /** format_type(): what a value is cast to, e.g. text, real[], aisle, timestamp with time zone. */
  type: string;
  /** Kind for the editor: text, number, integer, boolean, json, date, timestamp, time, uuid, enum, other. */
  kind: string;
  array: boolean;
  nullable: boolean;
  hasDefault: boolean;
  /** Identity or generated: never written. */
  generated: boolean;
  enumValues?: string[];
}

export interface ForeignKey {
  name: string;
  columns: string[];
  refSchema: string;
  refTable: string;
  refColumns: string[];
  onDelete: string;
}

export interface Table {
  schema: string;
  name: string;
  /** schema.name, or just name in public. */
  id: string;
  kind: 'table' | 'view';
  columns: Column[];
  primaryKey: string[];
  foreignKeys: ForeignKey[];
  /** Foreign keys in other tables that point here. */
  referencedBy: (ForeignKey & { schema: string; table: string; id: string })[];
  estimate: number;
  comment: string | null;
  triggers: string[];
}

export const SCHEMAS = ['public', 'audit'];

const ON_DELETE: Record<string, string> = { a: 'no action', r: 'restrict', c: 'cascade', n: 'set null', d: 'set default' };

function kindOf(base: string, typtype: string): string {
  if (typtype === 'e') return 'enum';
  if (/^(smallint|integer|bigint)$/.test(base)) return 'integer';
  if (/^(real|double precision|numeric)/.test(base)) return 'number';
  if (base === 'boolean') return 'boolean';
  if (/^jsonb?$/.test(base)) return 'json';
  if (base === 'date') return 'date';
  if (base.startsWith('timestamp')) return 'timestamp';
  if (base.startsWith('time')) return 'time';
  if (base === 'uuid') return 'uuid';
  if (/^(text|character varying|character|citext|name)/.test(base)) return 'text';
  return 'other';
}

export async function introspect(c: Client): Promise<Map<string, Table>> {
  const { rows: rels } = await c.query(
    `select n.nspname as schema, c.relname as name, c.oid::int as oid, c.relkind,
            greatest(c.reltuples, 0)::bigint as estimate, obj_description(c.oid, 'pg_class') as comment
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = any($1) and c.relkind in ('r', 'p', 'v', 'm')
      order by n.nspname, c.relname`,
    [SCHEMAS],
  );
  const { rows: cols } = await c.query(
    `select a.attrelid::int as oid, a.attname as name, format_type(a.atttypid, a.atttypmod) as type,
            coalesce(et.typname, t.typname) as base_name, coalesce(et.typtype, t.typtype) as typtype,
            format_type(coalesce(nullif(t.typelem, 0), a.atttypid), null) as base,
            t.typcategory = 'A' as array, not a.attnotnull as nullable, a.atthasdef as has_default,
            (a.attidentity <> '' or a.attgenerated <> '') as generated,
            (select array_agg(e.enumlabel::text order by e.enumsortorder) from pg_enum e
              where e.enumtypid = coalesce(nullif(t.typelem, 0), a.atttypid)) as enum_values
       from pg_attribute a
       join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
       join pg_type t on t.oid = a.atttypid
       left join pg_type et on et.oid = t.typelem and t.typcategory = 'A'
      where n.nspname = any($1) and c.relkind in ('r', 'p', 'v', 'm') and a.attnum > 0 and not a.attisdropped
      order by a.attrelid, a.attnum`,
    [SCHEMAS],
  );
  const { rows: cons } = await c.query(
    `select con.conrelid::int as oid, con.contype, con.conname as name, con.confdeltype,
            rn.nspname as ref_schema, rc.relname as ref_table,
            (select array_agg(a.attname::text order by k.i) from unnest(con.conkey) with ordinality k(n, i)
               join pg_attribute a on a.attrelid = con.conrelid and a.attnum = k.n) as columns,
            (select array_agg(a.attname::text order by k.i) from unnest(con.confkey) with ordinality k(n, i)
               join pg_attribute a on a.attrelid = con.confrelid and a.attnum = k.n) as ref_columns
       from pg_constraint con
       join pg_class c on c.oid = con.conrelid join pg_namespace n on n.oid = c.relnamespace
       left join pg_class rc on rc.oid = con.confrelid left join pg_namespace rn on rn.oid = rc.relnamespace
      where n.nspname = any($1) and con.contype in ('p', 'f')`,
    [SCHEMAS],
  );
  const { rows: trigs } = await c.query(
    `select tgrelid::int as oid, tgname as name from pg_trigger t
       join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = any($1) and not t.tgisinternal order by tgname`,
    [SCHEMAS],
  );

  const byOid = new Map<number, Table>();
  const tables = new Map<string, Table>();
  for (const r of rels) {
    const id = r.schema === 'public' ? r.name : `${r.schema}.${r.name}`;
    const t: Table = {
      schema: r.schema, name: r.name, id, kind: r.relkind === 'v' || r.relkind === 'm' ? 'view' : 'table',
      columns: [], primaryKey: [], foreignKeys: [], referencedBy: [], estimate: Number(r.estimate),
      comment: r.comment, triggers: [],
    };
    byOid.set(r.oid, t);
    tables.set(id, t);
  }
  for (const r of cols) {
    const t = byOid.get(r.oid);
    if (!t) continue;
    t.columns.push({
      name: r.name, type: r.type, kind: kindOf(r.base, r.typtype), array: r.array, nullable: r.nullable,
      hasDefault: r.has_default, generated: r.generated, ...(r.enum_values ? { enumValues: r.enum_values } : {}),
    });
  }
  for (const r of trigs) byOid.get(r.oid)?.triggers.push(r.name);
  for (const r of cons) {
    const t = byOid.get(r.oid);
    if (!t) continue;
    if (r.contype === 'p') t.primaryKey = r.columns;
    else t.foreignKeys.push({
      name: r.name, columns: r.columns, refSchema: r.ref_schema, refTable: r.ref_table,
      refColumns: r.ref_columns, onDelete: ON_DELETE[r.confdeltype] ?? r.confdeltype,
    });
  }
  for (const t of tables.values()) {
    for (const fk of t.foreignKeys) {
      const target = tables.get(fk.refSchema === 'public' ? fk.refTable : `${fk.refSchema}.${fk.refTable}`);
      target?.referencedBy.push({ ...fk, schema: t.schema, table: t.name, id: t.id });
    }
  }
  return tables;
}
