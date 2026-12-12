-- Corrected kcal and protein per 100 g for catalogue ingredients that already
-- exist. seed.sql inserts with "on conflict do nothing", so its new values only
-- reach a fresh database; this brings an existing one in line. Fat, carbs,
-- fibre and saturated fat are updates in seed.sql and apply on a re-run.
--   ground beef: was cooked values, now raw 15% fat
--   mozzarella:  was low-moisture, now fresh (125 g balls)
--   pumpkin:     was butternut squash values
--   sage:        was dried herb, the item is fresh
--   nori:        kcal brought in line with its macros
-- On a fresh database the catalogue is empty here and this changes nothing.

update public.ingredient_catalog c
set kcal_100g = v.kcal, protein_100g = v.protein
from (values
  ('ground beef', 215::real, 18.6::real),
  ('mozzarella', 250, 18),
  ('pumpkin', 26, 1),
  ('sage', 50, 1.7),
  ('nori', 280, 41)
) as v(name, kcal, protein)
where c.name = v.name
  and (c.kcal_100g, c.protein_100g) is distinct from (v.kcal, v.protein);
