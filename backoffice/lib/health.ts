// Dashboard › System health: the scheduled checks of the external services
// (public.health_checks, written by the health-check edge function), the
// database's own health read from Postgres, and, with SUPABASE_ACCESS_TOKEN,
// Supabase's view of its services and the error logs (Management API).
// Read-only, aggregates and statistics: available on prod too.

import type { Config } from './config.ts';
import { readTx, writeTx, type Pool } from './db.ts';

type Q = { query: Pool['query'] };

const exists = async (c: Q, rel: string) =>
  (await c.query(`select to_regclass($1) is not null as ok`, [rel])).rows[0].ok as boolean;

// ---------------------------------------------------------------------------
// Scheduled checks

const CRON_JOB = 'dineamite-health-check';

/** Minutes between runs of a cron schedule, for the common shapes; null otherwise. */
export function cronInterval(schedule: string): number | null {
  const f = schedule.trim().split(/\s+/);
  if (f.length !== 5 || f.slice(2).some((x) => x !== '*')) return null;
  const [min, hour] = f;
  const every = (x: string) => (x === '*' ? 1 : /^\*\/\d+$/.test(x) ? Number(x.slice(2)) : null);
  if (hour === '*') return /^\d+$/.test(min) ? 60 : every(min);
  if (!/^\d+$/.test(min)) return null;
  if (/^\d+$/.test(hour)) return 1440;
  if (/^\d+(,\d+)+$/.test(hour)) return 1440 / hour.split(',').length;
  const h = every(hour);
  return h ? 60 * h : null;
}

/**
 * How the history is shown, from how often the checks run: frequent checks
 * by hour over 24 hours (uptime over 24 hours and 7 days), checks a few times a
 * day or less by day over 14 days (uptime over 7 and 30 days).
 */
export function historyShape(intervalMin: number) {
  return intervalMin < 360
    ? { bucket: 'hour' as const, cells: 24, windows: [{ label: '24 h', hours: 24 }, { label: '7 d', hours: 168 }] }
    : { bucket: 'day' as const, cells: 14, windows: [{ label: '7 d', hours: 168 }, { label: '30 d', hours: 720 }] };
}

export async function healthChecks(pool: Pool) {
  return readTx(pool, async (c) => {
    if (!(await exists(c, 'public.health_checks'))) return { installed: false };
    let scheduler: Record<string, unknown> | null = null;
    if (await exists(c, 'cron.job')) {
      const { rows } = await c.query(
        `select j.schedule, j.active,
                (select count(*)::int from cron.job_run_details d where d.jobid = j.jobid and d.status = 'failed'
                   and d.start_time > now() - interval '7 days') as failed_7d,
                (select d.return_message from cron.job_run_details d where d.jobid = j.jobid and d.status = 'failed'
                  order by d.start_time desc limit 1) as last_failure
           from cron.job j where j.jobname = $1`,
        [CRON_JOB],
      );
      scheduler = rows[0] ?? { missing: true };
    }
    // How often the checks run: from the cron job, else from how many ran this week.
    const { rows: [run] } = await c.query(
      `select max(checked_at) as last_run,
              count(distinct run_id) filter (where checked_at > now() - interval '7 days')::int as runs_7d
         from public.health_checks`,
    );
    const intervalMin = (typeof scheduler?.schedule === 'string' ? cronInterval(scheduler.schedule) : null)
      ?? (run.runs_7d > 0 ? Math.round((7 * 1440) / run.runs_7d) : 1440);
    const shape = historyShape(intervalMin);
    const span = `${shape.cells - 1} ${shape.bucket}s`;

    const { rows: latest } = await c.query(
      `select distinct on (service, name) service, name, status, latency_ms, http_status, error, checked_at
         from public.health_checks where checked_at > now() - interval '30 days'
        order by service, name, checked_at desc`,
    );
    // Per check: the worst status of each hour (or day), and uptime over the two windows.
    const { rows: cells } = await c.query(
      `select service, name, date_trunc($1, checked_at) as at,
              (array['skipped', 'up', 'slow', 'down'])[1 + max(case status when 'down' then 3 when 'slow' then 2 when 'up' then 1 else 0 end)] as status,
              count(*)::int as n,
              string_agg(distinct error, ' · ') filter (where status = 'down') as errors
         from public.health_checks where checked_at >= date_trunc($1, now()) - $2::interval
        group by 1, 2, 3`,
      [shape.bucket, span],
    );
    const uptime = (hours: number) =>
      `round(100.0 * count(*) filter (where status in ('up', 'slow') and checked_at > now() - interval '${hours} hours')
         / nullif(count(*) filter (where status <> 'skipped' and checked_at > now() - interval '${hours} hours'), 0), 1)`;
    const { rows: stats } = await c.query(
      `select service, name, ${uptime(shape.windows[0].hours)} as a, ${uptime(shape.windows[1].hours)} as b,
              percentile_cont(0.5) within group (order by latency_ms) filter (where checked_at > now() - interval '${shape.windows[1].hours} hours') as median_ms
         from public.health_checks where checked_at > now() - interval '30 days'
        group by 1, 2`,
    );
    const key = (r: { service: string; name: string }) => `${r.service}\u0000${r.name}`;
    const byKey = new Map<string, Record<string, unknown>>();
    for (const r of latest) byKey.set(key(r), { ...r, cells: [], uptime: [null, null], median_ms: null });
    for (const h of cells) (byKey.get(key(h))?.cells as unknown[] | undefined)?.push({ at: h.at, status: h.status, n: h.n, errors: h.errors });
    for (const u of stats) {
      const row = byKey.get(key(u));
      if (row) Object.assign(row, {
        uptime: [u.a, u.b].map((v) => (v == null ? null : Number(v))),
        median_ms: u.median_ms == null ? null : Math.round(Number(u.median_ms)),
      });
    }
    const { rows: [{ now }] } = await c.query(`select now() as now`);
    return {
      installed: true, now, lastRun: run.last_run, runs7d: run.runs_7d, intervalMin, scheduler,
      history: { bucket: shape.bucket, cells: shape.cells, windows: shape.windows.map((w) => w.label) },
      checks: [...byKey.values()],
    };
  });
}

/** Asks the health-check function to run now (asynchronously). */
export async function requestHealthCheck(pool: Pool) {
  return writeTx(pool, true, async (c) => {
    const { rows } = await c.query(
      `select to_regprocedure('public.request_health_check()') is not null as ok`,
    );
    if (!rows[0].ok) return { requested: false, why: 'The health_checks migration is not applied on this database.' };
    const { rows: [r] } = await c.query(`select public.request_health_check() as id, now() as at`);
    return r.id == null
      ? { requested: false, why: 'pg_net or the Vault secrets (cron_secret, push_dispatch_url) are missing on this database, so the check can’t be called from here.' }
      : { requested: true, at: r.at };
  });
}

// ---------------------------------------------------------------------------
// The database

const LIMITS = {
  free: { db: 500 * 1024 ** 2, storage: 1024 ** 3, label: 'Free plan' },
  pro: { db: 8 * 1024 ** 3, storage: 100 * 1024 ** 3, label: 'Pro plan (included)' },
};

export async function databaseHealth(pool: Pool, config: Config) {
  return readTx(pool, async (c) => {
    await c.query(`set local statement_timeout = '15s'`);
    const one = async (sql: string, params: unknown[] = []) => (await c.query(sql, params)).rows[0];
    const all = async (sql: string, params: unknown[] = []) => (await c.query(sql, params)).rows;

    const size = await one(`select pg_database_size(current_database())::bigint as bytes`);
    const stats = await one(
      `select xact_commit::bigint as commits, xact_rollback::bigint as rollbacks, blks_hit::bigint as hits, blks_read::bigint as reads,
              deadlocks::bigint, conflicts::bigint, temp_files::bigint, temp_bytes::bigint, stats_reset
         from pg_stat_database where datname = current_database()`,
    );
    const connections = await one(
      `select count(*)::int as total,
              count(*) filter (where state = 'active')::int as active,
              count(*) filter (where state = 'idle')::int as idle,
              count(*) filter (where state like 'idle in transaction%')::int as idle_in_tx,
              current_setting('max_connections')::int as max
         from pg_stat_activity where backend_type = 'client backend'`,
    );
    const byRole = await all(
      `select coalesce(usename, '?') as role, coalesce(nullif(application_name, ''), '—') as app, count(*)::int as n
         from pg_stat_activity where backend_type = 'client backend' group by 1, 2 order by 3 desc limit 8`,
    );
    const slowNow = await all(
      `select pid, usename as role, application_name as app, state,
              extract(epoch from now() - coalesce(xact_start, query_start))::int as seconds, left(query, 300) as query
         from pg_stat_activity
        where backend_type = 'client backend' and pid <> pg_backend_pid()
          and state <> 'idle' and now() - coalesce(xact_start, query_start) > interval '30 seconds'
        order by seconds desc limit 10`,
    );
    const tables = await all(
      `select s.schemaname || '.' || s.relname as table, pg_total_relation_size(s.relid)::bigint as bytes,
              s.n_live_tup::bigint as rows, s.n_dead_tup::bigint as dead, greatest(s.last_autovacuum, s.last_vacuum) as vacuumed
         from pg_stat_user_tables s order by pg_total_relation_size(s.relid) desc limit 12`,
    );

    // pg_stat_statements, where installed (Supabase has it): the heaviest queries.
    let statements: unknown[] | null = null;
    const pss = await one(`select n.nspname as schema from pg_extension e join pg_namespace n on n.oid = e.extnamespace where e.extname = 'pg_stat_statements'`);
    if (pss) {
      try {
        await c.query('savepoint pss');
        statements = await all(
          `select left(regexp_replace(query, '\\s+', ' ', 'g'), 300) as query, calls::bigint,
                  round(total_exec_time::numeric) as total_ms, round(mean_exec_time::numeric, 1) as mean_ms, rows::bigint
             from "${pss.schema.replace(/"/g, '""')}".pg_stat_statements
            where dbid = (select oid from pg_database where datname = current_database())
            order by total_exec_time desc limit 10`,
        );
      } catch {
        await c.query('rollback to savepoint pss');
        statements = null;
      }
    }

    // Scheduled jobs (pg_cron) and their failures: the database's own errors we can see from here.
    let cron: unknown[] | null = null;
    if (await exists(c, 'cron.job')) {
      cron = await all(
        `select j.jobname as job, j.schedule, j.active,
                count(d.*) filter (where d.start_time > now() - interval '24 hours')::int as runs_24h,
                count(d.*) filter (where d.status = 'failed' and d.start_time > now() - interval '24 hours')::int as failed_24h,
                max(d.start_time) as last_run,
                (array_agg(d.status order by d.start_time desc))[1] as last_status,
                (array_agg(d.return_message order by d.start_time desc) filter (where d.status = 'failed'))[1] as last_error
           from cron.job j left join cron.job_run_details d on d.jobid = j.jobid and d.start_time > now() - interval '7 days'
          group by j.jobid, j.jobname, j.schedule, j.active order by failed_24h desc, j.jobname`,
      );
    }
    // Calls the database made (pg_net: push-dispatch, health-check), kept about 6 hours.
    let http: Record<string, unknown> | null = null;
    if (await exists(c, 'net._http_response')) {
      http = {
        ...(await one(
          `select count(*)::int as total,
                  count(*) filter (where status_code between 200 and 299)::int as ok,
                  count(*) filter (where status_code >= 400 or error_msg is not null or timed_out)::int as failed
             from net._http_response`,
        )),
        failures: await all(
          `select created, status_code, coalesce(error_msg, left(content, 200)) as error
             from net._http_response where status_code >= 400 or error_msg is not null or timed_out
            order by created desc limit 8`,
        ),
      };
    }
    const storage = (await exists(c, 'storage.objects'))
      ? await one(`select count(*)::int as objects, coalesce(sum((metadata->>'size')::bigint), 0)::bigint as bytes from storage.objects`)
      : null;
    const users = await one(`select count(*)::int as n from auth.users`);
    const limits = LIMITS[config.supabasePlan];
    return {
      size: Number(size.bytes), limits, stats, connections, byRole, slowNow, tables, statements,
      statementsMissing: !pss, cron, http, storage, users: users.n,
    };
  });
}

// ---------------------------------------------------------------------------
// Supabase Management API (optional: SUPABASE_ACCESS_TOKEN)

const API = 'https://api.supabase.com/v1';
const cache = new Map<string, { at: number; value: unknown }>();
/** Forgets every cached answer (after the settings change). */
export const clearCache = () => cache.clear();

/** A value computed at most once a minute (the APIs have rate limits; the page refreshes every minute). */
export async function cached<T>(key: string, fn: () => Promise<T>, ttlMs = 55_000): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value as T;
  const value = await fn();
  cache.set(key, { at: Date.now(), value });
  return value;
}

async function management(token: string, path: string, params: Record<string, string> = {}) {
  const url = `${API}${path}?${new URLSearchParams(params)}`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20_000) });
  const text = await res.text();
  let body: unknown = text;
  try { body = JSON.parse(text); } catch {}
  if (!res.ok) throw new Error(`Supabase API ${res.status}: ${typeof body === 'string' ? body.slice(0, 200) : JSON.stringify(body).slice(0, 200)}`);
  return body;
}

/** Errors over the last 24 hours, per source (ClickHouse SQL on the `logs` table). */
export const ERROR_COUNTS_SQL = `select source, count() as errors from logs
where (source = 'postgres_logs' and log_attributes['parsed.error_severity'] in ('ERROR', 'FATAL', 'PANIC'))
   or (source in ('edge_logs', 'function_edge_logs') and toInt32OrZero(log_attributes['response.status_code']) >= 500)
   or (source = 'auth_logs' and log_attributes['level'] in ('error', 'fatal'))
group by source order by errors desc`;

export const RECENT_ERRORS_SQL = `select timestamp, source, event_message,
  log_attributes['parsed.error_severity'] as severity, log_attributes['response.status_code'] as status,
  log_attributes['request.path'] as path
from logs
where (source = 'postgres_logs' and log_attributes['parsed.error_severity'] in ('ERROR', 'FATAL', 'PANIC'))
   or (source in ('edge_logs', 'function_edge_logs') and toInt32OrZero(log_attributes['response.status_code']) >= 500)
   or (source = 'auth_logs' and log_attributes['level'] in ('error', 'fatal'))
order by timestamp desc limit 25`;

const settle = async <T>(p: Promise<T>) => {
  try { return { ok: true as const, value: await p }; } catch (e) { return { ok: false as const, error: (e as Error).message }; }
};

export async function supabaseApi(config: Config) {
  const ref = /^[a-z0-9]{20}$/.test(config.target) ? config.target : null;
  if (!ref) return { configured: false, why: 'Not a Supabase project (a local database).' };
  const token = config.supabaseAccessToken;
  if (!token) return { configured: false, why: 'Add a Supabase access token in Dashboard › Settings for the services’ health and the error logs.' };
  return cached(`supabase:${ref}:${token.slice(-6)}`, async () => {
    const end = new Date();
    const start = new Date(end.getTime() - 24 * 3600_000);
    const range = { iso_timestamp_start: start.toISOString(), iso_timestamp_end: end.toISOString() };
    const logs = (sql: string) => management(token, `/projects/${ref}/analytics/endpoints/logs`, { sql, ...range })
      .then((b) => {
        const body = b as { result?: unknown[]; error?: unknown };
        if (body.error) throw new Error(typeof body.error === 'string' ? body.error : JSON.stringify(body.error).slice(0, 300));
        return body.result ?? [];
      });
    const [services, counts, recent] = await Promise.all([
      settle(management(token, `/projects/${ref}/health`, { services: 'auth,db,pooler,realtime,rest,storage' })),
      settle(logs(ERROR_COUNTS_SQL)),
      settle(logs(RECENT_ERRORS_SQL)),
    ]);
    return { configured: true, at: end.toISOString(), services, counts, recent };
  });
}
