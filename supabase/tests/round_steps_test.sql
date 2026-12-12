-- Rounding steps set by hand: none by default (the app's rule applies), a
-- value always with its unit, in g, ml or piece.
\set ON_ERROR_STOP on

create or replace function pg_temp.check(p_ok boolean, p_msg text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAILED: %', p_msg; end if;
  raise notice 'ok - %', p_msg;
end $$;

select pg_temp.check((select count(*) = 0 from products where step_qty is not null or step_unit is not null),
                     'no step is stored by default: the rule decides');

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

update products set step_qty = 250, step_unit = 'g' where search_key = 'riz' and household_id is null;
select pg_temp.check((select step_qty = 250 from products where search_key = 'riz' and household_id is null), 'a step can be set');
update products set step_qty = null, step_unit = null where search_key = 'riz' and household_id is null;
