-- Reference prices in the ingredient catalogue: what an ingredient costs in an
-- ordinary French supermarket, per kg as sold (per litre for liquids, which
-- the app weighs 1 g a ml). Good enough to tell a cheap dinner from a dear
-- one, not to predict a receipt: brands, shops, promotions and seasons move
-- real prices by a third or more. Values are filled by seed.sql; the app works
-- out a recipe's cost from them (estimateCost in _shared/logic/ingredients.ts).

alter table public.ingredient_catalog add column if not exists price_eur_kg real
  check (price_eur_kg is null or price_eur_kg >= 0);

comment on column public.ingredient_catalog.price_eur_kg is
  'Reference price, € per kg as sold (per litre for liquids; stock per litre as prepared; canned pulses and vegetables per kg drained). Approximate French supermarket average.';
