-- Your price and price sightings (migrations/20270111000001_household_prices.sql):
-- each household reads and writes only its own, sightings are written only
-- by the price-sightings function.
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
  ('00000000-0000-0000-0000-0000000006a1', 'hp1@example.com', '{"first_name":"Ann"}'),
  ('00000000-0000-0000-0000-0000000006a2', 'hp2@example.com', '{"first_name":"Bo"}');

select pg_temp.act_as('00000000-0000-0000-0000-0000000006a1');
select create_household('Paris', 'Europe/Paris') as h1 \gset
select pg_temp.act_as('00000000-0000-0000-0000-0000000006a2');
select create_household('Lyon', 'Europe/Paris') as h2 \gset
insert into products (household_id, name_fr, default_aisle) values (:'h2', 'Confiture de Mamie', 'other') returning id as own2 \gset

select pg_temp.act_as(null);
select id as carrot from products where household_id is null and ingredient = 'carrot' \gset

-- 1. Your price
select set_config('my.h2', :'h2', false), set_config('my.own2', :'own2', false);
select pg_temp.act_as('00000000-0000-0000-0000-0000000006a1');
insert into household_prices (household_id, product_id, unit, price) values (:'h1', :'carrot', 'kg', 1.80);
select pg_temp.check((select updated_by = '00000000-0000-0000-0000-0000000006a1' from household_prices where product_id = :'carrot'),
  'a household sets its price, stamped with who set it');
update household_prices set nudge_dismissed = true, price = 1.9 where product_id = :'carrot';
select pg_temp.check((select nudge_dismissed and price = 1.9 from household_prices where product_id = :'carrot'), 'and changes it');
do $$ begin
  insert into household_prices (household_id, product_id, unit, price)
  values (current_setting('my.h2', true)::uuid, (select id from products where ingredient = 'onion' and household_id is null), 'kg', 1);
  raise exception 'should have failed';
exception when others then
  if sqlerrm = 'should have failed' then raise; end if;
end $$;
select pg_temp.check(true, 'not for another household');
do $$ begin
  insert into household_prices (household_id, product_id, unit, price)
  values ((select my_household_id()), current_setting('my.own2')::uuid, 'piece', 2);
  raise exception 'should have failed';
exception when others then
  if sqlerrm = 'should have failed' then raise; end if;
end $$;
select pg_temp.check(true, 'not on another household''s own product');
do $$ begin
  insert into household_prices (household_id, product_id, unit, price)
  select (select my_household_id()), id, 'kg', 0 from products where ingredient = 'onion' and household_id is null;
  raise exception 'should have failed';
exception when check_violation then null;
end $$;
select pg_temp.check(true, 'a price is more than zero');

select pg_temp.act_as('00000000-0000-0000-0000-0000000006a2');
select pg_temp.check((select count(*) = 0 from household_prices), 'another household doesn''t see it');
insert into household_prices (household_id, product_id, unit, price) values (:'h2', :'own2', 'piece', 4.5);
select pg_temp.check((select count(*) = 1 from household_prices), 'a household prices its own product');

update household_prices set unit = 'bottle' where product_id = :'own2';
select pg_temp.check((select unit = 'bottle' from household_prices where product_id = :'own2'), 'per container too');
do $$ begin
  update household_prices set unit = 'dozen';
  raise exception 'should have failed';
exception when check_violation then null;
end $$;
select pg_temp.check(true, 'not per any unit');

-- 2. Sightings: the function writes them, the household reads its own.
select pg_temp.act_as(null);
insert into price_sightings (household_id, product_id, user_id, kind, price, price_per, currency, unit_price, unit,
  osm_id, osm_type, store_name, seen_on, status)
values (:'h1', :'carrot', '00000000-0000-0000-0000-0000000006a1', 'loose', 1.95, 'kg', 'EUR', 1.95, 'kg',
  123456, 'node', 'Carrefour City', '2026-12-17', 'sent');
do $$ begin
  insert into price_sightings (household_id, product_id, kind, price, currency, osm_id, osm_type, store_name, seen_on)
  select h.id, p.id, 'packaged', 1, 'EUR', 1, 'node', 'X', '2026-12-17'
  from households h, products p where h.name = 'Paris' and p.ingredient = 'onion' and p.household_id is null limit 1;
  raise exception 'should have failed';
exception when check_violation then null;
end $$;
select pg_temp.check(true, 'a packaged sighting has a barcode');

select pg_temp.act_as('00000000-0000-0000-0000-0000000006a1');
select pg_temp.check((select count(*) = 1 from price_sightings), 'the household reads its sightings');
do $$ begin
  insert into price_sightings (household_id, product_id, kind, price, price_per, currency, osm_id, osm_type, store_name, seen_on)
  select (select my_household_id()), id, 'loose', 1, 'kg', 'EUR', 1, 'node', 'X', '2026-12-17'
  from products where ingredient = 'onion' and household_id is null;
  raise exception 'should have failed';
exception when insufficient_privilege then null;
end $$;
select pg_temp.check(true, 'a member can''t write a sighting');
select pg_temp.act_as('00000000-0000-0000-0000-0000000006a2');
select pg_temp.check((select count(*) = 0 from price_sightings), 'another household doesn''t see them');

select pg_temp.act_as(null);
-- Leave no household behind: later tests count them.
delete from households where id in (:'h1', :'h2');
delete from auth.users where email in ('hp1@example.com', 'hp2@example.com');

-- Held for review: a status of its own.
select pg_temp.act_as(null);
insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000006a3', 'hp3@example.com', '{"first_name":"Cy"}');
select pg_temp.act_as('00000000-0000-0000-0000-0000000006a3');
select create_household('Nice', 'Europe/Paris') as h3 \gset
select pg_temp.act_as(null);
insert into price_sightings (household_id, product_id, user_id, kind, price, price_per, currency, osm_id, osm_type, store_name, seen_on, status)
select :'h3', id, '00000000-0000-0000-0000-0000000006a3', 'loose', 99, 'kg', 'EUR', 1, 'node', 'X', '2026-12-17', 'held'
from products where ingredient = 'carrot' and household_id is null;
select pg_temp.check((select count(*) = 1 from price_sightings where status = 'held'), 'a sighting can be held for review');
delete from households where id = :'h3';
delete from auth.users where email = 'hp3@example.com';
