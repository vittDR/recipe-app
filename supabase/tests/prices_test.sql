-- Prices (migrations/20270109000001_prices.sql): markets, a household's
-- market, the catalogue's price categories, and who can read and write prices.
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
  ('00000000-0000-0000-0000-0000000005e1', 'pr1@example.com', '{"first_name":"Ann"}'),
  ('00000000-0000-0000-0000-0000000005e2', 'pr2@example.com', '{"first_name":"Bo"}'),
  ('00000000-0000-0000-0000-0000000005e3', 'pr3@example.com', '{"first_name":"Cal"}'),
  ('00000000-0000-0000-0000-0000000005e4', 'pr4@example.com', '{"first_name":"Di"}');

-- 1. A household's market
select pg_temp.act_as('00000000-0000-0000-0000-0000000005e1');
select create_household('Paris', 'Europe/Paris') as h1 \gset
select pg_temp.check((select market = 'fr' from households where id = :'h1'), 'a French time zone is the French market');

select pg_temp.act_as('00000000-0000-0000-0000-0000000005e2');
select create_household('Rome', 'Europe/Rome') as h2 \gset
select pg_temp.check((select market is null from households where id = :'h2'), 'another European time zone has no market: no prices');

select pg_temp.act_as('00000000-0000-0000-0000-0000000005e3');
select create_household('Chicago', 'America/Chicago') as h3 \gset
select pg_temp.check((select market = 'us' from households where id = :'h3'), 'a US time zone is the US market');

select pg_temp.act_as('00000000-0000-0000-0000-0000000005e4');
select create_household('Expats', 'Europe/Paris', 'us') as h4 \gset
select pg_temp.check((select market is null from households where id = :'h4'), 'a US household in Paris has no French prices');
update households set market = 'us' where id = :'h4';
select pg_temp.check((select market = 'us' from households where id = :'h4'), 'a member can change the market');

-- 2. The catalogue's categories
select pg_temp.act_as(null);
select pg_temp.check((select count(*) >= 250 from products where household_id is null and price_category is not null),
  'most shared products have a price category');
select pg_temp.check((select price_category = 'en:eggs' and price_unit = 'piece' from products where ingredient = 'eggs'),
  'eggs are priced per piece');
select pg_temp.check((select price_unit = 'l' from products where ingredient = 'milk'), 'milk is priced per litre');
select pg_temp.check((select price_category is null from products where ingredient = 'chicken stock'), 'stock has no price category');
update products set price_category = 'en:organic-carrots' where ingredient = 'carrot';
select apply_price_categories();
select pg_temp.check((select price_category = 'en:organic-carrots' from products where ingredient = 'carrot'),
  'applying the categories again never overwrites one someone set');
update products set price_category = 'en:carrots' where ingredient = 'carrot';
do $$ begin
  update products set price_unit = null where ingredient = 'carrot';
  raise exception 'should have failed';
exception when check_violation then null;
end $$;

-- 3. Prices
insert into product_prices (product_id, market, unit, median, pack_size, sample_size, observed_from, observed_to, source)
select id, 'fr', 'kg', 2.09, null, 81, '2026-01-02', '2026-12-10', 'open_prices' from products where ingredient = 'carrot';

select pg_temp.act_as('00000000-0000-0000-0000-0000000005e1');
select pg_temp.check((select count(*) = 1 from product_prices where source = 'open_prices'), 'a member reads prices');
update product_prices set median = 0.01;
select pg_temp.check((select median = 2.09 from product_prices where source = 'open_prices'), 'a member cannot change a price');
do $$ begin
  insert into product_prices (product_id, market, unit, median, sample_size, observed_from, observed_to, source)
  select id, 'fr', 'kg', 1, 3, '2026-01-01', '2026-01-02', 'manual' from products where ingredient = 'onion';
  raise exception 'should have failed';
exception when insufficient_privilege then null;
end $$;

select pg_temp.act_as(null);
select pg_temp.check((select count(*) = 2 from markets), 'France and the US are markets');
select pg_temp.check((select count(*) >= 25 from product_prices where source = 'estimate'), 'France has estimates where Open Prices is thin');
select pg_temp.check((select unit = 'kg' and pack_size = 0.05 from product_prices pp join products p on p.id = pp.product_id where p.ingredient = 'parsley'),
  'parsley is estimated by the kg, a bunch a pack');
select pg_temp.check((select price_unit = 'kg' from products where ingredient = 'cabbage'), 'cabbage is priced by the kg');
select pg_temp.check((select array_agg(code) = '{fr}' from markets where import_prices), 'only France''s prices are imported');

-- 4. The import's login: reads categories, writes prices, nothing else.
set role prices_import;
select pg_temp.check((select count(*) >= 250 from products where price_category is not null), 'the import reads the categories');
select pg_temp.check((select count(*) = 0 from products where household_id is not null), 'the import sees no household''s own products');
insert into product_prices (product_id, market, unit, median, sample_size, observed_from, observed_to, source)
select id, 'fr', 'kg', 2.33, 17, '2026-01-01', '2026-12-01', 'open_prices' from products where price_category = 'en:onions';
select pg_temp.check((select count(*) = 2 from product_prices where source = 'open_prices'), 'the import writes prices');
do $$ begin
  perform count(*) from households;
  raise exception 'should have failed';
exception when insufficient_privilege then null;
end $$;
do $$ begin
  update products set price_unit = 'kg' where price_category = 'en:eggs';
  raise exception 'should have failed';
exception when insufficient_privilege then null;
end $$;
do $$ begin
  delete from product_prices;
  raise exception 'should have failed';
exception when insufficient_privilege then null;
end $$;
reset role;
select pg_temp.check(true, 'the import can''t read households, change products or delete prices');
