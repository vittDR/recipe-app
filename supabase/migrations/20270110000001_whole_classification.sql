-- The plate parts in a recipe's classification (logic/classify.ts plateParts)
-- now read the ingredient roles and recipes.whole. A role change on a line
-- already clears the classification (recipe_ingredients triggers); this adds
-- whole to the recipe columns that do. CLASSIFICATION_VERSION 16 makes every
-- stored classification stale once, so deal-deck works them out again.

drop trigger if exists recipes_classification_stale on public.recipes;
create trigger recipes_classification_stale
  before update of title, translations, servings, tags, cuisine, steps, prep_min, cook_min, total_min, difficulty, equipment, whole
  on public.recipes
  for each row execute function public.clear_recipe_classification();
