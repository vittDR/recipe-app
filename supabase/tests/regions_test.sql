-- Regions (migrations/20270105000001_regions.sql): a household's region from
-- its time zone, the US's nine allergens, US pack sizes, and measures in step
-- text as tokens.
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
  ('00000000-0000-0000-0000-0000000001e1', 'rg1@example.com', '{"first_name":"Ann"}'),
  ('00000000-0000-0000-0000-0000000001e2', 'rg2@example.com', '{"first_name":"Bo"}'),
  ('00000000-0000-0000-0000-0000000001e3', 'rg3@example.com', '{"first_name":"Cal"}');

-- 1. The household's region
select pg_temp.act_as('00000000-0000-0000-0000-0000000001e1');
select create_household('Chicago', 'America/Chicago') as h1 \gset
select pg_temp.check((select region = 'us' from households where id = :'h1'), 'a US time zone makes a US household');
update households set region = 'eu' where id = :'h1';
select pg_temp.check((select region = 'eu' from households where id = :'h1'), 'a member can change the region');
do $$ begin
  update households set region = 'mars';
  raise exception 'should have failed';
exception when foreign_key_violation then null; -- regions is a table (20270107000001_db_audit_fixes.sql)
end $$;

select pg_temp.act_as('00000000-0000-0000-0000-0000000001e2');
select create_household('Paris', 'Europe/Paris') as h2 \gset
select pg_temp.check((select region = 'eu' from households where id = :'h2'), 'a European time zone makes an EU household');

select pg_temp.act_as('00000000-0000-0000-0000-0000000001e3');
select create_household('Expats', 'Europe/Paris', 'us') as h3 \gset
select pg_temp.check((select region = 'us' from households where id = :'h3'), 'the app''s guess wins over the time zone');
select pg_temp.act_as(null);

-- 2. Allergens by region
select pg_temp.check((select array_agg(allergen order by position) = '{milk,eggs,fish,crustaceans,nuts,peanuts,wheat,soy,sesame}'
                      from allergen_regions where region = 'us'), 'the US nine, in the FDA order');
select pg_temp.check((select name_en = 'Milk' from allergen_regions where region = 'us' and allergen = 'milk'), 'the US says milk');
select pg_temp.check(exists (select 1 from allergen_ingredients where allergen = 'wheat' and ingredient = 'pasta'), 'wheat covers pasta');
select pg_temp.check(not exists (select 1 from allergen_ingredients where allergen = 'wheat' and ingredient = 'barley'), 'but not barley');

-- 3. Pack sizes by region
select pg_temp.check((select r.default_unit = 'gal' from product_regions r join products p on p.id = r.product_id
                      where p.household_id is null and p.search_key = 'lait' and r.region = 'us'),
                     'milk by the gallon in the US');
select pg_temp.check(not exists (select 1 from information_schema.columns
                                 where table_schema = 'public' and table_name = 'products' and column_name = 'region_defaults'),
                     'region_defaults has moved to product_regions');
select pg_temp.check((select default_unit = 'l' from products where household_id is null and search_key = 'lait'), 'and by the litre in the EU');
select pg_temp.check((select apply_product_region_defaults() = 0), 'filling them again changes nothing');

-- Regional rows: shared products only, a real region, and the catalogue version moves.
do $$
declare
  v_before text := (select version from catalog_meta where name = 'products');
  v_own uuid;
begin
  update product_regions set listed = false
  where region = 'us' and product_id = (select id from products where household_id is null and search_key = 'lait');
  perform pg_temp.check((select version from catalog_meta where name = 'products') <> v_before, 'unlisting moves the catalogue version');
  update product_regions set listed = true
  where region = 'us' and product_id = (select id from products where household_id is null and search_key = 'lait');
  begin
    insert into product_regions (product_id, region) select id, 'mars' from products where household_id is null limit 1;
    perform pg_temp.check(false, 'an unknown region is refused');
  exception when foreign_key_violation then perform pg_temp.check(true, 'an unknown region is refused');
  end;
  select id into v_own from products where household_id is not null limit 1;
  if v_own is not null then
    begin
      insert into product_regions (product_id, region) values (v_own, 'us');
      perform pg_temp.check(false, 'a household''s own item has no regional rows');
    exception when check_violation then perform pg_temp.check(true, 'a household''s own item has no regional rows');
    end;
  end if;
end;
$$;

-- 4. Measures in step text
select pg_temp.check(tokenise_measures('Heat the oven to 200°C and add 1,5 l water') = 'Heat the oven to [[200 °C]] and add [[1.5 l]] water',
                     'temperatures and volumes become tokens');
select pg_temp.check(tokenise_measures('Cook 52-55 °C in a 20–22 cm tin, 18-20 min, 2 cloves') = 'Cook [[52-55 °C]] in a [[20-22 cm]] tin, 18-20 min, 2 cloves',
                     'ranges, not minutes or cloves');
select pg_temp.check(tokenise_measures('a 9x13-inch dish at 350°F, 2 cups stock') = 'a [[9 in]] × [[13 in]] dish at [[350 °F]], [[2 cup]] stock',
                     'US measures too');
select pg_temp.check(tokenise_measures(tokenise_measures('200 °C, 52-55 °C, 1,5 l')) = tokenise_measures('200 °C, 52-55 °C, 1,5 l'),
                     'safe to run twice');

select pg_temp.act_as('00000000-0000-0000-0000-0000000001e1');
insert into recipes (household_id, title, servings, steps, translations, source_type)
values (:'h1', 'Roast', 2, '["Heat the oven to 220 °C."]', '{"fr": {"title": "Rôti", "steps": ["Préchauffer le four à 220 °C."]}}', 'typed')
returning id as rid \gset
select pg_temp.check((select steps ->> 0 = 'Heat the oven to [[220 °C]].' and translations -> 'fr' -> 'steps' ->> 0 = 'Préchauffer le four à [[220 °C]].'
                      from recipes where id = :'rid'), 'a saved recipe''s steps and translations get tokens');
update recipes set steps = '["Bake at 400°F."]' where id = :'rid';
select pg_temp.check((select steps ->> 0 = 'Bake at [[400 °F]].' from recipes where id = :'rid'), 'and so does an edit');
select pg_temp.act_as(null);
select pg_temp.check(not exists (select 1 from recipes where steps is distinct from tokenise_steps(steps)), 'every recipe has its tokens');
