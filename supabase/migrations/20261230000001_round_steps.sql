-- Rounding steps set by hand. Recipe amounts go on the list rounded up to a
-- step per product, a value and a unit (22 g of rice by 100 g is 100 g, half
-- a lemon 1 lemon, 2 eggs stay 2). The step comes from a rule in the app
-- (logic/groceries.ts stepFor: by the piece, herbs 10 g, liquids 50 ml,
-- starches 100 g, else 50 g); these columns only hold a step someone set for
-- one product instead, in the catalogue editor. Null = the rule's.

alter table public.products
  add column step_qty real check (step_qty is null or step_qty > 0),
  add column step_unit text check (step_unit is null or step_unit in ('g', 'ml', 'piece')),
  add constraint products_step_both check ((step_qty is null) = (step_unit is null));
