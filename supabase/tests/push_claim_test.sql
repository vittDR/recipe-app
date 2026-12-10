-- push_outbox claims with a lease (migrations/20261227000001_push_claim.sql).
\set ON_ERROR_STOP on

create or replace function pg_temp.check(p_ok boolean, p_msg text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAILED: %', p_msg; end if;
  raise notice 'ok - %', p_msg;
end $$;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000dd001', 'pia@example.com', '{"first_name":"Pia"}');
delete from push_outbox;
insert into push_outbox (user_id, kind, created_at)
select '00000000-0000-0000-0000-0000000dd001', 'nudge', now() - make_interval(secs => 10 - g)
  from generate_series(1, 5) g;

-- Only the service role may claim.
do $$ begin
  set local role authenticated;
  begin
    perform public.claim_push_outbox(10);
    raise exception 'FAILED: authenticated claimed the outbox';
  exception when insufficient_privilege then
    raise notice 'ok - app users cannot claim the outbox';
  end;
end $$;
reset role;

set role service_role;
create temp table first_claim as select id from claim_push_outbox(3);
create temp table second_claim as select id from claim_push_outbox(10);
reset role;
select pg_temp.check((select count(*) from first_claim) = 3, 'a claim takes up to its limit');
select pg_temp.check((select count(*) from second_claim) = 2, 'a second run gets the rest');
select pg_temp.check(not exists (select 1 from first_claim join second_claim using (id)),
                     'two runs never claim the same row');
select pg_temp.check((select min(id) from second_claim) > (select max(id) from first_claim), 'oldest rows go first');
select pg_temp.check((select count(*) from claim_push_outbox(10)) = 0, 'live leases are not reclaimed');
select pg_temp.check((select bool_and(attempts = 1 and claimed_at is not null and sent_at is null) from push_outbox),
                     'a claim counts an attempt and leaves the row unsent');

-- A run marks one row, then dies: once the lease is over only the others come back.
update push_outbox set sent_at = now(), error = null where id = (select min(id) from first_claim);
update push_outbox set claimed_at = now() - interval '6 minutes' where id in (select id from first_claim);
create temp table third_claim as select id, attempts from claim_push_outbox(10);
select pg_temp.check((select count(*) from third_claim) = 2
                     and not exists (select 1 from third_claim where id = (select min(id) from first_claim))
                     and (select bool_and(attempts = 2) from third_claim),
                     'an expired lease is reclaimable, a marked row is not');
select pg_temp.check((select count(*) from claim_push_outbox(10, '1 hour')) = 0, 'a longer lease keeps rows claimed');

-- The cap: after the third attempt dies, the row is given up.
update push_outbox set claimed_at = now() - interval '6 minutes' where id in (select id from third_claim);
select pg_temp.check((select count(*) from claim_push_outbox(10)) = 2, 'third attempt');
select pg_temp.check((select count(*) from claim_push_outbox(10)) = 0, 'no row is reclaimed during its last lease');
select pg_temp.check((select count(*) from push_outbox where error = 'gave_up') = 0, 'a live last attempt is not given up');
update push_outbox set claimed_at = now() - interval '6 minutes' where id in (select id from third_claim);
select pg_temp.check((select count(*) from claim_push_outbox(10)) = 0, 'a row at the cap is not claimed again');
select pg_temp.check((select count(*) from push_outbox where error = 'gave_up' and sent_at is not null
                       and attempts = 3) = 2, 'rows at the cap are closed as gave_up');
select pg_temp.check((select count(*) from push_outbox where sent_at is null) = 2,
                     'the second run''s rows are still pending under their lease');

delete from push_outbox;
delete from auth.users where id = '00000000-0000-0000-0000-0000000dd001';
