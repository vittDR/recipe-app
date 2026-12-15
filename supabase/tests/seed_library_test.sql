-- Checks the seed recipe library (seed_library.sql) loaded cleanly.
\set ON_ERROR_STOP on

create or replace function pg_temp.check(p_ok boolean, p_msg text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAILED: %', p_msg; end if;
  raise notice 'ok - %', p_msg;
end $$;

create temp view lib as select * from recipes where household_id is null;

select pg_temp.check((select count(*) = 1339 from lib), '1339 seed recipes loaded');
select pg_temp.check(not exists (select 1 from lib where source_url is not null or not ai_generated_recipe or collection <> 'original'),
                     'every seed recipe is one of ours: no source link, none taken from a recipe site');
select pg_temp.check(not exists (
  select 1 from recipe_ingredients i join lib r on r.id = i.recipe_id
  where not exists (select 1 from ingredient_catalog c where c.name = i.name)), 'every ingredient is in the catalogue');
select pg_temp.check(not exists (
  select 1 from recipe_ingredients i join lib r on r.id = i.recipe_id
  join ingredient_catalog c on c.name = i.name
  where i.aisle <> c.default_aisle or i.is_staple <> c.is_staple), 'aisle and staple flag come from the catalogue');
select pg_temp.check(not exists (select 1 from lib where kcal_per_serving is null or protein_g_per_serving is null),
                     'every recipe has estimated macros');
select pg_temp.check(not exists (select 1 from recipes where household_id is null and (image_path is null or image_path !~ '^seed/[a-z0-9-]+\.[0-9a-f]{10}\.webp$')),
                     'every seed recipe has a photo in the photo bucket (seed/<name>.<hash>.webp)');
select pg_temp.check(not exists (select 1 from lib where difficulty is null or equipment is null),
                     'every recipe has a difficulty and equipment');
select pg_temp.check((select count(*) > 0 from ingredient_catalog where exotic)
                     and not (select exotic from ingredient_catalog where name = 'soy sauce'), 'exotic ingredients are flagged');

-- Diet class is worked out from the ingredients: vegetarian-tagged recipes have no meat or fish.
select pg_temp.check(not exists (
  select 1 from lib r where 'vegetarian' = any (r.tags) and exists (
    select 1 from recipe_ingredients i join ingredient_catalog c on c.name = i.name
    where i.recipe_id = r.id and c.diet_class <> 'veg')), 'vegetarian recipes have no meat or fish');

-- The old placeholder starters (seed recipes with no source) are removed by their migration.
-- It ran before the seed library had recipes without a source, so it takes ours too here:
-- loading seed_library.sql again brings them back.
insert into recipes (title, source_type) values ('Placeholder starter', 'seed');
\i migrations/20261028000002_remove_starter_recipes.sql
select pg_temp.check(not exists (select 1 from recipes where household_id is null and title = 'Placeholder starter'),
                     'placeholder starter recipes are gone');
\i seed_library.sql
select pg_temp.check((select count(*) = 1339 from lib), 'reloading seed_library.sql brings our recipes back');

-- Seed recipes and lines have the fixed ids from recipes.json.
select pg_temp.check((select id = 'd31d3553-44c2-493a-ae47-a5ef771dfc03' from recipes
                      where household_id is null and title = 'Chana masala'), 'seed recipes have their fixed id');
select pg_temp.check((select i.id = '3678a13d-9045-42b7-8169-e48c42922475' from recipe_ingredients i join recipes r on r.id = i.recipe_id
                      where r.title = 'Chana masala' and r.household_id is null and i.position = 0), 'seed lines have their fixed id');

-- A seed recipe loaded earlier follows recipes.json when it's loaded again: its title,
-- times and lines (one changed, one gone, one extra), but not a household's copy of it.
create temp table before_lines as
  select i.id, i.quantity, i.raw_text from recipe_ingredients i join recipes r on r.id = i.recipe_id
  where r.id = 'd31d3553-44c2-493a-ae47-a5ef771dfc03';
update recipes set title = 'Old title', cook_min = 999 where id = 'd31d3553-44c2-493a-ae47-a5ef771dfc03';
update recipe_ingredients set quantity = 1, raw_text = 'old line' where id = '3678a13d-9045-42b7-8169-e48c42922475';
insert into recipe_ingredients (recipe_id, position, name, aisle, raw_text)
  values ('d31d3553-44c2-493a-ae47-a5ef771dfc03', 99, 'salt', 'spices', 'a line recipes.json no longer has');
delete from recipe_ingredients where recipe_id = 'd31d3553-44c2-493a-ae47-a5ef771dfc03' and position = 1;

-- Loading it again adds nothing.
\i seed_library.sql
select pg_temp.check((select count(*) = 1339 from lib), 're-running seed_library.sql adds no duplicates');
select pg_temp.check((select title = 'Chana masala' and cook_min = 25 from recipes
                      where id = 'd31d3553-44c2-493a-ae47-a5ef771dfc03'), 'a seed recipe takes its title and times from recipes.json again');
select pg_temp.check((select count(*) = 0 from (
                        select id, quantity, raw_text from recipe_ingredients where recipe_id = 'd31d3553-44c2-493a-ae47-a5ef771dfc03'
                        except select * from before_lines) x)
                     and (select count(*) from recipe_ingredients where recipe_id = 'd31d3553-44c2-493a-ae47-a5ef771dfc03')
                         = (select count(*) from before_lines),
                     'its lines are as in recipes.json again: changed, gone and extra lines put right');

select pg_temp.check((select count(*) filter (where collection = 'original') = 1339
                             and count(*) filter (where collection = 'web') = 0
                      from recipes where household_id is null), 'seed collections: 1339 originals, none taken from sites');

-- Every seed recipe is in English, French and Italian: its own language plus two translations, step for step.
select pg_temp.check(not exists (
  select 1 from recipes r, unnest(array['en', 'fr', 'it']) l
  where r.household_id is null and l <> r.language
    and (coalesce(r.translations -> l ->> 'title', '') = ''
         or jsonb_array_length(coalesce(r.translations -> l -> 'steps', '[]')) <> jsonb_array_length(r.steps))),
  'seed recipes are translated into the other two languages');
select pg_temp.check(not exists (select 1 from recipes where household_id is null and translations ? language),
                     'no translation into a recipe''s own language');

-- AI-generated seed recipes have no source link: they're known by language and title.
create temp view ai as select * from recipes where household_id is null and ai_generated_recipe;
select pg_temp.check((select count(*) = 1339 and count(source_url) = 0 from ai), '1339 AI-generated seed recipes, without a source link');
\i seed_library.sql
select pg_temp.check((select count(*) = 1339 from ai), 're-running seed_library.sql adds no duplicate AI recipes');
select pg_temp.check(not exists (
  select 1 from recipe_ingredients i join ai r on r.id = i.recipe_id
  where not exists (select 1 from ingredient_catalog c where c.name = i.name)), 'AI recipe ingredients are in the catalogue');
select pg_temp.check((select bool_and(i.optional) and count(*) = 2 from recipe_ingredients i join ai r on r.id = i.recipe_id
                      where r.title = 'Chana masala' and i.name in ('fresh coriander', 'chili flakes')),
                     'optional lines are loaded');
select pg_temp.check((select count(*) = 0 from recipe_ingredients i join ai r on r.id = i.recipe_id
                      where r.title = 'Shakshuka with feta' and i.name = 'feta' and i.optional),
                     'lines are required unless marked optional');

-- Italian names are matched; the language check rejects anything else.
select pg_temp.check((select name from ingredient_catalog where name_it = 'vino bianco') = 'white wine', 'Italian catalogue names');
do $$ begin
  insert into recipes (title, source_type, language) values ('x', 'typed', 'de');
  raise exception 'should have failed';
exception when foreign_key_violation then null; -- languages are the locales table
end $$;

-- A household's copy of a seed recipe keeps the new fields.
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000d1', 'd@example.com');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d1', false);
set role authenticated;
select create_household('Seed test', 'Europe/Paris');
select pg_temp.check((select count(*) = 1339 and bool_and(collection = 'original') from library_recipes where household_id is null),
                     'household browses our 1339 recipes');
select id as src from recipes where household_id is null and title = 'Chana masala' \gset
select copy_recipe(:'src') as cp \gset
select pg_temp.check((select r.source_name is not distinct from s.source_name and r.cuisine = 'indian' and r.language = 'en'
                      and r.servings = s.servings
                      from recipes r join recipes s on s.id = r.copied_from where r.id = :'cp'), 'copy keeps source name, cuisine, servings and language');
select pg_temp.check((select array_agg(c.raw_text order by c.position) = array_agg(s.raw_text order by s.position)
                      from recipe_ingredients c join recipe_ingredients s on s.position = c.position
                      join recipes r on r.id = c.recipe_id and s.recipe_id = r.copied_from where r.id = :'cp'),
                     'copy keeps each line''s text');
select pg_temp.check((select r.difficulty = s.difficulty and r.equipment = s.equipment and r.equipment is not null
                      from recipes r join recipes s on s.id = r.copied_from where r.id = :'cp'),
                     'copy keeps difficulty and equipment');
select pg_temp.check((select equipment is not null from library_recipes where id = :'cp'), 'library view has the new columns');
select pg_temp.check((select r.prep_min = s.prep_min and r.cook_min = s.cook_min and r.total_min = s.total_min and r.prep_min is not null
                      from recipes r join recipes s on s.id = r.copied_from where r.id = :'cp'),
                     'copy keeps prep, cook and total time');
select pg_temp.check((select r.components = s.components and jsonb_array_length(r.components) > 0
                      from recipes r join recipes s on s.id = r.copied_from where r.id = :'cp'),
                     'copy keeps the parts of the dish');
select pg_temp.check((select count(*) filter (where c.component is distinct from s.component) = 0 and count(c.component) > 0
                      from recipe_ingredients c join recipe_ingredients s on s.position = c.position
                      join recipes r on r.id = c.recipe_id and s.recipe_id = r.copied_from where r.id = :'cp'),
                     'copy keeps which part each line is in');
select pg_temp.check((select cook_min is not null from library_recipes where id = :'cp'), 'library view has prep and cook time');
select id as aisrc from library_recipes where title = 'Pasta e ceci (pasta & chickpea soup)' and ai_generated_recipe \gset
select copy_recipe(:'aisrc') as aicp \gset
select pg_temp.check((select ai_generated_recipe from library_recipes where id = :'aicp'), 'copy keeps the AI-generated flag');
select pg_temp.check((select c.translations = s.translations and c.translations <> '{}'
                      from recipes c join recipes s on s.id = c.copied_from where c.id = :'aicp'), 'copy keeps the translations');
select pg_temp.check((select collection = 'original' from library_recipes where id = :'aicp'),
                     'a copy stays in its seed recipe''s collection');
insert into recipes (household_id, title, source_type) values (my_household_id(), 'Typed one', 'typed'),
  (my_household_id(), 'From a link', 'web'), (my_household_id(), 'From a photo', 'photo');
select pg_temp.check((select array_agg(collection order by title) = '{our_import,our_import,our_recipe}'
                      from library_recipes where title in ('Typed one', 'From a link', 'From a photo')),
                     'household recipes: typed ones are ours, the rest are imports');
select pg_temp.check((select count(*) filter (where optional) = 2 from recipe_ingredients where recipe_id = :'aicp'),
                     'copy keeps optional lines');
reset role;

-- Seed recipes taken from recipe sites (the 'web' collection) are deleted by their migration;
-- a household's copy of one stays theirs.
insert into recipes (id, title, source_type, source_url) values
  ('00000000-0000-0000-0000-00000000ae01', 'From a recipe site', 'seed', 'https://example.com/recipe');
select pg_temp.check((select collection = 'web' from recipes where id = '00000000-0000-0000-0000-00000000ae01'), 'a sourced seed recipe is in the web collection');
insert into recipes (household_id, copied_from, title, source_type, source_url)
  select household_id, '00000000-0000-0000-0000-00000000ae01', 'Our copy', 'seed', 'https://example.com/recipe'
  from recipes where id = :'cp';
\i migrations/20270101000001_delete_site_recipes.sql
select pg_temp.check(not exists (select 1 from recipes where household_id is null and collection = 'web'), 'seed recipes taken from sites are gone');
select pg_temp.check((select copied_from is null from recipes where title = 'Our copy' and household_id is not null), 'a household''s copy of one stays');
select pg_temp.check((select count(*) = 1339 from recipes where household_id is null), 'our own seed recipes are kept');
delete from recipes where title = 'Our copy' and household_id is not null;

-- Seed recipes (and copies) loaded before these fields existed are filled in by re-running seed_library.sql.
update recipes set difficulty = null, equipment = null, prep_min = null, cook_min = null where id = :'cp' or id = :'src';
\i seed_library.sql
select pg_temp.check((select count(*) = 2 from recipes where (id = :'cp' or id = :'src') and prep_min is not null and cook_min is not null),
                     're-running seed_library.sql fills prep and cook time');
select pg_temp.check((select count(*) = 2 from recipes where (id = :'cp' or id = :'src') and difficulty is not null
                      and equipment is not null), 're-running seed_library.sql fills difficulty and equipment');

-- When the catalogue gets finer, re-running seed_library.sql renames lines in
-- recipes already loaded (and copies) and they find their new product.
select id as pel from recipes where title = 'Pasta e ceci (pasta & chickpea soup)' and household_id is null \gset
update recipe_ingredients set name = 'chicken stock', product_id = null where recipe_id = :'pel' and raw_text like '%vegetable stock%';
update recipes set kcal_per_serving = 1 where id = :'pel';
\i seed_library.sql
select pg_temp.check((select i.name = 'vegetable stock' and p.ingredient = 'vegetable stock'
                      from recipe_ingredients i join products p on p.id = i.product_id
                      where i.recipe_id = :'pel' and i.raw_text like '%vegetable stock%'), 're-running seed_library.sql follows a split ingredient');
select pg_temp.check((select kcal_per_serving > 1 from recipes where id = :'pel'), 'and refreshes macros');
select pg_temp.check(not exists (select 1 from recipe_ingredients where product_id is null), 'every recipe line has a product');
select pg_temp.check(not exists (select 1 from products where household_id is null and ingredient is null
                                 and name_fr in ('Lentilles', 'Butternut', 'Yaourts nature')),
                     'new catalogue ingredients take over shared products with their name');
select pg_temp.check((select diet_class = 'meat' from ingredient_catalog where name = 'chicken stock'), 'chicken stock is not vegetarian');

-- The catalogue has fixed ids (seed.sql): an ingredient's product has the ingredient's id.
select pg_temp.check((select id = '31ea62a7-f216-40b6-a6d8-ea8fc749b1a7' from ingredient_catalog where name = 'olive oil'), 'catalogue ingredients have their fixed id');
select pg_temp.check(not exists (select 1 from products p join ingredient_catalog c on c.name = p.ingredient where p.id <> c.id),
                     'a catalogue ingredient''s product has the ingredient''s id');
select pg_temp.check((select id = '426208bd-c1e2-4974-938d-b5a64a13df1a' from products where household_id is null and search_key = 'ampoules'),
                     'shared everyday products have their fixed id');

-- Ingredient roles: our own recipes carry reviewed roles, recipe-site ones rule roles.
select pg_temp.check(not exists (select 1 from recipe_ingredients i join recipes r on r.id = i.recipe_id
                                 where r.household_id is null and i.role is null), 'every seed line has a role');
select pg_temp.check(not exists (select 1 from recipes where household_id is null and whole is null), 'every seed recipe says whether it is whole');
select pg_temp.check(not exists (select 1 from recipe_ingredients i join recipes r on r.id = i.recipe_id
                                 where r.household_id is null and r.source_url is null and i.role_source <> 'confirmed'),
                     'our own recipes carry confirmed roles');
select pg_temp.check(not exists (select 1 from recipe_ingredients i join recipes r on r.id = i.recipe_id
                                 where r.household_id is null and r.source_url is not null and i.role_source <> 'rule'),
                     'recipe-site recipes carry rule roles');
select pg_temp.check(not exists (select 1 from recipe_ingredients i join ingredient_catalog c on c.id = i.product_id
                                 where c.name in ('olive oil', 'butter') and i.role <> 'fat'), 'oil and butter are fat');
