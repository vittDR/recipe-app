-- Rounding steps: every catalogue product has one, by what it is; both or
-- neither; a step someone set is never overwritten.
\set ON_ERROR_STOP on

create or replace function pg_temp.check(p_ok boolean, p_msg text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAILED: %', p_msg; end if;
  raise notice 'ok - %', p_msg;
end $$;

create or replace function pg_temp.step(p_key text) returns text language sql as $$
  select step_qty || ' ' || step_unit from public.products where search_key = p_key and household_id is null
$$;

select pg_temp.check((select count(*) = 0 from products p join ingredient_catalog c on c.name = p.ingredient
                      where p.household_id is null and p.step_qty is null and not c.seasoning and c.default_aisle <> 'spices'),
                     'every catalogue product but seasonings has a step');
select pg_temp.check(pg_temp.step('cumin') is null, 'cumin: none, a spoonful stays a spoonful');
select pg_temp.check(pg_temp.step('oeufs') = '1 piece', 'eggs: by the piece');
select pg_temp.check(pg_temp.step('citron') = '1 piece', 'lemons: by the piece');
select pg_temp.check(pg_temp.step('riz') = '100 g', 'rice: by 100 g');
select pg_temp.check(pg_temp.step('pates') = '100 g', 'pasta: by 100 g');
select pg_temp.check(pg_temp.step('creme fraiche') = '50 ml', 'cream: by 50 ml');
select pg_temp.check(pg_temp.step('lait') = '50 ml', 'milk: by 50 ml');
select pg_temp.check(pg_temp.step('persil') = '10 g', 'parsley: by 10 g');
select pg_temp.check(pg_temp.step('lardons') = '50 g', 'lardons: by 50 g');

do $$
begin
  begin
    update products set step_qty = 100, step_unit = null where search_key = 'riz' and household_id is null;
    raise exception 'FAILED: a step without a unit was accepted';
  exception when check_violation then raise notice 'ok - a step needs its unit';
  end;
  begin
    update products set step_qty = 1, step_unit = 'jar' where search_key = 'riz' and household_id is null;
    raise exception 'FAILED: a jar was accepted as a step';
  exception when check_violation then raise notice 'ok - a step is in g, ml or piece';
  end;
end $$;

update products set step_qty = 250 where search_key = 'riz' and household_id is null;
select public.apply_round_steps();
select pg_temp.check(pg_temp.step('riz') = '250 g', 'a step someone set is kept');
update products set step_qty = 100 where search_key = 'riz' and household_id is null;
