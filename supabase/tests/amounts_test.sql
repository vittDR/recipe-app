-- Amounts (migrations/20270104000001_amounts.sql): recipe lines stored as
-- typed and read in either system by public.amount_in(). The full comparison
-- with the apps' amountIn() is scripts/check-amounts.ts.
\set ON_ERROR_STOP on

create or replace function pg_temp.check(p_ok boolean, p_msg text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAILED: %', p_msg; end if;
  raise notice 'ok - %', p_msg;
end $$;

create or replace function pg_temp.is(a public.amount, q double precision, u text) returns boolean language sql as $$
  select a.unit is not distinct from u and (a.quantity is not distinct from q or abs(a.quantity - q) < 1e-9)
$$;

-- As typed in the reader's own system.
select pg_temp.check(pg_temp.is(amount_in(1.5, 'cup', 'flour', 'us'), 1.5, 'cup'), '1½ cups of flour stay 1½ cups for a US reader');
select pg_temp.check(pg_temp.is(amount_in(1.0 / 3, 'cup', 'sugar', 'us'), 1.0 / 3, 'cup'), '⅓ cup stays');
select pg_temp.check(pg_temp.is(amount_in(8, 'oz', 'cheddar', 'us'), 8, 'oz'), '8 oz of cheddar stay 8 oz');
select pg_temp.check(pg_temp.is(amount_in(4, 'tbsp', 'butter', 'us'), 4, 'tbsp'), '4 tbsp stay 4 tbsp, not ¼ cup');
select pg_temp.check(pg_temp.is(amount_in(263, 'g', 'flour', 'metric'), 263, 'g'), '263 g stay 263 g for a metric reader');
select pg_temp.check(pg_temp.is(amount_in(2, 'piece', 'onion', 'us'), 2, 'piece'), 'pieces stay pieces');

-- Converted for the other system.
select pg_temp.check(pg_temp.is(amount_in(1.5, 'cup', 'flour', 'metric'), 200, 'g'), '1½ cups of flour read 200 g');
select pg_temp.check(pg_temp.is(amount_in(1, 'cup', 'milk', 'metric'), 250, 'ml'), 'a cup of milk reads 250 ml');
select pg_temp.check(pg_temp.is(amount_in(8, 'oz', 'cheddar', 'metric'), 225, 'g'), '8 oz read 225 g');
select pg_temp.check(pg_temp.is(amount_in(5, 'lb', 'potato', 'metric'), 2.25, 'kg'), '5 lb read 2.25 kg');
select pg_temp.check(pg_temp.is(amount_in(125, 'g', 'flour', 'us'), 1, 'cup'), '125 g of flour read 1 cup');
select pg_temp.check(pg_temp.is(amount_in(450, 'g', 'chicken thigh', 'us'), 1, 'lb'), '450 g of chicken read 1 lb');
select pg_temp.check(pg_temp.is(amount_in(10, 'g', 'ginger', 'us'), 1.5, 'tbsp'), 'under ½ oz: 10 g of ginger read 1½ tbsp');
select pg_temp.check(pg_temp.is(amount_in(60, 'g', 'butter', 'us'), 4, 'tbsp'), 'butter by the tablespoon');
select pg_temp.check(pg_temp.is(amount_in(200, 'ml', 'milk', 'us'), 0.75, 'cup'), '200 ml read ¾ cup');

-- Scaled US amounts that no longer read well, and the odd ones.
select pg_temp.check(pg_temp.is(amount_in(1.4, 'cup', 'flour', 'us'), 1.3333, 'cup'), 'a scaled 1.4 cups reads 1⅓ cups');
select pg_temp.check(pg_temp.is(amount_in(null, 'g', 'flour', 'us'), null, 'g'), 'no quantity: as it is');
select pg_temp.check(pg_temp.is(amount_in(1, 'poignée', 'parsley', 'metric'), 1, 'poignée'), 'a typed unit: as it is');

-- Data and the view.
select pg_temp.check((select grams_per_cup = 125 and measured_by_cup from ingredient_catalog where name = 'flour'), 'the catalogue has weights per cup');
select pg_temp.check((select count(*) from measure_units where system = 'us') = 7, 'seven US units');
select pg_temp.check(
  (select count(*) from recipe_ingredient_amounts) = (select count(*) from recipe_ingredients)
  and not exists (select 1 from recipe_ingredient_amounts where quantity > 0 and unit in ('g', 'ml') and us_unit in ('g', 'ml')),
  'every line reads in both systems, and no US reader sees grams or millilitres'
);
