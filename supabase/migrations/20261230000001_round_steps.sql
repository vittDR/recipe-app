-- Rounding steps: the measure a product's recipe amounts round up to on the
-- list, as a value and a unit (1 piece, 50 g, 100 g of rice, 50 ml). 22 g of
-- rice goes on the list as 100 g, 130 ml of cream as 150 ml, half a lemon as
-- 1 lemon; 2 eggs stay 2 (logic/groceries.ts roundUpToStep). Products
-- without a step keep the recipe's exact amount.

alter table public.products
  add column step_qty real check (step_qty is null or step_qty > 0),
  add column step_unit text check (step_unit is null or step_unit in ('g', 'ml', 'piece')),
  add constraint products_step_both check ((step_qty is null) = (step_unit is null));

-- Fills a step for each shared product of a catalogue ingredient that has
-- none (and isn't a seasoning), from what it is rather than its package sizes:
--   bought by the piece, with a weight per piece   1 piece (eggs, onions, lemons)
--   bought by the bunch (fresh herbs)              10 g
--   liquids                                        50 ml (milk, cream, wine, stock)
--   rice, pasta, grains, noodles, potatoes         100 g
--   anything else (meat, fish, cheese, veg...)     50 g
-- Seasonings and spices (oil, soy sauce, cumin) get none: a recipe's spoonful
-- stays a spoonful, the jar is bought whatever the amount.
-- Never overwrites a step someone set. Safe to re-run; seed.sql calls it
-- after loading the catalogue.
create or replace function public.apply_round_steps()
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_count int;
begin
  with steps (kind, qty, unit) as (values
    ('piece', 1::real, 'piece'), ('herb', 10, 'g'), ('liquid', 50, 'ml'), ('starch', 100, 'g'), ('other', 50, 'g')
  ),
  chosen as (
    select p.id,
      case
        when p.default_unit = 'piece' and c.grams_per_unit is not null then 'piece'
        when p.default_unit = 'bunch' then 'herb'
        when c.seasoning or c.default_aisle = 'spices' then null
        when 'liquid' = any (c.traits) or p.default_unit in ('ml', 'cl', 'l', 'bottle') then 'liquid'
        when c.traits && '{starch:rice,starch:pasta,starch:grain,starch:noodles,starch:potato}'::text[] then 'starch'
        else 'other'
      end as kind
    from public.products p
    join public.ingredient_catalog c on c.name = p.ingredient
    where p.household_id is null and p.step_qty is null
  )
  update public.products p
  set step_qty = s.qty, step_unit = s.unit
  from chosen c
  join steps s on s.kind = c.kind
  where p.id = c.id;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke execute on function public.apply_round_steps() from public, anon, authenticated;

select public.apply_round_steps();
