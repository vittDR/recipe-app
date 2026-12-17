-- Missing prices (design handoff "Prix manquants", December 2026): what a
-- household pays for a product, and the price sightings it sends to Open
-- Prices.
--
-- 1. household_prices: "Your price", one per household and product, per kg,
--    litre or piece. In the household's estimates (the Groceries pill and the
--    Estimated prices sheet) it replaces the reference price. Never shared.
--    nudge_dismissed: the household closed the "send a price check" card for
--    this product.
-- 2. price_sightings: a price check (a photo of the shelf tag or the receipt,
--    the price, the store) sent to Open Prices under Dineamite's account by
--    the price-sightings function. The household sees its own, so the item
--    sheet can say a check was sent; the photo isn't kept. Once Open Prices
--    has enough prices for the product, the weekly import moves the reference
--    price (docs/PRICES.md): nothing here waits on it.

-- ---------------------------------------------------------------------------
-- 1. Your price
-- ---------------------------------------------------------------------------

create table if not exists public.household_prices (
  household_id uuid not null references public.households (id) on delete cascade,
  product_id uuid not null references public.products (id) on update cascade on delete cascade,
  unit text not null check (unit in ('kg', 'l', 'piece')),
  -- In the household's market's currency.
  price numeric(10, 4) not null check (price > 0 and price < 100000),
  nudge_dismissed boolean not null default false,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (household_id, product_id)
);

alter table public.household_prices enable row level security;
drop policy if exists household_prices_all on public.household_prices;
create policy household_prices_all on public.household_prices for all to authenticated
  using (household_id = (select public.my_household_id()))
  with check (household_id = (select public.my_household_id()));
grant select, insert, update, delete on public.household_prices to authenticated;
revoke all on public.household_prices from anon;

-- Only a shared product or the household's own.
drop trigger if exists household_prices_refs on public.household_prices;
create trigger household_prices_refs before insert or update of household_id, product_id
  on public.household_prices for each row execute function public.check_household_refs();

-- Who changed it and when, whatever the client sends.
create or replace function public.stamp_household_price()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  return new;
end;
$$;
revoke execute on function public.stamp_household_price() from public, anon, authenticated;
drop trigger if exists household_prices_stamp on public.household_prices;
create trigger household_prices_stamp before insert or update on public.household_prices
  for each row execute function public.stamp_household_price();

-- ---------------------------------------------------------------------------
-- 2. Price sightings
-- ---------------------------------------------------------------------------

create table if not exists public.price_sightings (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  product_id uuid not null references public.products (id) on update cascade on delete cascade,
  user_id uuid references public.profiles (id) on delete set null,
  -- packaged: a barcode, priced per pack; loose: per kg or per piece.
  kind text not null check (kind in ('packaged', 'loose')),
  barcode text check (barcode is null or barcode ~ '^[0-9]{6,14}$'),
  check ((kind = 'packaged') = (barcode is not null)),
  -- As read on the tag: the pack's price, or the loose price per `price_per`.
  price numeric(10, 4) not null check (price > 0 and price < 100000),
  price_per text check (price_per in ('kg', 'piece')),
  check ((kind = 'loose') = (price_per is not null)),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  -- The same price per kg, litre or piece, when it can be worked out (a pack's size).
  unit_price numeric(10, 4) check (unit_price is null or unit_price > 0),
  unit text check (unit in ('kg', 'l', 'piece')),
  -- The store, from OpenStreetMap: Open Prices knows stores by their OSM id.
  osm_id bigint not null check (osm_id > 0),
  osm_type text not null check (osm_type in ('node', 'way', 'relation')),
  store_name text not null check (char_length(store_name) between 1 and 200),
  seen_on date not null,
  -- sending: being posted; sent: Open Prices has it; failed: it refused or was unreachable.
  status text not null default 'sending' check (status in ('sending', 'sent', 'failed')),
  off_proof_id bigint,
  off_price_id bigint,
  error text,
  created_at timestamptz not null default now()
);
create index if not exists price_sightings_household on public.price_sightings (household_id, product_id, created_at desc);

-- The household reads its own; only the function (service role) writes.
alter table public.price_sightings enable row level security;
drop policy if exists price_sightings_select on public.price_sightings;
create policy price_sightings_select on public.price_sightings for select to authenticated
  using (household_id = (select public.my_household_id()));
grant select on public.price_sightings to authenticated;
revoke all on public.price_sightings from anon;

drop trigger if exists price_sightings_refs on public.price_sightings;
create trigger price_sightings_refs before insert or update of household_id, product_id
  on public.price_sightings for each row execute function public.check_household_refs();
