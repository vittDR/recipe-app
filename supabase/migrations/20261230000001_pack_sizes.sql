-- Package sizes: what one package of a product holds, as a value and a unit
-- (200 g of lardons, 20 cl of cream, 6 eggs, 1 lemon). Recipe amounts go on
-- the list as whole packages (logic/groceries.ts toPackages): 130 ml of cream
-- is 1 pot, 300 g of lardons 400 g. Products without one keep the recipe's
-- exact amount. The unit the list shows is still the product's default_unit
-- (jar, can, bunch... count packages; g, kg, piece show their total).

alter table public.products
  add column pack_qty real check (pack_qty is null or pack_qty > 0),
  add column pack_unit text check (pack_unit is null or pack_unit in ('g', 'kg', 'ml', 'cl', 'l', 'piece')),
  add constraint products_pack_both check ((pack_qty is null) = (pack_unit is null));

-- Fills typical French supermarket sizes for shared products that have none.
-- Never overwrites a size someone set. Safe to re-run; seed.sql calls it after
-- loading the catalogue.
create or replace function public.apply_pack_sizes()
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_count int;
begin
  with known (key, qty, unit) as (values
    -- fruit and veg sold by the piece
    ('oignon', 1::real, 'piece'), ('echalote', 1, 'piece'), ('citron', 1, 'piece'), ('citron vert', 1, 'piece'),
    ('tomate', 1, 'piece'), ('poivron', 1, 'piece'), ('concombre', 1, 'piece'), ('courgette', 1, 'piece'),
    ('aubergine', 1, 'piece'), ('avocat', 1, 'piece'), ('patate douce', 1, 'piece'), ('brocoli', 1, 'piece'),
    ('chou', 1, 'piece'), ('chou fleur', 1, 'piece'), ('salade', 1, 'piece'), ('poireau', 1, 'piece'),
    ('fenouil', 1, 'piece'), ('pak choi', 1, 'piece'), ('butternut', 1, 'piece'), ('ananas', 1, 'piece'),
    ('artichaut', 1, 'piece'), ('orange', 1, 'piece'), ('pomme', 1, 'piece'), ('poire', 1, 'piece'),
    -- fruit and veg in bags and trays
    ('pomme de terre', 1, 'kg'), ('carotte', 1, 'kg'), ('tomates cerises', 250, 'g'), ('champignons', 250, 'g'),
    ('roquette', 125, 'g'),
    -- herbs, by the bunch
    ('persil', 50, 'g'), ('coriandre', 50, 'g'), ('menthe', 50, 'g'), ('basilic', 50, 'g'),
    ('aneth', 50, 'g'), ('ciboulette', 50, 'g'), ('estragon', 50, 'g'),
    -- dry goods
    ('riz', 1, 'kg'), ('pates', 500, 'g'), ('nouilles', 250, 'g'), ('semoule', 500, 'g'), ('boulgour', 500, 'g'),
    ('quinoa', 500, 'g'), ('lentilles', 500, 'g'), ('lentilles corail', 500, 'g'), ('polenta', 500, 'g'),
    ('gnocchis', 500, 'g'), ('amandes', 200, 'g'),
    -- tins, jars and bottles
    ('tomates concassees', 400, 'g'), ('haricots noirs', 400, 'g'), ('haricots rouges', 400, 'g'),
    ('haricots blancs', 400, 'g'), ('pois chiches', 400, 'g'), ('mais', 285, 'g'), ('thon', 140, 'g'),
    ('sardines', 135, 'g'), ('lait de coco', 40, 'cl'), ('lait de coco allege', 40, 'cl'),
    ('coulis de tomate', 500, 'g'), ('concentre de tomate', 140, 'g'), ('olives', 160, 'g'), ('capres', 100, 'g'),
    ('pesto', 190, 'g'), ('miel', 500, 'g'), ('huile de sesame', 25, 'cl'), ('vin blanc', 75, 'cl'), ('vin rouge', 75, 'cl'),
    -- dairy and eggs
    ('oeufs', 6, 'piece'), ('lait', 1, 'l'), ('creme fraiche', 20, 'cl'), ('creme liquide', 20, 'cl'),
    ('beurre', 250, 'g'), ('yaourt grec', 500, 'g'), ('yaourts nature', 500, 'g'), ('fromage blanc', 500, 'g'),
    ('skyr', 450, 'g'), ('parmesan', 200, 'g'), ('pecorino', 200, 'g'), ('feta', 200, 'g'), ('emmental', 200, 'g'),
    ('cheddar', 200, 'g'), ('ricotta', 250, 'g'), ('mozzarella', 125, 'g'), ('halloumi', 250, 'g'),
    ('tofu', 200, 'g'), ('tofu fume', 200, 'g'), ('cottage cheese', 200, 'g'),
    -- meat and fish
    ('lardons', 200, 'g'), ('blanc de poulet', 300, 'g'), ('boeuf hache', 500, 'g'),
    ('pave de saumon', 2, 'piece'), ('dos de cabillaud', 2, 'piece'),
    -- frozen, bakery
    ('petits pois surgeles', 1, 'kg'), ('tortillas', 8, 'piece')
  )
  update public.products p
  set pack_qty = k.qty, pack_unit = k.unit
  from known k
  where p.household_id is null and p.search_key = k.key and p.pack_qty is null;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke execute on function public.apply_pack_sizes() from public, anon, authenticated;

select public.apply_pack_sizes();
