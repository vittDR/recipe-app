-- Regions: a household is in Europe ('eu', what the app was built for) or
-- the United States ('us'). The region sets how the kitchen measures (metric,
-- or cups, ounces and °F: logic/measures.ts), which allergens come first and
-- what they're called, and what the shops sell in (pack sizes). The language
-- is separate. More regions can be added: everything here falls back to 'eu'.
--
-- 1. households.region, guessed from the time zone when the household is made.
-- 2. Allergens by region: the US's nine major allergens (wheat added), in the
--    FDA's order and words; the EU's fourteen as before.
-- 3. Products: pack sizes by region (products.region_defaults), the US's.
-- 4. Measures in step text as tokens ("[[200 °C]]"), so a recipe's
--    temperatures, volumes, weights and lengths read in either system.

-- ---------------------------------------------------------------------------
-- 1. The household's region
-- ---------------------------------------------------------------------------

-- Same zones as detectRegion() in logic/region.ts.
create or replace function public.region_of_timezone(p_timezone text)
returns text
language sql immutable set search_path = ''
as $$
  select case
    when p_timezone ~ '^(US/|America/(New_York|Detroit|Kentucky/|Indiana/|Indianapolis|Louisville|Fort_Wayne|Chicago|Menominee|North_Dakota/|Knox_IN|Denver|Boise|Phoenix|Los_Angeles|Anchorage|Juneau|Sitka|Metlakatla|Yakutat|Nome|Adak|Atka|Shiprock|Puerto_Rico)|Pacific/(Honolulu|Johnston|Guam|Saipan|Pago_Pago|Samoa)$)'
    then 'us' else 'eu' end
$$;

alter table public.households
  add column if not exists region text not null default 'eu' check (region in ('eu', 'us'));
grant update (region) on public.households to authenticated;

-- Households made before regions: from their time zone.
update public.households set region = public.region_of_timezone(timezone)
where region is distinct from public.region_of_timezone(timezone);

-- Now with the region: the app sends the device's guess; older apps send none
-- and the time zone decides.
drop function if exists public.create_household(text, text);
create function public.create_household(p_name text, p_timezone text default 'Europe/Paris', p_region text default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
  v_uid uuid := auth.uid();
  v_region text := coalesce(p_region, public.region_of_timezone(p_timezone));
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  if exists (select 1 from public.household_members where user_id = v_uid) then
    raise exception 'already_in_household';
  end if;
  if v_region not in ('eu', 'us') then
    raise exception 'unknown_region';
  end if;
  -- Validates the time zone name; raises on unknown zones.
  perform now() at time zone p_timezone;

  insert into public.households (name, owner_id, timezone, region)
  values (trim(p_name), v_uid, p_timezone, v_region)
  returning id into v_id;

  insert into public.household_members (household_id, user_id) values (v_id, v_uid);

  -- Cook at home every day until the couple says otherwise.
  insert into public.plan_days (household_id, weekday, cook_at_home)
  select v_id, d, true from generate_series(1, 7) as d;

  -- A few basics; the rest is learned (record_list_choices).
  insert into public.household_staples (household_id, product_id)
  select v_id, s from public.starter_staples() as s;

  insert into public.household_aisle_order (household_id, aisle, position)
  select v_id, a, row_number() over ()
  from unnest(enum_range(null::public.aisle)) as a;

  return v_id;
end;
$$;
revoke execute on function public.create_household(text, text, text) from public, anon;
grant execute on function public.create_household(text, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Allergens by region
-- ---------------------------------------------------------------------------

-- Wheat: one of the US's nine; the EU names gluten (cereals that contain it).
-- Its links are gluten's, less what holds only barley (seed.sql makes them
-- again for a new database).
insert into public.allergens (key, name_fr, name_en, position) values ('wheat', 'Blé', 'Wheat', 15)
on conflict (key) do update set name_fr = excluded.name_fr, name_en = excluded.name_en, position = excluded.position;

insert into public.allergen_ingredients (allergen, ingredient)
select 'wheat', ingredient from public.allergen_ingredients
where allergen = 'gluten' and ingredient not in ('barley', 'beer', 'miso paste')
on conflict do nothing;

-- A region's major allergens, in its order and its own words where they differ
-- from the allergen's (the US says milk, not lactose). The others are still
-- offered, after them.
create table if not exists public.allergen_regions (
  region text not null check (region in ('eu', 'us')),
  allergen text not null references public.allergens (key) on delete cascade,
  position int not null,
  name_fr text,
  name_en text,
  primary key (region, allergen)
);
alter table public.allergen_regions enable row level security;
grant select on public.allergen_regions to authenticated;
drop policy if exists allergen_regions_read on public.allergen_regions;
create policy allergen_regions_read on public.allergen_regions for select to authenticated using (true);

insert into public.allergen_regions (region, allergen, position, name_fr, name_en) values
  -- The EU's 14 (Regulation 1169/2011), as the app has always listed them.
  ('eu', 'gluten', 1, null, null), ('eu', 'milk', 2, null, null), ('eu', 'nuts', 3, null, null),
  ('eu', 'peanuts', 4, null, null), ('eu', 'eggs', 5, null, null), ('eu', 'fish', 6, null, null),
  ('eu', 'crustaceans', 7, null, null), ('eu', 'molluscs', 8, null, null), ('eu', 'soy', 9, null, null),
  ('eu', 'sesame', 10, null, null), ('eu', 'celery', 11, null, null), ('eu', 'mustard', 12, null, null),
  ('eu', 'sulphites', 13, null, null), ('eu', 'lupin', 14, null, null),
  -- The US's nine major food allergens (FALCPA, and sesame since the FASTER Act), in the FDA's order.
  ('us', 'milk', 1, 'Lait', 'Milk'), ('us', 'eggs', 2, null, null), ('us', 'fish', 3, null, null),
  ('us', 'crustaceans', 4, 'Crustacés', 'Shellfish'), ('us', 'nuts', 5, null, null),
  ('us', 'peanuts', 6, null, null), ('us', 'wheat', 7, null, null), ('us', 'soy', 8, null, null),
  ('us', 'sesame', 9, null, null)
on conflict (region, allergen) do update set position = excluded.position, name_fr = excluded.name_fr, name_en = excluded.name_en;

-- ---------------------------------------------------------------------------
-- 3. Pack sizes by region
-- ---------------------------------------------------------------------------

-- default_unit, default_qty and suggested_units are the EU's. Another region's
-- are here, by region: {"us": {"unit": "lb", "qty": 1, "units": ["lb", "oz", "pack"]}}.
-- A product without its region's falls back to the EU's, converted
-- (logic/products.ts forRegion: 500 g reads 1 lb in the US).
alter table public.products add column if not exists region_defaults jsonb not null default '{}'::jsonb
  check (jsonb_typeof(region_defaults) = 'object');

-- What a US shop sells where that isn't the EU's amount converted: milk by the
-- half gallon, potatoes in 5 lb bags, cheese in 8 oz packs. Never overwrites a
-- value someone set. Safe to re-run; seed.sql calls it after loading the catalogue.
create or replace function public.apply_product_region_defaults()
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_count int;
begin
  with us (key, unit, qty, units) as (values
    -- produce
    ('carotte', 'lb', 2::real, '{lb,piece,bag,bunch}'::text[]), ('pomme de terre', 'lb', 5, '{lb,piece,bag}'),
    ('clementines', 'lb', 3, '{lb,bag,piece}'), ('raisin', 'lb', 2, '{lb,bag}'), ('haricots verts', 'lb', 1, '{lb,oz,bag}'),
    ('pois gourmands', 'oz', 8, '{oz,lb,bag}'), ('champignons', 'oz', 8, '{oz,lb,pack}'),
    -- meat and fish
    ('cuisse de poulet', 'lb', 2, '{lb,oz,pack,piece}'), ('crevettes', 'lb', 1, '{lb,oz,bag}'),
    ('moules', 'lb', 2, '{lb,bag}'), ('lardons', 'oz', 8, '{oz,pack}'),
    -- dairy and eggs
    ('lait', 'gal', 0.5, '{gal,qt,floz}'), ('lait d avoine', 'gal', 0.5, '{gal,qt,floz}'),
    ('oeufs', 'piece', 12, '{piece,pack}'), ('beurre', 'lb', 1, '{lb,oz,pack}'),
    ('comte', 'oz', 8, '{oz,lb,pack}'), ('emmental', 'oz', 8, '{oz,lb,pack}'), ('feta', 'oz', 8, '{oz,pack}'),
    ('fontina', 'oz', 8, '{oz,lb,pack}'), ('parmesan', 'oz', 8, '{oz,pack}'), ('pecorino', 'oz', 8, '{oz,pack}'),
    ('ricotta', 'oz', 15, '{oz,pack}'),
    -- pantry
    ('farine', 'lb', 5, '{lb,bag}'), ('sucre', 'lb', 4, '{lb,bag}')
  )
  update public.products p
  set region_defaults = p.region_defaults || jsonb_build_object('us', jsonb_build_object('unit', us.unit, 'qty', us.qty, 'units', to_jsonb(us.units)))
  from us
  where p.household_id is null and p.search_key = us.key and not (p.region_defaults ? 'us');
  get diagnostics v_count = row_count;

  -- Meat and fish bought by weight: a pound, not 500 g's 1.1 lb.
  update public.products p
  set region_defaults = p.region_defaults || '{"us": {"unit": "lb", "qty": 1, "units": ["lb", "oz", "piece", "pack"]}}'::jsonb
  where p.household_id is null and p.default_aisle = 'meat_fish' and p.default_unit = 'g' and p.default_qty = 500
    and not (p.region_defaults ? 'us');
  return v_count;
end;
$$;
revoke execute on function public.apply_product_region_defaults() from public, anon, authenticated;

select public.apply_product_region_defaults();

-- ---------------------------------------------------------------------------
-- 4. Measures in step text
-- ---------------------------------------------------------------------------

-- "Heat the oven to 200 °C" → "Heat the oven to [[200 °C]]": a number (or a
-- range) and a unit, as tokens the app writes out in the reader's system.
-- The app's tokeniseMeasures() (logic/measures.ts) writes the seed library's;
-- this one catches what's typed, imported or saved by older apps, and is safe
-- to run on text that has tokens already.
create or replace function public.tokenise_measures(p_text text)
returns text
language plpgsql immutable set search_path = ''
as $$
declare
  s text := p_text;
begin
  if s is null or s !~ '[0-9]' then
    return s;
  end if;
  -- Two sides of a tin: "9x13-inch", "20 x 30 cm".
  s := regexp_replace(s, '(^|[^[:alnum:].,/[–−-])([0-9]+(?:[.,][0-9]+)?)\s?[x×]\s?([0-9]+(?:[.,][0-9]+)?)(?:\s?-\s?|\s)?(cm|inch(?:es)?|″)(?![[:alpha:]])',
                      '\1[[\2 \4]] × [[\3 \4]]', 'g');
  -- A number or a range, then a unit; not inside a word, a number or a token.
  s := regexp_replace(s,
    '(^|[^[:alnum:].,/[–−-])([0-9]+(?:[.,][0-9]+)?)(?:\s*(?:-|–|—|to|à)\s*([0-9]+(?:[.,][0-9]+)?))?(?:\s?-\s?|\s)?'
    || '([°º˚]\s?[CF]|fl\.?\s?oz|ml|cl|kg|cm|mm|[lL]|g|inch(?:es)?|″|cups?|oz|lbs?)(?![[:alpha:]''’])',
    '\1[[\2-\3 \4]]', 'g');
  -- Tidy the tokens: no range end, decimal points, one spelling per unit.
  s := regexp_replace(s, '\[\[([0-9.,]+)- ', '[[\1 ', 'g');
  s := regexp_replace(s, '\[\[([0-9]+),([0-9]+)', '[[\1.\2', 'g');
  s := regexp_replace(s, '\[\[([0-9.]+)-([0-9]+),([0-9]+)', '[[\1-\2.\3', 'g');
  s := regexp_replace(s, '\[\[([0-9.-]+) [°º˚]\s?([CF])\]\]', '[[\1 °\2]]', 'g');
  s := regexp_replace(s, '\[\[([0-9.-]+) fl\.?\s?oz\]\]', '[[\1 fl oz]]', 'g');
  s := regexp_replace(s, '\[\[([0-9.-]+) L\]\]', '[[\1 l]]', 'g');
  s := regexp_replace(s, '\[\[([0-9.-]+) (?:inch(?:es)?|″)\]\]', '[[\1 in]]', 'g');
  s := regexp_replace(s, '\[\[([0-9.-]+) cups\]\]', '[[\1 cup]]', 'g');
  s := regexp_replace(s, '\[\[([0-9.-]+) lbs\]\]', '[[\1 lb]]', 'g');
  -- Whole numbers without a trailing ".0".
  s := regexp_replace(s, '\[\[([0-9]+)\.0+([ -])', '[[\1\2', 'g');
  return s;
end;
$$;

-- A recipe's steps (a JSON list of strings), and its translations' steps.
create or replace function public.tokenise_steps(p_steps jsonb)
returns jsonb
language sql immutable set search_path = ''
as $$
  select case when jsonb_typeof(p_steps) = 'array' then coalesce(
    (select jsonb_agg(case when jsonb_typeof(x) = 'string' then to_jsonb(public.tokenise_measures(x #>> '{}')) else x end order by i)
     from jsonb_array_elements(p_steps) with ordinality as e(x, i)),
    '[]'::jsonb) else p_steps end
$$;

create or replace function public.tokenise_translations(p_translations jsonb)
returns jsonb
language sql immutable set search_path = ''
as $$
  select case when jsonb_typeof(p_translations) = 'object' then coalesce(
    (select jsonb_object_agg(k, case when jsonb_typeof(v) = 'object' and v ? 'steps'
                                     then jsonb_set(v, '{steps}', public.tokenise_steps(v -> 'steps')) else v end)
     from jsonb_each(p_translations) as e(k, v)),
    '{}'::jsonb) else p_translations end
$$;

create or replace function public.tokenise_recipe_steps()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.steps := public.tokenise_steps(new.steps);
  new.translations := public.tokenise_translations(new.translations);
  return new;
end;
$$;

drop trigger if exists recipes_tokenise_measures on public.recipes;
create trigger recipes_tokenise_measures
  before insert or update of steps, translations on public.recipes
  for each row execute function public.tokenise_recipe_steps();

-- Every recipe there is: the trigger writes the tokens.
update public.recipes set steps = steps, translations = translations
where steps is distinct from public.tokenise_steps(steps)
   or translations is distinct from public.tokenise_translations(translations);
