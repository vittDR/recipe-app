-- Invite codes (migrations/20270112000001_security_hardening.sql, six
-- characters since 20270120000001_six_character_invites.sql): a wrong code
-- answers null and is counted, five failed tries an hour, then
-- too_many_attempts; members can't try codes.
\set ON_ERROR_STOP on

create or replace function pg_temp.act_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_user::text, ''), false);
  if p_user is null then execute 'reset role'; else execute 'set role authenticated'; end if;
end $$;

create or replace function pg_temp.check(p_ok boolean, p_msg text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAILED: %', p_msg; end if;
  raise notice 'ok - %', p_msg;
end $$;

-- Runs p_sql and expects it to fail with p_err.
create or replace function pg_temp.refused(p_sql text, p_err text, p_msg text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlerrm <> p_err then raise exception 'FAILED: % (got %)', p_msg, sqlerrm; end if;
    raise notice 'ok - % (%)', p_msg, sqlerrm;
    return;
  end;
  raise exception 'FAILED: %', p_msg;
end $$;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000c0d01', 'host@example.com', '{"first_name":"Host"}'),
  ('00000000-0000-0000-0000-0000000c0d02', 'guesser@example.com', '{"first_name":"Guesser"}'),
  ('00000000-0000-0000-0000-0000000c0d03', 'friend@example.com', '{"first_name":"Friend"}');

-- The codes: six characters of the 31, each about as likely.
select pg_temp.check(not exists (select 1 from generate_series(1, 200) where random_invite_code() !~ '^[A-HJKMNP-Z2-9]{6}$'),
  'codes are six characters with no I, L, O, 0 or 1');
select pg_temp.check((select count(distinct c) = 31 and min(n) > 0.6 * 6000 / 31 and max(n) < 1.4 * 6000 / 31
                      from (select c, count(*) as n
                            from (select regexp_split_to_table(random_invite_code(), '') as c from generate_series(1, 1000)) s
                            group by c) x),
  'every character turns up about as often');
select pg_temp.check(to_regprocedure('public.preview_invite(text)') is null, 'preview_invite is gone');

select pg_temp.act_as('00000000-0000-0000-0000-0000000c0d01');
select create_household('Chez Host', 'Europe/Paris') as hid \gset
select code from create_invite() \gset

-- A member can't try codes: they're told they're in a household first.
select pg_temp.refused($$select redeem_invite('AAAAAA')$$, 'already_in_household', 'a member cannot try codes');

-- Wrong codes answer null and are counted, even though the call ends normally.
select pg_temp.act_as('00000000-0000-0000-0000-0000000c0d02');
select pg_temp.check(redeem_invite('AAAAAA') is null, 'a wrong code joins nothing');
select pg_temp.check(redeem_invite(null) is null, 'nor does no code');
select pg_temp.act_as(null);
select pg_temp.check((select count(*) = 2 from invite_attempts where user_id = '00000000-0000-0000-0000-0000000c0d02'),
  'each failed try is kept');
select pg_temp.act_as('00000000-0000-0000-0000-0000000c0d02');
select pg_temp.refused('select count(*) from invite_attempts', 'permission denied for table invite_attempts', 'the app cannot read the tries');
select redeem_invite('BBBBB' || n) from generate_series(2, 4) n;
-- Five failed: even the right code is refused for the hour.
select pg_temp.refused(format('select redeem_invite(%L)', :'code'), 'too_many_attempts', 'past five failed tries an hour, no more');
select pg_temp.act_as(null);
select pg_temp.check((select count(*) = 5 from invite_attempts where user_id = '00000000-0000-0000-0000-0000000c0d02'),
  'a refused try past the limit is not counted');
-- An hour later.
update invite_attempts set attempted_at = now() - interval '61 minutes' where user_id = '00000000-0000-0000-0000-0000000c0d02';
select pg_temp.act_as('00000000-0000-0000-0000-0000000c0d02');
select pg_temp.check(redeem_invite(:'code') = :'hid'::uuid, 'an hour later the right code works');

-- Nothing longer than six is stored; lower case and spaces don't matter.
select pg_temp.act_as(null);
select pg_temp.refused(format('insert into invites (code, household_id, created_by) values (%L, %L, %L)', 'ABCDEFGHJK', :'hid', '00000000-0000-0000-0000-0000000c0d01'),
  'new row for relation "invites" violates check constraint "invites_code_check"', 'a ten-character code is refused');
insert into invites (code, household_id, created_by) values ('ABC234', :'hid', '00000000-0000-0000-0000-0000000c0d01');
select pg_temp.act_as('00000000-0000-0000-0000-0000000c0d03');
select pg_temp.check(redeem_invite('abc 234') = :'hid'::uuid, 'a code typed in lower case joins');
select pg_temp.act_as(null);
select pg_temp.check((select count(*) = 3 from household_members where household_id = :'hid'), 'three members');

-- Failed tries are kept a day.
update invite_attempts set attempted_at = now() - interval '25 hours' where user_id = '00000000-0000-0000-0000-0000000c0d02';
select purge_stale_rows();
select pg_temp.check(not exists (select 1 from invite_attempts where user_id = '00000000-0000-0000-0000-0000000c0d02'),
  'failed tries go after a day');

delete from households where id = :'hid';
delete from auth.users where id::text like '00000000-0000-0000-0000-0000000c0d0%';
