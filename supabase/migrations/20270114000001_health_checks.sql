-- System health: the results of the scheduled checks of every service the app
-- depends on (Supabase's own APIs, the edge functions, Cloudflare, Open Prices,
-- Open Food Facts, OpenStreetMap, Expo push…), for the back office's
-- Dashboard › System health.
--
-- The health-check edge function runs the checks and writes one row per check
-- and run. pg_cron calls it once a day (06:17 UTC) through pg_net, the same way as
-- push-dispatch: its address comes from Vault (health_check_url, or else
-- push_dispatch_url with push-dispatch replaced by health-check) with the same
-- cron_secret. The back office's "Check now" calls request_health_check() too.
-- Once a day is enough in development; for production, reschedule it more
-- often (e.g. '*/10 * * * *') in a later migration: the dashboard adapts.
--
-- Service-role only: no policies, nothing granted to app users. Rows older
-- than 30 days are dropped at each request.

create table if not exists public.health_checks (
  id bigint generated always as identity primary key,
  run_id uuid not null,
  checked_at timestamptz not null default now(),
  service text not null,
  name text not null,
  status text not null check (status in ('up', 'slow', 'down', 'skipped')),
  latency_ms int,
  http_status int,
  error text
);
comment on table public.health_checks is
  'Results of the scheduled checks of the services the app depends on (health-check edge function, on the dineamite-health-check cron job). Kept 30 days.';
create index if not exists health_checks_checked_at on public.health_checks (checked_at desc);
create index if not exists health_checks_check on public.health_checks (service, name, checked_at desc);
alter table public.health_checks enable row level security;
revoke all on public.health_checks from anon, authenticated;
grant select, insert, delete on public.health_checks to service_role;

-- Asks the health-check function to run now (asynchronously, through pg_net).
-- Returns pg_net's request id, or null when pg_net or the Vault secrets are
-- missing (a local database, or a project not set up yet).
create or replace function public.request_health_check()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
  v_id bigint;
begin
  delete from public.health_checks where checked_at < now() - interval '30 days';
  if to_regclass('vault.decrypted_secrets') is null or to_regnamespace('net') is null then
    return null;
  end if;
  execute $q$
    select coalesce(
             (select decrypted_secret from vault.decrypted_secrets where name = 'health_check_url'),
             (select replace(decrypted_secret, '/push-dispatch', '/health-check')
                from vault.decrypted_secrets where name = 'push_dispatch_url')),
           (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
  $q$ into v_url, v_secret;
  if v_url is null or v_secret is null then
    return null;
  end if;
  execute $q$
    select net.http_post(
      url := $1,
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || $2),
      body := '{}'::jsonb,
      timeout_milliseconds := 60000)
  $q$ into v_id using v_url, v_secret;
  return v_id;
end;
$$;
revoke execute on function public.request_health_check() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('dineamite-health-check', '17 6 * * *', 'select public.request_health_check()');
  end if;
end;
$$;
