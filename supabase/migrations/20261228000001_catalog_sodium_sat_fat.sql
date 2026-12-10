-- Sodium and saturated fat per 100 g in the ingredient catalogue, kept as
-- reference data: nothing computes with them yet. They are not part of the
-- macros (estimateMacros), the healthy rule or the classification, so adding
-- them changes no recipe's numbers. Values are filled by seed.sql.

alter table public.ingredient_catalog add column if not exists sodium_mg_100g real;
alter table public.ingredient_catalog add column if not exists sat_fat_100g real;

comment on column public.ingredient_catalog.sodium_mg_100g is
  'Sodium, mg per 100 g (per 100 ml as prepared for stock). Approximate reference data, not used in macros.';
comment on column public.ingredient_catalog.sat_fat_100g is
  'Saturated fat, g per 100 g. Approximate reference data, not used in macros.';
