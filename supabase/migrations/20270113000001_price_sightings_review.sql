-- Price checks, safer (docs/PRICES.md): a price far off the reference is
-- held here for review instead of being posted to Open Prices ('held'), and
-- each person sends at most a few a day (logic/sightings.ts,
-- DAILY_SIGHTINGS, counted by the price-sightings function on this index).

alter table public.price_sightings drop constraint if exists price_sightings_status_check;
alter table public.price_sightings add constraint price_sightings_status_check
  check (status in ('sending', 'sent', 'failed', 'held'));

create index if not exists price_sightings_user_day on public.price_sightings (user_id, created_at desc);
