-- Daily quotas for the edge functions, and Expo push receipts.
--
-- edge_usage counts, per subject (a user or a household), kind and UTC day,
-- what an edge function spent: AI recipe reads per user (import-recipe) and
-- photo uploads per household (photo-upload). take_edge_quota() counts one
-- use and says whether it was within the limit, in one statement, so two
-- concurrent requests can't both take the last one.
--
-- push_receipts keeps the ticket id of each native push Expo accepted, so a
-- later push-dispatch run can read its receipt (getReceipts) and drop devices
-- Expo reports as DeviceNotRegistered.
--
-- Both are service-role only: no policies, and the function is revoked from
-- app users.

create table if not exists public.edge_usage (
  subject uuid not null,
  kind text not null check (kind in ('ai_import', 'photo_upload')),
  day date not null default (now() at time zone 'utc')::date,
  used int not null default 0,
  primary key (subject, kind, day)
);
comment on table public.edge_usage is
  'Uses per subject (user or household), kind and UTC day, counted by take_edge_quota() for the edge functions.';
alter table public.edge_usage enable row level security;
revoke all on public.edge_usage from anon, authenticated;

-- One use of p_kind by p_subject today: true (and counted) while under p_limit,
-- false (not counted) once the limit is reached.
create or replace function public.take_edge_quota(p_subject uuid, p_kind text, p_limit int)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_used int;
begin
  if p_subject is null or p_limit is null or p_limit <= 0 then
    return false;
  end if;
  insert into public.edge_usage as u (subject, kind, day, used)
  values (p_subject, p_kind, (now() at time zone 'utc')::date, 1)
  on conflict (subject, kind, day) do update
     set used = u.used + 1
   where u.used < p_limit
  returning u.used into v_used;
  return v_used is not null;
end;
$$;
revoke execute on function public.take_edge_quota(uuid, text, int) from public, anon, authenticated;
grant execute on function public.take_edge_quota(uuid, text, int) to service_role;

create table if not exists public.push_receipts (
  ticket_id text primary key,
  token text not null,
  created_at timestamptz not null default now()
);
comment on table public.push_receipts is
  'Expo push tickets waiting for their receipt (push-dispatch reads them after ~15 minutes and drops unregistered devices).';
create index if not exists push_receipts_created on public.push_receipts (created_at);
alter table public.push_receipts enable row level security;
revoke all on public.push_receipts from anon, authenticated;
grant select, insert, delete on public.push_receipts to service_role;
grant select, insert, update, delete on public.edge_usage to service_role;

-- Old counters and receipts Expo no longer keeps (24 h) are dropped daily.
create or replace function public.purge_edge_rows()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.edge_usage where day < (now() at time zone 'utc')::date - 7;
  delete from public.push_receipts where created_at < now() - interval '2 days';
$$;
revoke execute on function public.purge_edge_rows() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('dineamite-purge-edge', '53 3 * * *', 'select public.purge_edge_rows()');
  end if;
end;
$$;

-- push-dispatch also runs while receipts are due, not only when pushes are
-- queued (same job, same secrets as 20261027000004_platform.sql).
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron')
     and exists (select 1 from pg_extension where extname = 'pg_net') then
    perform cron.schedule('dineamite-push-dispatch', '* * * * *', $job$
      select net.http_post(
        url := (select decrypted_secret from vault.decrypted_secrets where name = 'push_dispatch_url'),
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' ||
            (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
        body := '{}'::jsonb)
      where exists (select 1 from public.push_outbox where sent_at is null)
         or exists (select 1 from public.push_receipts where created_at < now() - interval '15 minutes')
    $job$);
  end if;
end;
$$;
