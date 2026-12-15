-- One global product catalogue, with each region's own specifics (audit G4).
--
-- products holds the global row: names, aisle, aliases, and pack size and
-- units as the EU sells them. product_regions holds what a region does
-- differently: its own pack size and units (milk by the half gallon in the
-- US), or that its shops don't sell the product at all (listed = false).
-- Without a row, a region inherits the global one (logic/products.ts
-- forRegion converts it to its measures).
--
-- Replaces products.region_defaults (jsonb keyed by region, unchecked).
-- Only the shared catalogue has rows here: a household's own item is in its
-- region's measures already.

create table if not exists public.product_regions (
  product_id uuid not null references public.products (id) on update cascade on delete cascade,
  region text not null references public.regions (code) on update cascade,
  default_unit text,
  default_qty real check (default_qty is null or default_qty > 0),
  suggested_units text[] not null default '{}',
  -- False: not sold in this region; search and autocomplete leave it out.
  listed boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key (product_id, region)
);
create index if not exists product_regions_region on public.product_regions (region);

-- Shared products only.
create or replace function public.check_product_region()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (select 1 from public.products p where p.id = new.product_id and p.household_id is not null) then
    raise exception 'shared_products_only' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
revoke execute on function public.check_product_region() from public, anon, authenticated;
drop trigger if exists product_regions_check on public.product_regions;
create trigger product_regions_check before insert or update of product_id on public.product_regions
  for each row execute function public.check_product_region();

drop trigger if exists product_regions_updated_at on public.product_regions;
create trigger product_regions_updated_at before update on public.product_regions
  for each row execute function public.set_updated_at();

alter table public.product_regions enable row level security;
drop policy if exists product_regions_select on public.product_regions;
create policy product_regions_select on public.product_regions for select to authenticated using (true);
drop policy if exists product_regions_insert on public.product_regions;
create policy product_regions_insert on public.product_regions for insert to authenticated
  with check ((select public.is_catalog_admin()));
drop policy if exists product_regions_update on public.product_regions;
create policy product_regions_update on public.product_regions for update to authenticated
  using ((select public.is_catalog_admin())) with check ((select public.is_catalog_admin()));
drop policy if exists product_regions_delete on public.product_regions;
create policy product_regions_delete on public.product_regions for delete to authenticated
  using ((select public.is_catalog_admin()));
grant select, insert, update, delete on public.product_regions to authenticated;
revoke all on public.product_regions from anon;

-- Move what region_defaults held.
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'products' and column_name = 'region_defaults') then
    insert into public.product_regions (product_id, region, default_unit, default_qty, suggested_units)
    select p.id, r.key, nullif(r.value ->> 'unit', ''), nullif((r.value ->> 'qty')::real, 0),
           coalesce(array(select jsonb_array_elements_text(r.value -> 'units')), '{}')
    from public.products p
    cross join lateral jsonb_each(p.region_defaults) r
    where p.household_id is null and jsonb_typeof(r.value) = 'object'
      and exists (select 1 from public.regions g where g.code = r.key)
    on conflict (product_id, region) do nothing;
    alter table public.products drop column region_defaults;
  end if;
end;
$$;

-- What a US shop sells where that isn't the EU's amount converted. Never
-- overwrites a row someone set. Safe to re-run; seed.sql calls it after
-- loading the catalogue. Returns the rows added.
create or replace function public.apply_product_region_defaults()
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_count int;
  v_more int;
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
  insert into public.product_regions (product_id, region, default_unit, default_qty, suggested_units)
  select p.id, 'us', us.unit, us.qty, us.units
  from us join public.products p on p.household_id is null and p.search_key = us.key
  on conflict (product_id, region) do nothing;
  get diagnostics v_count = row_count;

  -- Meat and fish bought by weight: a pound, not 500 g's 1.1 lb.
  insert into public.product_regions (product_id, region, default_unit, default_qty, suggested_units)
  select p.id, 'us', 'lb', 1, '{lb,oz,piece,pack}'
  from public.products p
  where p.household_id is null and p.default_aisle = 'meat_fish' and p.default_unit = 'g' and p.default_qty = 500
  on conflict (product_id, region) do nothing;
  get diagnostics v_more = row_count;
  return v_count + v_more;
end;
$$;
revoke execute on function public.apply_product_region_defaults() from public, anon, authenticated;
select public.apply_product_region_defaults();

-- The shared catalogue's version covers its regional rows: phones download
-- it again when a region's pack size changes.
create or replace function public.refresh_catalog_meta(p_name text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.catalog_meta (name, version, changed_at)
  select p_name, case p_name
    when 'products' then md5(coalesce((select string_agg(p::text, '|' order by p.id)
                                       from public.products p where p.household_id is null), '')
                             || coalesce((select string_agg(r::text, '|' order by r.product_id, r.region)
                                          from public.product_regions r), ''))
    when 'ingredients' then md5(coalesce((select string_agg(c::text, '|' order by c.name)
                                          from public.ingredient_catalog c), ''))
    when 'tags' then md5(coalesce((select string_agg(t::text, '|' order by t.id)
                                   from public.tag_catalog t where t.household_id is null), ''))
  end, now()
  on conflict (name) do update set version = excluded.version, changed_at = excluded.changed_at
  where public.catalog_meta.version is distinct from excluded.version;
$$;
revoke execute on function public.refresh_catalog_meta(text) from public, anon, authenticated;

drop trigger if exists product_regions_version on public.product_regions;
create trigger product_regions_version
  after insert or update or delete or truncate on public.product_regions
  for each statement execute function public.catalog_touch('products');

select public.refresh_catalog_meta('products');
