-- One identity per ingredient role (audit M1).
--
-- ingredient_catalog.name is the ingredient's key: lowercase English
-- ("chicken breast"), used by the deck logic, allergen and group links,
-- products and recipe lines. Nobody sees it on screen (products carry the
-- names people read). id is the row's id in every environment, shared with
-- the ingredient's product, and recipe lines point at it (ingredient_id).
--
-- A key that changes rewrites every row that points at it (ON UPDATE CASCADE),
-- and the code that names it stops matching. So the key no longer changes by
-- accident: a rename is refused unless the session says it means it, which a
-- migration does with
--   set local app.rename_ingredient = 'on';
-- after checking the logic doesn't name the old key.

create or replace function public.ingredient_key_is_stable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.name is distinct from old.name and coalesce(current_setting('app.rename_ingredient', true), '') <> 'on' then
    raise exception 'ingredient_key_is_stable'
      using errcode = 'check_violation',
            hint = 'Ingredient names are keys. A migration can rename one after: set local app.rename_ingredient = ''on''.';
  end if;
  return new;
end;
$$;
revoke execute on function public.ingredient_key_is_stable() from public, anon, authenticated;

drop trigger if exists ingredient_catalog_key on public.ingredient_catalog;
create trigger ingredient_catalog_key before update of name on public.ingredient_catalog
  for each row execute function public.ingredient_key_is_stable();

-- A key, so a key's shape: lowercase, trimmed, no doubled spaces.
alter table public.ingredient_catalog drop constraint if exists ingredient_catalog_name_key_shape;
alter table public.ingredient_catalog add constraint ingredient_catalog_name_key_shape
  check (name = lower(btrim(name)) and name !~ '\s{2,}' and name <> '');
