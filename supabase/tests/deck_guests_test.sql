-- Guests: people who eat here exceptionally (migrations/20261224000003_deck_guests.sql).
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

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000de01', 'host@example.com', '{"first_name":"Host"}');

select pg_temp.act_as('00000000-0000-0000-0000-00000000de01');
select create_household('Chez nous', 'Europe/Paris') as hid \gset
select pg_temp.act_as(null);

-- A deck carries its guests: none by default, 0 to 20.
insert into decks (household_id, for_date, started_by, who_eating)
values (:'hid', current_date, '00000000-0000-0000-0000-00000000de01', '{00000000-0000-0000-0000-00000000de01}')
returning id as deck \gset
select pg_temp.check((select guests = 0 from decks where id = :'deck'), 'a deck has no guests by default');
update decks set guests = 3 where id = :'deck';
select pg_temp.check((select guests = 3 from decks where id = :'deck'), 'a deck keeps its guests');
do $$ begin
  update decks set guests = 21 where household_id = (select id from households where name = 'Chez nous');
  raise exception 'FAILED: 21 guests were saved';
exception when check_violation then raise notice 'ok - at most 20 guests';
end $$;
do $$ begin
  update decks set guests = -1 where household_id = (select id from households where name = 'Chez nous');
  raise exception 'FAILED: a negative number of guests was saved';
exception when check_violation then raise notice 'ok - no negative guests';
end $$;

-- Leave nothing behind: later tests count households.
select pg_temp.act_as(null);
delete from households where name = 'Chez nous';
delete from auth.users where id = '00000000-0000-0000-0000-00000000de01';
