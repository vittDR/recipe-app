-- Daily edge-function quotas and push receipts (migrations/20270111000001_edge_quotas.sql).
\set ON_ERROR_STOP on

create or replace function pg_temp.check(p_ok boolean, p_msg text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAILED: %', p_msg; end if;
  raise notice 'ok - %', p_msg;
end $$;

-- App users can neither take a quota nor read or reset the counters.
do $$ begin
  set local role authenticated;
  begin
    perform public.take_edge_quota('00000000-0000-0000-0000-0000000ee001', 'ai_import', 20);
    raise exception 'FAILED: authenticated took a quota';
  exception when insufficient_privilege then
    raise notice 'ok - app users cannot take a quota';
  end;
  begin
    perform 1 from public.edge_usage;
    raise exception 'FAILED: authenticated read edge_usage';
  exception when insufficient_privilege then
    raise notice 'ok - app users cannot read the counters';
  end;
  begin
    delete from public.edge_usage;
    raise exception 'FAILED: authenticated reset edge_usage';
  exception when insufficient_privilege then
    raise notice 'ok - app users cannot reset the counters';
  end;
  begin
    perform 1 from public.push_receipts;
    raise exception 'FAILED: authenticated read push_receipts';
  exception when insufficient_privilege then
    raise notice 'ok - app users cannot read push receipts';
  end;
end $$;
reset role;
do $$ begin
  set local role anon;
  begin
    perform public.take_edge_quota('00000000-0000-0000-0000-0000000ee001', 'ai_import', 20);
    raise exception 'FAILED: anon took a quota';
  exception when insufficient_privilege then
    raise notice 'ok - anon cannot take a quota';
  end;
end $$;
reset role;

set role service_role;
create temp table takes as
select g, public.take_edge_quota('00000000-0000-0000-0000-0000000ee001', 'ai_import', 3) as ok
  from generate_series(1, 5) g;
reset role;
select pg_temp.check((select array_agg(ok order by g) from takes) = array[true, true, true, false, false],
                     'the limit is taken use by use, then refused');
select pg_temp.check((select used from public.edge_usage
                       where subject = '00000000-0000-0000-0000-0000000ee001' and kind = 'ai_import') = 3,
                     'refused uses are not counted');

set role service_role;
select pg_temp.check(public.take_edge_quota('00000000-0000-0000-0000-0000000ee002', 'ai_import', 3),
                     'each subject has its own count');
select pg_temp.check(public.take_edge_quota('00000000-0000-0000-0000-0000000ee001', 'photo_upload', 3),
                     'each kind has its own count');
select pg_temp.check(not public.take_edge_quota('00000000-0000-0000-0000-0000000ee003', 'ai_import', 0),
                     'a limit of zero refuses everything');
reset role;

-- Yesterday's count doesn't hold today back; old rows are purged.
update public.edge_usage set day = day - 1 where subject = '00000000-0000-0000-0000-0000000ee001' and kind = 'ai_import';
set role service_role;
select pg_temp.check(public.take_edge_quota('00000000-0000-0000-0000-0000000ee001', 'ai_import', 3),
                     'the count starts again each day');
reset role;
update public.edge_usage set day = day - 30 where subject = '00000000-0000-0000-0000-0000000ee002';
insert into public.push_receipts (ticket_id, token, created_at) values
  ('old', 'ExponentPushToken[a]', now() - interval '3 days'), ('new', 'ExponentPushToken[b]', now());
select public.purge_edge_rows();
select pg_temp.check(not exists (select 1 from public.edge_usage where subject = '00000000-0000-0000-0000-0000000ee002'),
                     'old counters are purged');
select pg_temp.check((select array_agg(ticket_id) from public.push_receipts) = array['new'],
                     'receipts Expo no longer keeps are purged');

delete from public.edge_usage;
delete from public.push_receipts;
