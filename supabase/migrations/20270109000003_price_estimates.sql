-- Prices: estimates where Open Prices has too little, and cabbage by the kg
-- (follows 20270109000002_price_units.sql).
--
-- 1. A third kind of price, 'estimate': a typical French supermarket price,
--    set by hand for ingredients many recipes use but Open Prices barely
--    covers (fresh herbs, spring onions, some fish and minced meats). The
--    import replaces one as soon as it has enough prices of its own; until
--    then the app uses it like any other. Editable in the back office.
-- 2. Cabbage by the kg: priced per head, but the catalogue has no weight for
--    a head, so no recipe amount converted.

alter table public.product_prices drop constraint if exists product_prices_source_check;
alter table public.product_prices add constraint product_prices_source_check
  check (source in ('open_prices', 'manual', 'estimate'));

update public.products set price_unit = 'kg'
where household_id is null and price_unit = 'piece' and ingredient = 'cabbage';
delete from public.product_prices pp using public.products p
where p.id = pp.product_id and p.ingredient = 'cabbage' and pp.unit = 'piece' and pp.source <> 'manual';

-- France's estimates. A herb's pack is a bunch (30 to 50 g). Refreshes the
-- estimates (their date too: a price is used for a year after it); never
-- touches a price from the import or one set by hand. Safe to re-run;
-- seed.sql calls it after loading the catalogue. Returns the rows written.
create or replace function public.apply_price_estimates()
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_count int;
begin
  with v (ingredient, unit, median, pack_size) as (values
    ('parsley', 'kg', 24, 0.05),
    ('fresh coriander', 'kg', 30, 0.03),
    ('fresh mint', 'kg', 30, 0.03),
    ('dill', 'kg', 30, 0.03),
    ('fresh basil', 'kg', 40, 0.03),
    ('chives', 'kg', 40, 0.03),
    ('tarragon', 'kg', 40, 0.03),
    ('thai basil', 'kg', 40, 0.03),
    ('spring onion', 'kg', 10, 0.15),
    ('lemongrass', 'kg', 12, null),
    ('celery', 'kg', 3.5, null),
    ('fennel', 'kg', 3.5, null),
    ('bean sprouts', 'kg', 6, 0.2),
    ('bok choy', 'kg', 4, null),
    ('kale', 'kg', 6, 0.2),
    ('snow peas', 'kg', 12, 0.2),
    ('broad beans', 'kg', 6, null),
    ('hake', 'kg', 16, null),
    ('sea bass', 'kg', 18, null),
    ('sea bream', 'kg', 18, null),
    ('tuna steak', 'kg', 30, null),
    ('ground turkey', 'kg', 13, 0.35),
    ('ground chicken', 'kg', 13, 0.35),
    ('ground pork', 'kg', 10, 0.5),
    ('paneer', 'kg', 20, 0.2),
    ('soba noodles', 'kg', 12, 0.25),
    ('panko', 'kg', 10, 0.2),
    ('sherry', 'l', 12, 0.75),
    ('chilli oil', 'l', 25, 0.2)
  )
  insert into public.product_prices
    (product_id, market, unit, median, pack_size, sample_size, observed_from, observed_to, source)
  select p.id, 'fr', v.unit, v.median, v.pack_size, 1, current_date, current_date, 'estimate'
  from v join public.products p on p.household_id is null and p.ingredient = v.ingredient
  on conflict (product_id, market) do update set
    unit = excluded.unit, median = excluded.median, pack_size = excluded.pack_size,
    observed_from = excluded.observed_from, observed_to = excluded.observed_to, computed_at = now()
  where public.product_prices.source = 'estimate';
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke execute on function public.apply_price_estimates() from public, anon, authenticated;
select public.apply_price_estimates();

-- The categories again, cabbage by the kg, for a new database.
create or replace function public.apply_price_categories()
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_count int;
  v_more int;
begin
  with v (ingredient, category, unit) as (values
    ('almonds', 'en:almonds', 'kg'), ('anchovies', 'en:anchovy-fillets', 'kg'),
    ('andouille sausage', 'en:smoked-sausages', 'kg'), ('apple', 'en:apples', 'kg'),
    ('artichoke', 'en:artichokes', 'piece'), ('arugula', 'en:rocket', 'kg'), ('asparagus', 'en:asparagus', 'kg'),
    ('avocado', 'en:avocados', 'piece'), ('bacon', 'en:bacon', 'kg'),
    ('baking powder', 'en:baking-powder-or-raising-agent', 'kg'), ('baking soda', 'en:bicarbonates-of-soda', 'kg'),
    ('balsamic vinegar', 'en:balsamic-vinegars', 'l'), ('barbecue sauce', 'en:barbecue-sauces', 'kg'),
    ('barley', 'en:barley', 'kg'), ('bean sprouts', 'en:sprouted-mung-beans', 'kg'),
    ('beef steak', 'en:beef-steaks', 'kg'), ('beef stew meat', 'en:beef', 'kg'), ('beer', 'en:beers', 'l'),
    ('beetroot', 'en:beetroot', 'kg'), ('bell pepper', 'en:sweet-peppers', 'kg'),
    ('black beans', 'en:black-beans', 'kg'), ('black pepper', 'en:black-peppers', 'kg'),
    ('black-eyed beans', 'en:black-eyed-peas', 'kg'), ('blue cheese', 'en:blue-veined-cheeses', 'kg'),
    ('bok choy', 'en:bok-choy', 'kg'), ('bouquet garni', 'en:bouquet-garni', 'kg'),
    ('bread', 'en:baguettes', 'kg'), ('breadcrumbs', 'en:bread-crumbs', 'kg'),
    ('broad beans', 'en:broad-beans', 'kg'), ('broccoli', 'en:broccoli', 'kg'),
    ('brussels sprouts', 'en:brussels-sprouts', 'kg'), ('buckwheat flour', 'en:buckwheat-flours', 'kg'),
    ('bulgur', 'en:bulgur', 'kg'), ('butter', 'en:butters', 'kg'), ('butter beans', 'en:butter-beans', 'kg'),
    ('butternut squash', 'en:butternut-squashes', 'kg'), ('cabbage', 'en:cabbages', 'kg'),
    ('canned tomatoes', 'en:canned-tomatoes', 'kg'), ('capers', 'en:pickled-capers', 'kg'),
    ('caraway seeds', 'en:caraway-seeds', 'kg'), ('cardamom', 'en:cardamom', 'kg'), ('carrot', 'en:carrots', 'kg'),
    ('cashews', 'en:cashew-nuts', 'kg'), ('cauliflower', 'en:cauliflowers', 'piece'),
    ('celeriac', 'en:celeriac', 'piece'), ('celery', 'en:celery', 'kg'), ('cheddar', 'en:cheddar-cheese', 'kg'),
    ('cherry tomatoes', 'en:cherry-tomatoes', 'kg'), ('chestnuts', 'en:chestnuts', 'kg'),
    ('chicken', 'en:whole-chickens', 'kg'), ('chicken breast', 'en:chicken-breasts', 'kg'),
    ('chicken drumsticks', 'en:chicken-drumsticks', 'kg'), ('chicken thigh', 'en:chicken-thighs', 'kg'),
    ('chicken wings', 'en:chicken-wings', 'kg'), ('chickpeas', 'en:chickpeas', 'kg'),
    ('chili flakes', 'fr:piments-d-espelette', 'kg'), ('chili powder', 'en:chili-powders', 'kg'),
    ('chives', 'en:chives', 'kg'), ('chorizo', 'en:chorizos', 'kg'), ('cider', 'en:ciders', 'l'),
    ('cinnamon', 'en:cinnamon', 'kg'), ('cloves', 'en:cloves', 'kg'), ('coconut milk', 'en:coconut-milks', 'l'),
    ('coconut oil', 'en:coconut-oils', 'l'), ('cod fillet', 'en:cod-fillets', 'kg'),
    ('coriander seeds', 'en:coriander-seeds', 'kg'), ('corn', 'en:canned-corn', 'kg'),
    ('cornstarch', 'en:corn-starch', 'kg'), ('cottage cheese', 'en:cottage-cheeses', 'kg'),
    ('couscous', 'en:durum-wheat-semolinas-for-couscous', 'kg'), ('cream', 'en:creams', 'l'),
    ('cream cheese', 'en:cream-cheeses', 'kg'), ('crème fraîche', 'en:cremes-fraiches', 'l'),
    ('cucumber', 'en:cucumbers', 'piece'), ('cumin', 'en:cumin', 'kg'), ('curry paste', 'en:curry-pastes', 'kg'),
    ('curry powder', 'en:curry-powders', 'kg'), ('daikon', 'en:daikon-radishes', 'kg'),
    ('dark soy sauce', 'en:soy-sauces', 'l'), ('desiccated coconut', 'en:grated-coconut', 'kg'),
    ('dijon mustard', 'en:dijon-mustards', 'kg'), ('dill', 'en:dill', 'kg'),
    ('dried apricots', 'en:dried-apricots', 'kg'), ('dried chickpeas', 'en:dried-chickpeas', 'kg'),
    ('dried mint', 'en:dried-mint', 'kg'), ('dried oregano', 'en:oregano', 'kg'),
    ('dried porcini', 'en:dried-porcini-mushrooms', 'kg'), ('dry yeast', 'en:baker-s-yeast', 'kg'),
    ('edamame', 'en:edamame', 'kg'), ('eggplant', 'en:aubergines', 'kg'), ('eggs', 'en:eggs', 'piece'),
    ('emmental', 'en:emmentaler', 'kg'), ('endive', 'en:endives', 'kg'), ('farro', 'en:spelts', 'kg'),
    ('fennel', 'en:fennel', 'kg'), ('fennel seeds', 'en:fennel-seeds', 'kg'), ('feta', 'en:feta', 'kg'),
    ('fish sauce', 'en:nuoc-mam-sauce', 'l'), ('flour', 'en:flours', 'kg'), ('fresh basil', 'en:basils', 'kg'),
    ('fresh chilli', 'en:chili-peppers', 'kg'), ('fresh coriander', 'en:coriander-leaves', 'kg'),
    ('fresh mint', 'en:mint', 'kg'), ('fromage blanc', 'fr:fromages-blancs-natures', 'kg'),
    ('frozen fries', 'en:frozen-fried-potatoes', 'kg'), ('frozen peas', 'en:frozen-green-peas', 'kg'),
    ('garam masala', 'en:garam-masalas', 'kg'), ('garlic', 'en:garlics', 'kg'),
    ('gherkins', 'en:pickled-gherkins', 'kg'), ('ginger', 'en:ginger', 'kg'),
    ('glass noodles', 'en:rice-vermicelli', 'kg'), ('gnocchi', 'en:gnocchi', 'kg'),
    ('goat cheese', 'en:goat-cheeses', 'kg'), ('gram flour', 'en:chickpea-flours', 'kg'),
    ('greek yogurt', 'en:greek-style-yogurts', 'kg'), ('green beans', 'en:green-beans', 'kg'),
    ('green lentils', 'en:green-lentils', 'kg'), ('ground beef', 'en:ground-beef-steaks', 'kg'),
    ('ground coriander', 'en:ground-coriander-leaves', 'kg'), ('ground ginger', 'en:ginger-powder', 'kg'),
    ('hake', 'en:hake', 'kg'), ('halloumi', 'en:halloumi', 'kg'), ('ham', 'en:hams', 'kg'),
    ('harissa', 'en:harissa-sauces', 'kg'), ('herbes de provence', 'en:herbes-de-provence', 'kg'),
    ('hoisin sauce', 'en:hoisin-sauces', 'kg'), ('honey', 'en:honeys', 'kg'),
    ('horseradish', 'en:grated-horseradish', 'kg'), ('hot sauce', 'en:hot-sauces', 'l'),
    ('ketchup', 'en:ketchup', 'kg'), ('kidney beans', 'en:canned-red-kidney-beans', 'kg'),
    ('kielbasa', 'en:smoked-sausages', 'kg'), ('kimchi', 'en:kimchi', 'kg'), ('lamb', 'en:lamb-meat', 'kg'),
    ('leek', 'en:leeks', 'kg'), ('lemon', 'en:lemons', 'kg'), ('lettuce', 'en:lettuces', 'piece'),
    ('light coconut milk', 'en:coconut-milks', 'l'), ('lime', 'en:limes', 'piece'),
    ('mackerel', 'en:mackerels', 'kg'), ('maple syrup', 'en:maple-syrups', 'kg'),
    ('marsala', 'en:fortified-wines', 'l'), ('mayonnaise', 'en:mayonnaises', 'kg'),
    ('merguez', 'en:merguez', 'kg'), ('milk', 'en:semi-skimmed-milks', 'l'), ('miso paste', 'en:misos', 'kg'),
    ('moong dal', 'en:mung-beans', 'kg'), ('mozzarella', 'en:mozzarella', 'kg'),
    ('mushrooms', 'en:mushrooms', 'kg'), ('mussels', 'en:mussels', 'kg'), ('mustard', 'en:mustards', 'kg'),
    ('mustard seeds', 'en:mustard-seeds', 'kg'), ('noodles', 'en:noodles', 'kg'),
    ('nori', 'en:nori-seaweeds', 'kg'), ('nutmeg', 'en:nutmeg', 'kg'), ('octopus', 'en:common-octopus', 'kg'),
    ('olive oil', 'en:olive-oils', 'l'), ('olives', 'en:olives', 'kg'), ('onion', 'en:onions', 'kg'),
    ('orange', 'en:oranges', 'kg'), ('oyster sauce', 'en:oyster-sauces', 'l'), ('paprika', 'en:paprika', 'kg'),
    ('parmesan', 'en:parmigiano-reggiano', 'kg'), ('parsley', 'en:parsley', 'kg'), ('parsnip', 'en:parsnip', 'kg'),
    ('passata', 'en:tomato-purees', 'kg'), ('pasta', 'en:pastas', 'kg'), ('peach', 'en:peaches', 'kg'),
    ('peanut butter', 'en:peanut-butters', 'kg'), ('peanuts', 'en:peanuts', 'kg'), ('pear', 'en:pears', 'kg'),
    ('pecorino', 'en:pecorino', 'kg'), ('pesto', 'en:pestos', 'kg'), ('pine nuts', 'en:pine-nuts', 'kg'),
    ('pineapple', 'en:pineapples', 'piece'), ('pistachios', 'en:pistachios', 'kg'), ('pita', 'en:pitas', 'kg'),
    ('pizza dough', 'en:pizza-dough', 'kg'), ('plain yogurt', 'en:plain-yogurts', 'kg'),
    ('polenta', 'en:corn-semolinas-for-polenta', 'kg'), ('pork belly', 'en:pork-belly', 'kg'),
    ('pork chop', 'en:pork', 'kg'), ('pork shoulder', 'en:pork', 'kg'), ('pork tenderloin', 'en:pork', 'kg'),
    ('potato', 'en:potatoes', 'kg'), ('prawns', 'en:prawns', 'kg'), ('prosciutto', 'en:raw-cured-ham', 'kg'),
    ('prunes', 'en:dried-prunes', 'kg'), ('puff pastry', 'en:puff-pastry-sheets', 'kg'),
    ('pumpkin', 'en:pumpkins', 'kg'), ('quinoa', 'en:quinoa', 'kg'), ('rabbit', 'en:rabbit-meat', 'kg'),
    ('radish', 'en:radishes', 'kg'), ('raisins', 'en:raisins', 'kg'), ('ras el hanout', 'en:ras-el-hanout', 'kg'),
    ('reblochon', 'en:reblochon', 'kg'), ('red lentils', 'en:red-lentils', 'kg'),
    ('red wine', 'en:red-wines', 'l'), ('rice', 'en:rices', 'kg'), ('rice paper', 'en:rice-paper', 'kg'),
    ('rice vinegar', 'en:rice-vinegars', 'l'), ('rice wine', 'en:rice-wines', 'l'),
    ('ricotta', 'en:ricotta', 'kg'), ('rosemary', 'en:rosemary', 'kg'), ('saffron', 'en:saffron', 'kg'),
    ('sage', 'en:sage', 'kg'), ('salmon fillet', 'en:salmon-fillets', 'kg'), ('salt', 'en:salts', 'kg'),
    ('salt cod', 'en:cods', 'kg'), ('sardines', 'en:sardines', 'kg'), ('sauerkraut', 'en:sauerkrauts', 'kg'),
    ('sausage', 'en:sausages', 'kg'), ('seitan', 'en:seitan', 'kg'), ('sesame oil', 'en:sesame-oils', 'l'),
    ('sesame seeds', 'en:sesame', 'kg'), ('shallot', 'en:shallots', 'kg'), ('skyr', 'en:skyrs', 'kg'),
    ('smoked haddock', 'en:haddock', 'kg'), ('smoked mackerel', 'en:smoked-mackerels', 'kg'),
    ('smoked salmon', 'en:smoked-salmons', 'kg'), ('smoked tofu', 'en:smoked-tofu', 'kg'),
    ('soy milk', 'en:unsweetened-plain-soy-based-drinks', 'l'), ('soy mince', 'en:meat-analogues', 'kg'),
    ('soy sauce', 'en:soy-sauces', 'l'), ('spinach', 'en:spinachs', 'kg'), ('spring onion', 'en:scallions', 'kg'),
    ('squid', 'en:squid', 'kg'), ('sriracha', 'en:sriracha-sauces', 'l'), ('sugar', 'en:sugars', 'kg'),
    ('sweet chilli sauce', 'en:sweet-chili-sauces', 'l'), ('sweet potato', 'en:sweet-potatoes', 'kg'),
    ('tahini', 'en:tahini', 'kg'), ('tarragon', 'en:tarragon', 'kg'), ('tempeh', 'en:tempeh', 'kg'),
    ('thyme', 'en:thyme', 'kg'), ('tofu', 'en:plain-tofu', 'kg'), ('tomato', 'en:tomatoes', 'kg'),
    ('tomato paste', 'en:tomato-pastes', 'kg'), ('tortillas', 'en:tortillas', 'kg'), ('trout', 'en:trouts', 'kg'),
    ('tuna', 'en:tunas', 'kg'), ('turkey breast', 'en:turkey-breasts', 'kg'),
    ('turkey thigh', 'en:turkey-thighs', 'kg'), ('turmeric', 'en:turmeric', 'kg'), ('turnip', 'en:turnip', 'kg'),
    ('udon noodles', 'en:udon', 'kg'), ('veal', 'en:veal-meat', 'kg'), ('vegetable oil', 'en:vegetable-oils', 'l'),
    ('vinegar', 'en:vinegars', 'l'), ('walnuts', 'en:walnuts', 'kg'), ('white beans', 'en:white-beans', 'kg'),
    ('white pepper', 'en:white-peppers', 'kg'), ('white wine', 'en:white-wines', 'l'),
    ('whole chicken', 'en:whole-chickens', 'kg'), ('worcestershire sauce', 'en:worcestershire-sauces', 'l'),
    ('zucchini', 'en:zucchini', 'kg')
  )
  update public.products p set price_category = v.category, price_unit = v.unit
  from v
  where p.household_id is null and p.ingredient = v.ingredient and p.price_category is null;
  get diagnostics v_count = row_count;
  with v (search_key, category, unit) as (values
    ('abricots', 'en:apricots', 'kg'), ('bananes', 'en:bananas', 'kg'), ('biscuits', 'en:biscuits', 'kg'),
    ('cafe', 'en:coffees', 'kg'), ('cafe decafeine', 'en:decaffeinated-coffees', 'kg'),
    ('cereales', 'en:breakfast-cereals', 'kg'), ('chocolat', 'en:chocolates', 'kg'),
    ('clementines', 'en:clementines', 'kg'), ('compotes', 'en:compotes', 'kg'), ('comte', 'en:comte', 'kg'),
    ('confiture', 'en:jams', 'kg'), ('crevettes decortiquees', 'en:shrimps', 'kg'),
    ('croissants', 'en:croissants', 'piece'), ('eau', 'en:waters', 'l'),
    ('eau gazeuse', 'en:carbonated-waters', 'l'), ('escalopes de poulet', 'en:chicken-cutlets', 'kg'),
    ('fraises', 'en:strawberries', 'kg'), ('framboises', 'en:raspberries', 'kg'),
    ('fromage rape', 'en:grated-cheese', 'kg'), ('glace', 'en:ice-creams', 'kg'),
    ('grissini', 'en:breadsticks', 'kg'), ('jus d orange', 'en:orange-juices', 'l'),
    ('kiwis', 'en:kiwifruits', 'kg'), ('lait d avoine', 'en:oat-based-drinks', 'l'),
    ('mache', 'en:corn-salad', 'kg'), ('mangue', 'en:mangoes', 'piece'), ('melon', 'en:melons', 'piece'),
    ('myrtilles', 'en:blueberries', 'kg'), ('pain de mie', 'en:sliced-breads', 'kg'),
    ('pamplemousse', 'en:grapefruits', 'kg'), ('peches', 'en:peaches', 'kg'),
    ('pois casses', 'en:dried-split-peas', 'kg'), ('raisin', 'en:grapes', 'kg'),
    ('skyr de brebis', 'en:skyrs', 'kg'), ('soupe', 'en:soups', 'l'), ('the', 'en:teas', 'kg'),
    ('tisane', 'en:herbal-teas', 'kg')
  )
  update public.products p set price_category = v.category, price_unit = v.unit
  from v
  where p.household_id is null and p.ingredient is null and p.search_key = v.search_key and p.price_category is null;
  get diagnostics v_more = row_count;
  return v_count + v_more;
end;
$$;
revoke execute on function public.apply_price_categories() from public, anon, authenticated;
