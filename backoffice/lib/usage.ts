// Dashboard › Usage: how many people use the app, left out the accounts of the
// people who build it. Counts only (no emails or names leave the database),
// so it's available on prod too.
//
// A dev account is a test account (test_accounts), a catalogue admin
// (app_admins), or an email listed in BACKOFFICE_DEV_EMAILS ("a@b.c", or
// "@b.c" for a whole domain). A dev household is one a dev account owns.

import type { Config } from './config.ts';
import { readTx, type Pool } from './db.ts';
import { authColumns } from './accounts.ts';
import { UserError } from './browse.ts';

export type Bucket = 'day' | 'week' | 'month';
const BUCKETS = new Set<Bucket>(['day', 'week', 'month']);
/** The most bars a chart is given. */
const MAX_BUCKETS = 750;

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export interface UsageQuery {
  /** First day, inclusive (YYYY-MM-DD, in tz). Empty: from the first account. */
  from?: string;
  /** Last day, inclusive. Empty: today. */
  to?: string;
  bucket?: Bucket;
  /** The IANA time zone days and weeks are counted in. */
  tz?: string;
}

export async function usage(pool: Pool, config: Config, q: UsageQuery) {
  const bucket = q.bucket ?? 'day';
  if (!BUCKETS.has(bucket)) throw new UserError('bucket: day, week or month');
  for (const d of [q.from, q.to]) if (d && !DATE.test(d)) throw new UserError('Dates are YYYY-MM-DD');
  const tz = q.tz || 'UTC';
  const emails = config.devEmails.filter((e) => !e.startsWith('@'));
  const domains = config.devEmails.filter((e) => e.startsWith('@')).map((e) => e.slice(1));

  return readTx(pool, async (c) => {
    const { rows: [{ ok }] } = await c.query(`select exists (select 1 from pg_timezone_names where name = $1) as ok`, [tz]);
    if (!ok) throw new UserError(`Unknown time zone ${tz}`);
    const cols = await authColumns(c);
    const created = cols.includes('created_at') ? 'coalesce(u.created_at, p.created_at)' : 'p.created_at';
    const anonymous = cols.includes('is_anonymous') ? 'coalesce(u.is_anonymous, false)' : 'false';
    // Every account and household, what kind it is, and when it was made (local time). $1 emails, $2 domains, $3 tz.
    const base = `with accounts as (
        select u.id, (${created} at time zone $3) as created_local, ${anonymous} as anonymous, test, admin, listed,
               (test or admin or listed) as dev, p.onboarded_at is not null as onboarded
          from auth.users u left join public.profiles p on p.id = u.id,
       lateral (select exists (select 1 from public.test_accounts t where t.user_id = u.id) as test,
                       exists (select 1 from public.app_admins a where a.user_id = u.id) as admin,
                       coalesce(lower(u.email) = any($1::text[]) or split_part(lower(u.email), '@', 2) = any($2::text[]), false) as listed) k
      ), households as (
        select h.id, (h.created_at at time zone $3) as created_local, coalesce(a.dev, false) as dev,
               (select count(*) from public.household_members m where m.household_id = h.id)::int as members
          from public.households h left join accounts a on a.id = h.owner_id
      ) `;
    const run = (sql: string, params: unknown[] = []) => c.query(base + sql, [emails, domains, tz, ...params]);

    const { rows: [totals] } = await run(
      `select count(*)::int as all_accounts,
              count(*) filter (where not dev)::int as accounts,
              count(*) filter (where not dev and onboarded)::int as onboarded,
              count(*) filter (where not dev and anonymous)::int as anonymous,
              count(*) filter (where test)::int as test,
              count(*) filter (where admin and not test)::int as admin,
              count(*) filter (where listed and not test and not admin)::int as listed,
              (select count(*) from households where not dev)::int as households,
              (select count(*) from households where not dev and members > 1)::int as shared_households,
              (select count(*) from households where dev)::int as dev_households,
              (min(created_local) filter (where not dev))::date as first_day,
              (now() at time zone $3)::date as today
         from accounts`,
    );
    const from: string = q.from || (totals.first_day ? String(totals.first_day) : String(totals.today));
    const to: string = q.to || String(totals.today);
    if (from > to) throw new UserError('The first day is after the last.');
    const { rows: [{ n }] } = await c.query(
      `select count(*)::int as n from generate_series(date_trunc($3, $1::date), date_trunc($3, $2::date), ('1 ' || $3)::interval)`,
      [from, to, bucket],
    );
    if (n > MAX_BUCKETS) throw new UserError(`That's ${n} ${bucket}s: pick a longer step (week or month) or a shorter period.`);

    const series = async (table: string) => (await run(
      `, b as (select generate_series(date_trunc($6, $4::date), date_trunc($6, $5::date), ('1 ' || $6)::interval) as start)
       select b.start::date as start, count(x.id)::int as n
         from b left join ${table} x
           on not x.dev and date_trunc($6, x.created_local) = b.start
          and x.created_local >= $4::date and x.created_local < $5::date + 1
        group by b.start order by b.start`,
      [from, to, bucket],
    )).rows.map((r) => ({ start: String(r.start), n: r.n }));
    const count = async (table: string, a: string, b: string) => (await run(
      `select count(*)::int as n from ${table} where not dev and created_local >= $4::date and created_local < $5::date + 1`,
      [a, b],
    )).rows[0].n as number;
    // The same length of time just before, to compare with.
    const { rows: [prev] } = await c.query(
      `select ($1::date - ($2::date - $1::date + 1))::date as from, ($1::date - 1)::date as to`, [from, to],
    );

    return {
      from, to, bucket, tz, devRules: { emails: emails.length, domains: domains.length },
      totals,
      previous: { from: String(prev.from), to: String(prev.to) },
      accounts: { series: await series('accounts'), total: await count('accounts', from, to), previous: await count('accounts', prev.from, prev.to) },
      households: { series: await series('households'), total: await count('households', from, to), previous: await count('households', prev.from, prev.to) },
    };
  });
}
