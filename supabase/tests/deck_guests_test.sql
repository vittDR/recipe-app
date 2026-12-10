-- Guests: people who eat here exceptionally (migrations/20261223000001_deck_guests.sql).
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
insert into household_eaters (name, age_band, portion) values ('Léa', '4-8', 0.5) returning id as lea \gset
insert into recipes (household_id, title, source_type) values (:'hid', 'Gratin', 'typed') returning id as rid \gset
select pg_temp.act_as(null);
update recipes set kcal_per_serving = 600, protein_g_per_serving = 30 where id = :'rid';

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

-- The pot: 1 serving for the member, Léa's half, and 1 per guest.
select pg_temp.act_as('00000000-0000-0000-0000-00000000de01');
select pg_temp.check((select pot_servings = 1 from my_portion(:'rid', null, '{}')), 'no guests: the pot is the member');
select pg_temp.check((select pot_servings = 3 from my_portion(:'rid', null, '{}', null, 2)), 'two guests: 1 + 2');
select pg_temp.check((select pot_servings = 3.5 from my_portion(:'rid', null, array[:'lea'::uuid], null, 2)),
  'with Léa and two guests: 1 + 0.5 + 2');
select pg_temp.check((select pot_servings = 2 from my_portion(p_recipe => :'rid', p_extra => '{}', p_guests => 1)),
  'guests by name');
select pg_temp.check((select servings = 1 and kcal = 600 from my_portion(:'rid', null, '{}', null, 4)),
  'guests leave my own plate as it was');
select pg_temp.check((select pot_servings = 1 from my_portion(:'rid', null, '{}', null, -3)), 'negative guests count as none');

-- Part by part: each guest is one plain portion of every part.
select pg_temp.check((
  select (g.pot_factors ->> 'protein')::real - (n.pot_factors ->> 'protein')::real = 2
     and (g.pot_factors ->> 'starch')::real - (n.pot_factors ->> 'starch')::real = 2
     and (g.pot_factors ->> 'veg')::real - (n.pot_factors ->> 'veg')::real = 2
     and (g.pot_factors ->> 'rest')::real - (n.pot_factors ->> 'rest')::real = 2
  from my_portion(:'rid', null, '{}', '{"protein":{"kcal":250,"protein_g":30},"starch":{"kcal":200,"carbs_g":40},"veg":{"kcal":50,"fiber_g":6},"rest":{"kcal":100}}', 2) g,
       my_portion(:'rid', null, '{}', '{"protein":{"kcal":250,"protein_g":30},"starch":{"kcal":200,"carbs_g":40},"veg":{"kcal":50,"fiber_g":6},"rest":{"kcal":100}}', 0) n),
  'each guest adds a serving of every part to the pot');

-- Leave nothing behind: later tests count households.
select pg_temp.act_as(null);
delete from households where name = 'Chez nous';
delete from auth.users where id = '00000000-0000-0000-0000-00000000de01';
