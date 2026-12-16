-- Prices: what groceries typically cost, by market.
--
-- A market is where prices are the same enough to share one figure: a country
-- to start with (France), inside a region (how the kitchen measures). Prices
-- come from Open Prices (Open Food Facts' crowdsourced prices, ODbL: the app
-- credits it wherever a price shows): scripts/prices/open_prices.py, as the
-- prices_import login (section 3), takes the
-- last 12 months of a market's prices, leaves out promotions, brings each to a
-- price per kg, litre or piece, and writes the median here. The app shows a
-- range around it (logic/prices.ts, ±10 %), never one exact figure.
--
-- 1. markets, and the household's market (from its time zone; null: no
--    prices, and the app shows none).
-- 2. products.price_category / price_unit: which Open Food Facts category a
--    product's prices are read from, and what it's priced by.
-- 3. product_prices: one row per product and market.
-- 4. apply_price_categories(): the categories of the shared catalogue.

-- ---------------------------------------------------------------------------
-- 1. Markets
-- ---------------------------------------------------------------------------

create table if not exists public.markets (
  code text primary key check (code ~ '^[a-z]{2}$'),
  region text not null references public.regions (code) on update cascade,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  -- The country in Open Prices (location_osm_address_country_code).
  country_code text not null check (country_code ~ '^[A-Z]{2}$'),
  name_en text not null,
  name_fr text not null,
  -- Whether the import reads this market's prices (scripts/prices/open_prices.py).
  import_prices boolean not null default false,
  position int not null
);
alter table public.markets enable row level security;
drop policy if exists markets_read on public.markets;
create policy markets_read on public.markets for select using (true);
grant select on public.markets to anon, authenticated;

-- The US is a market with no prices yet: Open Prices has too few there to
-- trust (docs/PRICES.md), so they aren't imported and the app shows none.
insert into public.markets (code, region, currency, country_code, name_en, name_fr, import_prices, position) values
  ('fr', 'eu', 'EUR', 'FR', 'France', 'France', true, 1),
  ('us', 'us', 'USD', 'US', 'United States', 'États-Unis', false, 2)
on conflict (code) do update set region = excluded.region, currency = excluded.currency,
  country_code = excluded.country_code, name_en = excluded.name_en, name_fr = excluded.name_fr,
  import_prices = excluded.import_prices, position = excluded.position;

-- A household's market from its time zone, like its region: France's zones
-- (with its overseas departments' prices being their own, they get none), the
-- US's. Any other: none.
create or replace function public.market_of_timezone(p_timezone text)
returns text
language sql immutable set search_path = ''
as $$
  select case
    when p_timezone = 'Europe/Paris' then 'fr'
    when public.region_of_timezone(p_timezone) = 'us' then 'us'
    else null end
$$;

alter table public.households
  add column if not exists market text references public.markets (code) on update cascade on delete set null;
grant update (market) on public.households to authenticated;

-- Households made before markets: from their time zone, when it's their region's.
update public.households h set market = m.code
from public.markets m
where h.market is null and m.code = public.market_of_timezone(h.timezone) and m.region = h.region;

-- A new household: from its time zone, unless its region says otherwise
-- (a US household in Paris has no French prices).
create or replace function public.set_household_market()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.market is null then
    select m.code into new.market from public.markets m
    where m.code = public.market_of_timezone(new.timezone) and m.region = new.region;
  end if;
  return new;
end;
$$;
revoke execute on function public.set_household_market() from public, anon, authenticated;
drop trigger if exists households_market on public.households;
create trigger households_market before insert on public.households
  for each row execute function public.set_household_market();

-- ---------------------------------------------------------------------------
-- 2. What a product is priced by
-- ---------------------------------------------------------------------------

-- price_category: an Open Food Facts category ("en:carrots"), read from both
-- loose prices (category prices, per kg or per piece) and packaged ones
-- (barcodes in that category, by their pack's size). price_unit: what the
-- product's price is per.
alter table public.products add column if not exists price_category text
  check (price_category is null or price_category ~ '^[a-z]{2}:[a-z0-9-]+$');
alter table public.products add column if not exists price_unit text
  check (price_unit is null or price_unit in ('kg', 'l', 'piece'));
alter table public.products drop constraint if exists products_price_pair;
alter table public.products add constraint products_price_pair
  check ((price_category is null) = (price_unit is null));

-- ---------------------------------------------------------------------------
-- 3. Prices
-- ---------------------------------------------------------------------------

create table if not exists public.product_prices (
  product_id uuid not null references public.products (id) on update cascade on delete cascade,
  market text not null references public.markets (code) on update cascade on delete cascade,
  -- The median price per kg, litre or piece, in the market's currency.
  unit text not null check (unit in ('kg', 'l', 'piece')),
  median numeric(10, 4) not null check (median > 0),
  -- The size it's most often sold in, in the same unit (0.2 kg): what a list
  -- line's cost is rounded up to. Null: bought loose, not rounded.
  pack_size numeric(10, 4) check (pack_size is null or pack_size > 0),
  -- How many prices the median is of, and when they were seen.
  sample_size int not null check (sample_size > 0),
  observed_from date not null,
  observed_to date not null check (observed_to >= observed_from),
  -- 'manual': set by hand, never overwritten by the import.
  source text not null check (source in ('open_prices', 'manual')),
  computed_at timestamptz not null default now(),
  primary key (product_id, market)
);
create index if not exists product_prices_market on public.product_prices (market);

alter table public.product_prices enable row level security;
drop policy if exists product_prices_select on public.product_prices;
create policy product_prices_select on public.product_prices for select to authenticated using (true);
drop policy if exists product_prices_write on public.product_prices;
create policy product_prices_write on public.product_prices for all to authenticated
  using ((select public.is_catalog_admin())) with check ((select public.is_catalog_admin()));
grant select, insert, update, delete on public.product_prices to authenticated;
revoke all on public.product_prices from anon;

-- The weekly import's own login: it reads the markets and the shared
-- products' categories and writes prices, nothing else. Made without a login
-- here (no password in the repo); on the project, once:
--   alter role prices_import with login password '…';
-- and its connection string goes in the PRICES_DATABASE_URL secret (docs/PRICES.md).
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'prices_import') then
    create role prices_import nologin;
  end if;
end;
$$;
grant usage on schema public to prices_import;
grant select on public.markets to prices_import;
grant select (id, household_id, price_category, price_unit, default_aisle) on public.products to prices_import;
grant select, insert, update on public.product_prices to prices_import;
drop policy if exists products_prices_import on public.products;
create policy products_prices_import on public.products for select to prices_import
  using (household_id is null);
drop policy if exists product_prices_import on public.product_prices;
create policy product_prices_import on public.product_prices for all to prices_import
  using (true) with check (true);

-- ---------------------------------------------------------------------------
-- 4. The shared catalogue's categories
-- ---------------------------------------------------------------------------

-- Which Open Food Facts category each shared product's prices are read from,
-- and what it's priced by: per piece where shops price it so (avocados,
-- lettuces, eggs), per litre for what's poured, else per kg. Products with
-- too few prices in Open Prices (most fresh herbs, many spices, some fish)
-- and stocks (priced as cubes, used as litres) have none. Matched by catalogue
-- ingredient, or by search key for the everyday products that aren't one.
-- Never overwrites a category someone set. Safe to re-run; seed.sql calls it
-- after loading the catalogue. Returns the products it set.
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
    ('bread', 'en:baguettes', 'piece'), ('breadcrumbs', 'en:bread-crumbs', 'kg'),
    ('broad beans', 'en:broad-beans', 'kg'), ('broccoli', 'en:broccoli', 'kg'),
    ('brussels sprouts', 'en:brussels-sprouts', 'kg'), ('buckwheat flour', 'en:buckwheat-flours', 'kg'),
    ('bulgur', 'en:bulgur', 'kg'), ('butter', 'en:butters', 'kg'), ('butter beans', 'en:butter-beans', 'kg'),
    ('butternut squash', 'en:butternut-squashes', 'kg'), ('cabbage', 'en:cabbages', 'piece'),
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
    ('parmesan', 'en:parmigiano-reggiano', 'kg'), ('parsley', 'en:parsley', 'piece'),
    ('parsnip', 'en:parsnip', 'kg'), ('passata', 'en:tomato-purees', 'kg'), ('pasta', 'en:pastas', 'kg'),
    ('peach', 'en:peaches', 'kg'), ('peanut butter', 'en:peanut-butters', 'kg'), ('peanuts', 'en:peanuts', 'kg'),
    ('pear', 'en:pears', 'kg'), ('pecorino', 'en:pecorino', 'kg'), ('pesto', 'en:pestos', 'kg'),
    ('pine nuts', 'en:pine-nuts', 'kg'), ('pineapple', 'en:pineapples', 'piece'),
    ('pistachios', 'en:pistachios', 'kg'), ('pita', 'en:pitas', 'kg'), ('pizza dough', 'en:pizza-dough', 'kg'),
    ('plain yogurt', 'en:plain-yogurts', 'kg'), ('polenta', 'en:corn-semolinas-for-polenta', 'kg'),
    ('pork belly', 'en:pork-belly', 'kg'), ('pork chop', 'en:pork', 'kg'), ('pork shoulder', 'en:pork', 'kg'),
    ('pork tenderloin', 'en:pork', 'kg'), ('potato', 'en:potatoes', 'kg'), ('prawns', 'en:prawns', 'kg'),
    ('prosciutto', 'en:raw-cured-ham', 'kg'), ('prunes', 'en:dried-prunes', 'kg'),
    ('puff pastry', 'en:puff-pastry-sheets', 'kg'), ('pumpkin', 'en:pumpkins', 'kg'),
    ('quinoa', 'en:quinoa', 'kg'), ('rabbit', 'en:rabbit-meat', 'kg'), ('radish', 'en:radishes', 'piece'),
    ('raisins', 'en:raisins', 'kg'), ('ras el hanout', 'en:ras-el-hanout', 'kg'),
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
    ('soy sauce', 'en:soy-sauces', 'l'), ('spinach', 'en:spinachs', 'kg'),
    ('spring onion', 'en:scallions', 'piece'), ('squid', 'en:squid', 'kg'),
    ('sriracha', 'en:sriracha-sauces', 'l'), ('sugar', 'en:sugars', 'kg'),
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
select public.apply_price_categories();
