-- Package sizes: the catalogue's typical sizes, both-or-neither, and a set
-- size is never overwritten.
\set ON_ERROR_STOP on

create or replace function pg_temp.check(p_ok boolean, p_msg text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAILED: %', p_msg; end if;
  raise notice 'ok - %', p_msg;
end $$;

select pg_temp.check((select pack_qty = 20 and pack_unit = 'cl' and default_unit = 'jar'
                      from products where search_key = 'creme fraiche' and household_id is null),
                     'cream: a 20 cl pot, bought in jars');
select pg_temp.check((select pack_qty = 200 and pack_unit = 'g' from products where search_key = 'lardons' and household_id is null),
                     'lardons: 200 g packs');
select pg_temp.check((select pack_qty = 6 and pack_unit = 'piece' from products where search_key = 'oeufs' and household_id is null),
                     'eggs: by 6');
select pg_temp.check((select count(*) >= 93 from products where household_id is null and pack_qty is not null),
                     'every listed size found its product');

do $$
begin
  begin
    update products set pack_qty = 100, pack_unit = null where search_key = 'lardons' and household_id is null;
    raise exception 'FAILED: a size without a unit was accepted';
  exception when check_violation then raise notice 'ok - a size needs its unit';
  end;
  begin
    update products set pack_qty = 1, pack_unit = 'jar' where search_key = 'lardons' and household_id is null;
    raise exception 'FAILED: a container unit was accepted as a size';
  exception when check_violation then raise notice 'ok - a size is in g, kg, ml, cl, l or piece';
  end;
end $$;

update products set pack_qty = 150 where search_key = 'lardons' and household_id is null;
select public.apply_pack_sizes();
select pg_temp.check((select pack_qty = 150 from products where search_key = 'lardons' and household_id is null),
                     'a size someone set is kept');
update products set pack_qty = 200 where search_key = 'lardons' and household_id is null;
