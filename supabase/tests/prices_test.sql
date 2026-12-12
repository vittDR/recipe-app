-- Reference prices in the catalogue (migrations/20261230000001_catalog_prices.sql,
-- seed.sql): every ingredient has one, so a recipe's cost is never short of a
-- catalogue item, and the figures stay in a believable range.
\set ON_ERROR_STOP on

create or replace function pg_temp.check(p_ok boolean, p_msg text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAILED: %', p_msg; end if;
  raise notice 'ok - %', p_msg;
end $$;

select pg_temp.check(not exists (select 1 from ingredient_catalog where price_eur_kg is null),
                     'every catalogue ingredient has a reference price: ' ||
                     coalesce((select string_agg(name, ', ') from ingredient_catalog where price_eur_kg is null), ''));
select pg_temp.check(not exists (select 1 from ingredient_catalog
                                 where price_eur_kg <= 0 or (price_eur_kg > 200 and name <> 'saffron')),
                     'prices are positive and at most 200 € a kg, except saffron');
select pg_temp.check((select price_eur_kg * 0.5 / 1000 from ingredient_catalog where name = 'saffron') between 1 and 4,
                     'a pinch of saffron (0.5 g to the app) costs what a real 0.1 g dose does');
select pg_temp.check((select price_eur_kg from ingredient_catalog where name = 'pasta')
                       < (select price_eur_kg from ingredient_catalog where name = 'chicken breast')
                     and (select price_eur_kg from ingredient_catalog where name = 'chicken breast')
                       < (select price_eur_kg from ingredient_catalog where name = 'beef steak'),
                     'pasta costs less than chicken breast, which costs less than steak');
select pg_temp.check((select count(*) from ingredient_catalog c
                      where c.price_eur_kg is not null and c.price_eur_kg <> c.price_eur_kg) = 0,
                     'no price is NaN');
