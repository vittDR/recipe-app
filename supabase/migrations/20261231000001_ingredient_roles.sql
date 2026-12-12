-- Ingredient roles (design doc "Ingredient roles: five-role design and trials").
-- Each ingredient line says how it scales in its dish: main, starch, veg, fat
-- or flavour (logic/roles.ts). role_source says where it came from: confirmed
-- (our library, reviewed against the steps), rule (logic/roles.ts drafted it:
-- imports and recipes taken from recipe sites) or user (a person's own edit,
-- which nothing overwrites). recipes.whole marks a dish made as one unit
-- (quiche, lasagne, filled pasta) that scales with servings only.
-- Written by the import function and the seed build; not read by the plate
-- sizer yet. Null on lines saved before this migration until
-- scripts/backfill-roles.ts fills them.

alter table public.recipe_ingredients
  add column role text check (role in ('main', 'starch', 'veg', 'fat', 'flavour')),
  add column role_source text check (role_source in ('confirmed', 'rule', 'user')),
  add constraint recipe_ingredients_role_source check ((role is null) = (role_source is null));

alter table public.recipes
  add column whole boolean,
  add column whole_source text check (whole_source in ('confirmed', 'rule', 'user')),
  add constraint recipes_whole_source check ((whole is null) = (whole_source is null));

-- A household's copy keeps the roles of the recipe it was copied from.
create or replace function public.copy_recipe(p_recipe uuid)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_household uuid := public.my_household_id();
  v_new uuid;
  v_src public.recipes;
begin
  select * into v_src from public.recipes where id = p_recipe;
  if not found or (v_src.household_id is not null and not public.is_member(v_src.household_id)) then
    raise exception 'not_found';
  end if;
  if v_src.household_id = v_household then
    return v_src.id;
  end if;
  select id into v_new from public.recipes where household_id = v_household and copied_from = p_recipe;
  if v_new is not null then
    return v_new;
  end if;

  insert into public.recipes (household_id, copied_from, title, source_type, source_url, image_path,
    servings, total_min, prep_min, cook_min, steps, tags, kcal_per_serving, protein_g_per_serving, macros_estimated,
    language, created_by, source_name, original_servings, cuisine, image_source_url, difficulty, equipment,
    ai_generated_recipe, translations, components, whole, whole_source)
  select v_household, v_src.id, v_src.title, v_src.source_type, v_src.source_url, v_src.image_path,
    v_src.servings, v_src.total_min, v_src.prep_min, v_src.cook_min, v_src.steps, v_src.tags, v_src.kcal_per_serving,
    v_src.protein_g_per_serving, v_src.macros_estimated, v_src.language, auth.uid(),
    v_src.source_name, v_src.original_servings, v_src.cuisine, v_src.image_source_url,
    v_src.difficulty, v_src.equipment, v_src.ai_generated_recipe, v_src.translations, v_src.components, v_src.whole, v_src.whole_source
  on conflict (household_id, copied_from) where copied_from is not null do nothing
  returning id into v_new;

  if v_new is null then
    -- Another call copied it first (it waited on the index until that one committed).
    select id into v_new from public.recipes where household_id = v_household and copied_from = p_recipe;
    return v_new;
  end if;

  insert into public.recipe_ingredients (recipe_id, position, name, quantity, unit, aisle, is_staple, guessed,
    raw_text, original_text, optional, component, role, role_source)
  select v_new, position, name, quantity, unit, aisle, is_staple, guessed, raw_text, original_text, optional, component,
    role, role_source
  from public.recipe_ingredients where recipe_id = v_src.id;

  return v_new;
end;
$$;
