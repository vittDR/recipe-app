-- Recipe amounts are stored as typed ("1½ cups", "8 oz", "200 g") and read in
-- each reader's system. This is the conversion engine, both ways, in the
-- database: amount_in(quantity, unit, ingredient, 'metric' | 'us'). An amount
-- already in the reader's system comes back as typed. It mirrors amountIn()
-- in supabase/functions/_shared/logic/measures.ts (the apps use that one for
-- scaled amounts); scripts/check-amounts.ts checks the two give the same.

-- ---------------------------------------------------------------------------
-- Data: units and weights per cup
-- ---------------------------------------------------------------------------

-- Every unit the app knows (logic/units.ts UNITS): what it measures, grams or
-- millilitres in one, and its system (null: both, like spoons and pieces).
create table if not exists public.measure_units (
  unit text primary key,
  kind text not null check (kind in ('mass', 'volume', 'count', 'portion', 'container')),
  factor double precision,
  system text check (system in ('metric', 'us'))
);
alter table public.measure_units enable row level security;
drop policy if exists measure_units_read on public.measure_units;
create policy measure_units_read on public.measure_units for select using (true);
grant select on public.measure_units to anon, authenticated;

insert into public.measure_units (unit, kind, factor, system) values
  ('piece', 'count', null, null),
  ('g', 'mass', 1, 'metric'), ('kg', 'mass', 1000, 'metric'),
  ('ml', 'volume', 1, 'metric'), ('cl', 'volume', 10, 'metric'), ('l', 'volume', 1000, 'metric'),
  ('tbsp', 'volume', 15, null), ('tsp', 'volume', 5, null), ('pinch', 'mass', 0.5, null),
  ('clove', 'portion', null, null), ('slice', 'portion', null, null),
  ('pack', 'container', null, null), ('jar', 'container', null, null), ('bottle', 'container', null, null),
  ('can', 'container', null, null), ('bunch', 'container', null, null), ('bag', 'container', null, null),
  ('stalk', 'container', null, null),
  ('cup', 'volume', 240, 'us'), ('oz', 'mass', 28.35, 'us'), ('lb', 'mass', 453.6, 'us'),
  ('floz', 'volume', 29.57, 'us'), ('pt', 'volume', 473.2, 'us'), ('qt', 'volume', 946.4, 'us'),
  ('gal', 'volume', 3785, 'us')
on conflict (unit) do update set kind = excluded.kind, factor = excluded.factor, system = excluded.system;

-- Grams in a US cup of an ingredient (logic/density.ts), and whether a US cook
-- measures it by the cup (flour, rice, grated cheese) rather than weighing it.
alter table public.ingredient_catalog add column if not exists grams_per_cup double precision;
alter table public.ingredient_catalog add column if not exists measured_by_cup boolean not null default false;

-- Copied from logic/density.ts and BY_CUP in logic/measures.ts; run again by
-- seed.sql once the catalogue is loaded.
create or replace function public.apply_ingredient_densities()
returns void
language sql
set search_path = ''
as $$
  update public.ingredient_catalog c
  set grams_per_cup = v.grams, measured_by_cup = v.by_cup
  from (values
    ('flour', 125, true),
    ('buckwheat flour', 120, true),
    ('gram flour', 90, true),
    ('cornstarch', 128, true),
    ('polenta', 160, true),
    ('breadcrumbs', 110, true),
    ('panko', 50, true),
    ('sugar', 200, true),
    ('honey', 340, true),
    ('maple syrup', 315, true),
    ('rice syrup', 330, true),
    ('desiccated coconut', 85, true),
    ('rice', 185, true),
    ('quinoa', 170, true),
    ('couscous', 175, true),
    ('bulgur', 140, true),
    ('barley', 200, true),
    ('farro', 190, true),
    ('pasta', 100, false),
    ('red lentils', 190, true),
    ('green lentils', 190, true),
    ('moong dal', 200, true),
    ('dried chickpeas', 200, true),
    ('chickpeas', 165, true),
    ('black beans', 170, true),
    ('kidney beans', 175, true),
    ('white beans', 180, true),
    ('butter beans', 180, true),
    ('black-eyed beans', 170, true),
    ('corn', 165, true),
    ('edamame', 155, true),
    ('frozen peas', 145, true),
    ('olives', 135, true),
    ('capers', 135, true),
    ('almonds', 140, true),
    ('cashews', 135, true),
    ('peanuts', 145, true),
    ('walnuts', 100, true),
    ('pistachios', 125, true),
    ('pine nuts', 135, true),
    ('sesame seeds', 145, true),
    ('raisins', 150, true),
    ('dried apricots', 130, true),
    ('prunes', 160, true),
    ('peanut butter', 260, true),
    ('tahini', 240, true),
    ('tomato paste', 260, true),
    ('pesto', 250, true),
    ('mayonnaise', 230, true),
    ('butter', 227, false),
    ('parmesan', 100, true),
    ('pecorino', 100, true),
    ('cheddar', 115, true),
    ('emmental', 110, true),
    ('mozzarella', 115, true),
    ('fontina', 110, true),
    ('feta', 150, true),
    ('goat cheese', 130, true),
    ('ricotta', 245, true),
    ('cottage cheese', 225, true),
    ('cream cheese', 230, true),
    ('greek yogurt', 245, true),
    ('plain yogurt', 245, true),
    ('skyr', 245, true),
    ('fromage blanc', 240, true),
    ('paneer', 130, false),
    ('tofu', 250, false),
    ('onion', 160, false),
    ('shallot', 160, false),
    ('spring onion', 100, false),
    ('leek', 90, false),
    ('carrot', 128, false),
    ('celery', 100, false),
    ('bell pepper', 150, false),
    ('tomato', 180, false),
    ('cherry tomatoes', 150, false),
    ('cucumber', 120, false),
    ('zucchini', 125, false),
    ('eggplant', 82, false),
    ('mushrooms', 70, false),
    ('broccoli', 90, false),
    ('cauliflower', 105, false),
    ('cabbage', 90, false),
    ('kale', 67, false),
    ('spinach', 30, true),
    ('arugula', 20, true),
    ('lettuce', 50, false),
    ('bok choy', 70, false),
    ('green beans', 110, false),
    ('snow peas', 65, false),
    ('bean sprouts', 105, false),
    ('asparagus', 134, false),
    ('brussels sprouts', 88, false),
    ('potato', 150, false),
    ('sweet potato', 135, false),
    ('butternut squash', 140, false),
    ('pumpkin', 116, false),
    ('fennel', 87, false),
    ('beetroot', 136, false),
    ('parsnip', 133, false),
    ('radish', 116, false),
    ('turnip', 130, false),
    ('celeriac', 156, false),
    ('avocado', 150, false),
    ('kimchi', 150, true),
    ('fresh basil', 24, true),
    ('fresh coriander', 16, true),
    ('parsley', 60, true),
    ('apple', 125, false),
    ('pear', 140, false),
    ('peach', 155, false),
    ('pineapple', 165, false),
    ('chicken', 140, false),
    ('chicken breast', 140, false),
    ('chicken thigh', 140, false),
    ('turkey breast', 140, false),
    ('ham', 140, false),
    ('prawns', 145, false),
    ('ground beef', 225, false),
    ('ground pork', 225, false),
    ('ground turkey', 225, false),
    ('ground chicken', 225, false),
    ('fresh mint', 48, false),
    ('dill', 48, false),
    ('chives', 48, false),
    ('tarragon', 48, false),
    ('thyme', 48, false),
    ('sage', 30, false),
    ('rosemary', 30, false),
    ('thai basil', 24, false),
    ('ginger', 95, false),
    ('garlic', 135, false),
    ('salt', 290, false),
    ('black pepper', 110, false),
    ('white pepper', 115, false),
    ('cumin', 95, false),
    ('paprika', 110, false),
    ('chili flakes', 85, false),
    ('chili powder', 130, false),
    ('kashmiri chili powder', 130, false),
    ('turmeric', 145, false),
    ('dried oregano', 48, false),
    ('dried mint', 48, false),
    ('herbes de provence', 48, false),
    ('garam masala', 95, false),
    ('ground coriander', 85, false),
    ('cinnamon', 125, false),
    ('curry powder', 95, false),
    ('allspice', 90, false),
    ('sumac', 120, false),
    ('nutmeg', 105, false),
    ('mustard seeds', 160, false),
    ('caraway seeds', 100, false),
    ('fennel seeds', 95, false),
    ('coriander seeds', 85, false),
    ('ground ginger', 85, false),
    ('cardamom', 95, false),
    ('sichuan pepper', 70, false),
    ('five-spice', 95, false),
    ('ras el hanout', 95, false),
    ('cajun seasoning', 120, false),
    ('za''atar', 70, false),
    ('gochugaru', 85, false),
    ('aleppo pepper', 85, false),
    ('baking powder', 190, false),
    ('baking soda', 220, false),
    ('dashi', 145, false)
  ) as v(name, grams, by_cup)
  where c.name = v.name;
$$;
revoke execute on function public.apply_ingredient_densities() from public, anon, authenticated;
select public.apply_ingredient_densities();

-- ---------------------------------------------------------------------------
-- The engine
-- ---------------------------------------------------------------------------

do $$ begin
  create type public.amount as (quantity double precision, unit text);
exception when duplicate_object then null; end $$;

-- JavaScript's Math.round and Number(x.toFixed(n)), so both engines round alike.
create or replace function public._js_round(x double precision)
returns double precision language sql immutable parallel safe set search_path = ''
as $$ select floor(x + 0.5) $$;

create or replace function public._fixed(x double precision, places int)
returns double precision language sql immutable parallel safe set search_path = ''
as $$ select round(x::numeric, places)::double precision $$;

-- The nearest multiple of one of the steps; the first within tolerance wins (coarse first).
create or replace function public._nearest(q double precision, steps double precision[], tolerance double precision default 0.1)
returns double precision language plpgsql immutable parallel safe set search_path = ''
as $$
declare
  s double precision;
  r double precision;
  finest double precision := steps[array_length(steps, 1)];
begin
  foreach s in array steps loop
    r := public._js_round(q / s) * s;
    if r > 0 and abs(r - q) / q <= tolerance then return public._fixed(r, 4); end if;
  end loop;
  return public._fixed(greatest(finest, public._js_round(q / finest) * finest), 4);
end $$;

-- Cups to the nearest quarter or third.
create or replace function public._nearest_cup_fraction(q double precision)
returns double precision language plpgsql immutable parallel safe set search_path = ''
as $$
declare
  whole double precision := floor(q);
  f double precision;
  x double precision;
  best double precision;
begin
  foreach f in array array[0, 0.25, 1.0 / 3, 0.5, 2.0 / 3, 0.75, 1]::double precision[] loop
    x := whole + f;
    if x > 0 and (best is null or abs(x - q) < abs(best - q)) then best := x; end if;
  end loop;
  return public._fixed(best, 4);
end $$;

-- A whole number or a common fraction (½, ⅓, ⅛...): logic/measures.ts fractionText.
create or replace function public._is_fraction(q double precision)
returns boolean language sql immutable parallel safe set search_path = ''
as $$
  select q > 0 and (
    q - floor(q + 0.01) < 0.01
    or exists (
      select 1 from unnest(array[1.0 / 8, 1.0 / 4, 1.0 / 3, 3.0 / 8, 1.0 / 2, 5.0 / 8, 2.0 / 3, 3.0 / 4, 7.0 / 8]::double precision[]) as g(v)
      where abs(g.v - (q - floor(q + 0.01))) < 0.01
    )
  )
$$;

-- An amount as a cook writes it (logic/ingredients.ts roundQuantity).
create or replace function public.round_quantity(q double precision, p_unit text)
returns double precision language plpgsql immutable parallel safe set search_path = ''
as $$
declare
  u text := lower(trim(coalesce(p_unit, '')));
  steps double precision[];
  tolerance double precision := 0.1;
  finest_gram double precision;
  s double precision;
  r double precision;
  finest double precision;
begin
  if q is null or not q > 0 then return q; end if;
  if (u = 'tsp' and q < 0.125) or (u = 'tbsp' and q < 0.5) then return greatest(0.001, public._fixed(q, 3)); end if;
  case
    when u = 'g' then steps := array[100, 50, 25, 10, 5, 1, 0.5, 0.1]; tolerance := 0.075;
    when u = 'ml' then steps := array[100, 50, 25, 10, 5, 1]; tolerance := 0.075;
    when u in ('kg', 'l') then steps := array[0.5, 0.25, 0.1, 0.05, 0.01]; tolerance := 0.075;
    when u = 'cl' then steps := array[5, 1, 0.5, 0.25]; tolerance := 0.075;
    when u in ('cup', 'lb', 'tsp') then steps := array[1, 0.5, 0.25];
    when u = 'pinch' then steps := array[1];
    when q >= 10 then steps := array[1];
    when q < 0.5 then steps := array[1, 0.5, 0.25];
    else steps := array[1, 0.5];
  end case;
  finest_gram := case when q >= 5 then 1 when q >= 1 then 0.5 else 0.1 end;
  if u = 'g' then steps := array(select x from unnest(steps) as x where x >= finest_gram); end if;
  if u in ('g', 'ml') and q >= 25 and abs(q / 25 - public._js_round(q / 25)) < 1e-9 then return q; end if;
  foreach s in array steps loop
    r := public._js_round(q / s) * s;
    if r > 0 and abs(r - q) / q <= tolerance then return public._fixed(r, 2); end if;
  end loop;
  finest := steps[array_length(steps, 1)];
  return public._fixed(greatest(finest, public._js_round(q / finest) * finest), 2);
end $$;

create or replace function public._grams_per_cup(p_name text)
returns double precision language sql stable parallel safe set search_path = ''
as $$ select grams_per_cup from public.ingredient_catalog where name = p_name $$;

-- A US measure in metric (logic/ingredients.ts toMetric): 8 oz → 225 g, a cup
-- of flour → 125 g, a cup of milk → 250 ml. Others come back unchanged.
create or replace function public.to_metric(q double precision, p_unit text, p_name text default null)
returns public.amount language plpgsql stable parallel safe set search_path = ''
as $$
declare
  u text := lower(trim(coalesce(p_unit, '')));
  per_cup double precision := case when u = 'cup' then public._grams_per_cup(p_name) end;
  m_unit text;
  factor double precision;
  v double precision;
begin
  if per_cup is not null then
    m_unit := 'g'; factor := per_cup;
  else
    select case when mu.kind = 'mass' then 'g' else 'ml' end, mu.factor into m_unit, factor
    from public.measure_units mu where mu.unit = u and mu.system = 'us';
    if m_unit is null then return row(q, p_unit)::public.amount; end if;
  end if;
  if q is null or not q > 0 then return row(q, m_unit)::public.amount; end if;
  v := q * factor;
  if v >= 1000 then
    m_unit := case m_unit when 'g' then 'kg' else 'l' end;
    return row(public.round_quantity(v / 1000, m_unit), m_unit)::public.amount;
  end if;
  return row(public.round_quantity(v, m_unit), m_unit)::public.amount;
end $$;

-- An amount for a metric cook (logic/ingredients.ts kitchenAmount): US measures
-- in metric, 1000 g as 1 kg, a splash under a tablespoon in spoons, under ⅛ tsp
-- a pinch. Metric amounts otherwise as typed.
create or replace function public.kitchen_amount(q double precision, p_unit text, p_name text default null)
returns public.amount language plpgsql stable parallel safe set search_path = ''
as $$
declare
  metric public.amount := public.to_metric(q, p_unit, p_name);
  x double precision := metric.quantity;
  u text := lower(trim(coalesce(metric.unit, '')));
  original text := u;
begin
  if x is null or not x > 0 then return metric; end if;
  if u in ('g', 'ml') and x >= 1000 then x := x / 1000; u := case u when 'g' then 'kg' else 'l' end; end if;
  if u = 'ml' and x < 15 then
    if public.round_quantity(x / 5, 'tsp') >= 3 then return row(public.round_quantity(x / 15, 'tbsp'), 'tbsp')::public.amount; end if;
    x := x / 5; u := 'tsp';
  end if;
  if u = 'tbsp' and x < 0.5 then x := x * 3; u := 'tsp'; end if;
  if u = 'tsp' and x < 0.125 then return row(1, 'pinch')::public.amount; end if;
  if u = original then return metric; end if;
  return row(public.round_quantity(x, u), u)::public.amount;
end $$;

-- A volume as a US cook measures it: spoons under ¼ cup, cups up to 4, then quarts.
create or replace function public._us_volume(ml double precision)
returns public.amount language plpgsql immutable parallel safe set search_path = ''
as $$
declare
  tbsp double precision := ml / 15;
  tsp double precision := ml / 5;
  cups double precision := ml / 240;
begin
  if ml < 240.0 / 4 - 0.5 then
    if tbsp >= 1 then return row(public._nearest(tbsp, array[1, 0.5]), 'tbsp')::public.amount; end if;
    if tsp < 1.0 / 8 then return row(1, 'pinch')::public.amount; end if;
    return row(public._nearest(tsp, array[1, 0.5, 0.25, 0.125], 0.15), 'tsp')::public.amount;
  end if;
  if cups <= 4.05 then return row(public._nearest_cup_fraction(cups), 'cup')::public.amount; end if;
  return row(public._nearest(ml / 946.353, array[1, 0.5, 0.25]), 'qt')::public.amount;
end $$;

-- A weight in ounces under a pound, else pounds; ¼ oz steps under ½ oz, and
-- under ¼ oz teaspoons of something ground (2.5 g each).
create or replace function public._us_weight(g double precision)
returns public.amount language plpgsql immutable parallel safe set search_path = ''
as $$
declare
  oz double precision := g / 28.3495;
  lb double precision := g / 453.592;
begin
  if oz < 0.2 then return public._us_volume((g / 2.5) * 5); end if;
  if oz < 0.5 then return row(public._nearest(oz, array[0.25]), 'oz')::public.amount; end if;
  if oz < 15.5 then
    return row(public._nearest(oz, case when oz < 4 then array[1, 0.5] else array[1] end::double precision[]), 'oz')::public.amount;
  end if;
  return row(public._nearest(lb, case when lb < 4 then array[1, 0.5, 0.25] else array[1, 0.5] end::double precision[]), 'lb')::public.amount;
end $$;

-- An amount already in US measure (or spoons): as typed when it reads well,
-- else the nearest measure a cook has (a scaled 1.4 cups → 1⅓ cups).
create or replace function public._us_tidy(q double precision, u text)
returns public.amount language plpgsql immutable parallel safe set search_path = ''
as $$
begin
  if public._is_fraction(q)
    and (u <> 'tbsp' or q >= 0.5) and (u <> 'tsp' or q >= 0.125) and (u <> 'pinch' or q = floor(q)) then
    return row(q, u)::public.amount;
  end if;
  return case u
    when 'cup' then case when q < 0.25 then public._us_volume(q * 240) else row(public._nearest_cup_fraction(q), 'cup')::public.amount end
    when 'tbsp' then public._us_volume(q * 15)
    when 'tsp' then public._us_volume(q * 5)
    when 'pinch' then row(greatest(1, public._js_round(q)), 'pinch')::public.amount
    else row(public._nearest(q, array[1, 0.5, 0.25]), u)::public.amount
  end;
end $$;

-- An amount for a US cook (logic/measures.ts usKitchenAmount): cups and spoons
-- for liquids and what's measured by the cup, tablespoons of butter, ounces
-- and pounds for the rest; under ½ oz, spoons by the ingredient's weight per
-- cup. US measures and spoons as typed when they read well.
create or replace function public.us_kitchen_amount(q double precision, p_unit text, p_name text default null)
returns public.amount language plpgsql stable parallel safe set search_path = ''
as $$
declare
  u text := lower(trim(coalesce(p_unit, '')));
  def public.measure_units;
  v double precision;
  tbsp double precision;
  per_cup double precision;
  by_cup boolean;
begin
  select * into def from public.measure_units where unit = u;
  if q is null or not q > 0 or def.unit is null then return row(q, p_unit)::public.amount; end if;
  if def.system = 'us' or u in ('tbsp', 'tsp', 'pinch') then return public._us_tidy(q, u); end if;
  if def.factor is null or def.kind not in ('mass', 'volume') then return row(q, p_unit)::public.amount; end if;
  v := q * def.factor;
  if def.kind = 'volume' then return public._us_volume(v); end if;
  if p_name = 'butter' then
    tbsp := v / 14.2;
    if tbsp >= 8 then return row(public._nearest_cup_fraction(tbsp / 16), 'cup')::public.amount; end if;
    if tbsp >= 1 then return row(public._nearest(tbsp, array[1, 0.5]), 'tbsp')::public.amount; end if;
    return row(public._nearest(tbsp * 3, array[1, 0.5, 0.25], 0.15), 'tsp')::public.amount;
  end if;
  select c.grams_per_cup, c.measured_by_cup into per_cup, by_cup from public.ingredient_catalog c where c.name = p_name;
  if per_cup > 0 and (by_cup or v < 28.3495 / 2) then return public._us_volume((v / per_cup) * 240); end if;
  return public._us_weight(v);
end $$;

-- The engine: an amount in a reader's system ('metric' or 'us'), whatever it
-- was typed in. Stored amounts are never changed by it.
create or replace function public.amount_in(q double precision, p_unit text, p_name text, p_system text)
returns public.amount language sql stable parallel safe set search_path = ''
as $$
  select case p_system
    when 'us' then public.us_kitchen_amount(q, p_unit, p_name)
    when 'metric' then public.kitchen_amount(q, p_unit, p_name)
  end
$$;

grant execute on function public.amount_in(double precision, text, text, text) to anon, authenticated;
grant execute on function public.to_metric(double precision, text, text) to anon, authenticated;
grant execute on function public.kitchen_amount(double precision, text, text) to anon, authenticated;
grant execute on function public.us_kitchen_amount(double precision, text, text) to anon, authenticated;

-- Every recipe line as typed and in both systems. The reader's RLS applies.
-- The quantity goes through text as the apps receive it (a real, as JSON).
create or replace view public.recipe_ingredient_amounts with (security_invoker = true) as
select
  ri.id, ri.recipe_id, ri.name, ri.quantity, ri.unit,
  m.quantity as metric_quantity, m.unit as metric_unit,
  us.quantity as us_quantity, us.unit as us_unit
from public.recipe_ingredients ri
cross join lateral public.amount_in(ri.quantity::text::double precision, ri.unit, ri.name, 'metric') m
cross join lateral public.amount_in(ri.quantity::text::double precision, ri.unit, ri.name, 'us') us;
grant select on public.recipe_ingredient_amounts to authenticated;
