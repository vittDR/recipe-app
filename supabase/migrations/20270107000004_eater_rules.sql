-- One eaters model (audit G6, M4): what an extra eater doesn't eat is stored
-- like a member's, in the same tables and with the same checks.
--
-- * member_allergies and taste_rules belong to a member (user_id) or to one
--   of the household's extra eaters (eater_id), exactly one of them. An extra
--   eater's allergies are allergens and ingredient groups; their "never"
--   items are taste_rules of kind 'never' on a product, as a member's are.
-- * household_eaters loses its arrays (allergens, allergy_groups,
--   never_products), which no foreign key checked: a deleted product or
--   group stayed in them.
-- * Members stay people (profiles): their allergies and rules follow them in
--   every household. An extra eater belongs to one household.

-- ---------------------------------------------------------------------------
-- Owners: a member or an extra eater
-- ---------------------------------------------------------------------------

alter table public.member_allergies
  add column if not exists eater_id uuid references public.household_eaters (id) on delete cascade;
alter table public.member_allergies alter column user_id drop not null;
alter table public.member_allergies drop constraint if exists member_allergies_one_owner;
alter table public.member_allergies add constraint member_allergies_one_owner check (num_nonnulls(user_id, eater_id) = 1);
create unique index if not exists member_allergies_eater_allergen on public.member_allergies (eater_id, allergen)
  where eater_id is not null and allergen is not null;
create unique index if not exists member_allergies_eater_ingredient on public.member_allergies (eater_id, ingredient)
  where eater_id is not null and ingredient is not null;
create unique index if not exists member_allergies_eater_group on public.member_allergies (eater_id, group_key)
  where eater_id is not null and group_key is not null;

alter table public.taste_rules
  add column if not exists eater_id uuid references public.household_eaters (id) on delete cascade;
alter table public.taste_rules alter column user_id drop not null;
alter table public.taste_rules drop constraint if exists taste_rules_one_owner;
alter table public.taste_rules add constraint taste_rules_one_owner check (num_nonnulls(user_id, eater_id) = 1);
create unique index if not exists taste_rules_eater_value on public.taste_rules (eater_id, kind, value) where eater_id is not null;
create unique index if not exists taste_rules_eater_diet on public.taste_rules (eater_id) where eater_id is not null and kind = 'diet';
create unique index if not exists taste_rules_eater_item on public.taste_rules (eater_id, kind, product_id)
  where eater_id is not null and product_id is not null;
create unique index if not exists taste_rules_eater_group on public.taste_rules (eater_id, kind, group_key)
  where eater_id is not null and group_key is not null;

-- member_allergies.user_id defaults to the caller: an extra eater's row has no user.
create or replace function public.eater_row_owner()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.eater_id is not null then
    new.user_id := null;
  end if;
  return new;
end;
$$;
revoke execute on function public.eater_row_owner() from public, anon, authenticated;
drop trigger if exists member_allergies_owner on public.member_allergies;
create trigger member_allergies_owner before insert or update of user_id, eater_id on public.member_allergies
  for each row execute function public.eater_row_owner();

-- An extra eater's products: the shared catalogue or their household's.
create or replace function public.check_household_refs()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row jsonb := to_jsonb(new);
  v_households uuid[];
  v_id uuid;
begin
  if tg_table_name = 'taste_rules' then
    v_households := case
      when new.eater_id is not null then array(select e.household_id from public.household_eaters e where e.id = new.eater_id)
      else array(select m.household_id from public.household_members m where m.user_id = new.user_id)
    end;
  else
    v_households := array[(v_row ->> 'household_id')::uuid];
  end if;

  v_id := (v_row ->> 'product_id')::uuid;
  if v_id is not null and not exists (
    select 1 from public.products p
    where p.id = v_id and (p.household_id is null or p.household_id = any (v_households))) then
    raise exception 'foreign_product' using errcode = 'foreign_key_violation';
  end if;

  v_id := (v_row ->> 'recipe_id')::uuid;
  if v_id is not null and not exists (
    select 1 from public.recipes r
    where r.id = v_id and (r.household_id is null or r.household_id = any (v_households))) then
    raise exception 'foreign_recipe' using errcode = 'foreign_key_violation';
  end if;

  v_id := (v_row ->> 'store_id')::uuid;
  if v_id is not null and not exists (
    select 1 from public.household_stores s where s.id = v_id and s.household_id = any (v_households)) then
    raise exception 'foreign_store' using errcode = 'foreign_key_violation';
  end if;
  return new;
end;
$$;
revoke execute on function public.check_household_refs() from public, anon, authenticated;
drop trigger if exists taste_rules_refs on public.taste_rules;
create trigger taste_rules_refs before insert or update of user_id, eater_id, product_id on public.taste_rules
  for each row execute function public.check_household_refs();

-- ---------------------------------------------------------------------------
-- Who sees and edits them: a member's own; an extra eater's, their household
-- ---------------------------------------------------------------------------

-- Whether the caller is in the extra eater's household.
create or replace function public.is_eater_of_mine(p_eater uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.household_eaters e
    join public.household_members m on m.household_id = e.household_id
    where e.id = p_eater and m.user_id = auth.uid());
$$;
revoke execute on function public.is_eater_of_mine(uuid) from public, anon;
grant execute on function public.is_eater_of_mine(uuid) to authenticated, service_role;

drop policy if exists member_allergies_select on public.member_allergies;
create policy member_allergies_select on public.member_allergies for select to authenticated
  using (
    user_id = (select auth.uid())
    or exists (select 1 from public.household_members hm
               where hm.user_id = member_allergies.user_id and hm.household_id = (select public.my_household_id()))
    or (eater_id is not null and public.is_eater_of_mine(eater_id))
  );
drop policy if exists member_allergies_insert on public.member_allergies;
create policy member_allergies_insert on public.member_allergies for insert to authenticated
  with check (user_id = (select auth.uid()) or (eater_id is not null and public.is_eater_of_mine(eater_id)));
drop policy if exists member_allergies_delete on public.member_allergies;
create policy member_allergies_delete on public.member_allergies for delete to authenticated
  using (user_id = (select auth.uid()) or (eater_id is not null and public.is_eater_of_mine(eater_id)));

drop policy if exists taste_rules_select on public.taste_rules;
create policy taste_rules_select on public.taste_rules for select to authenticated
  using (user_id = (select auth.uid())
         or (kind in ('diet', 'never')
             and user_id in (select m.user_id from public.household_members m
                             where m.household_id = (select public.my_household_id())))
         or (eater_id is not null and public.is_eater_of_mine(eater_id)));
drop policy if exists taste_rules_insert on public.taste_rules;
create policy taste_rules_insert on public.taste_rules for insert to authenticated
  with check (user_id = (select auth.uid()) or (eater_id is not null and public.is_eater_of_mine(eater_id)));
drop policy if exists taste_rules_update on public.taste_rules;
create policy taste_rules_update on public.taste_rules for update to authenticated
  using (user_id = (select auth.uid()) or (eater_id is not null and public.is_eater_of_mine(eater_id)))
  with check (user_id = (select auth.uid()) or (eater_id is not null and public.is_eater_of_mine(eater_id)));
drop policy if exists taste_rules_delete on public.taste_rules;
create policy taste_rules_delete on public.taste_rules for delete to authenticated
  using (user_id = (select auth.uid()) or (eater_id is not null and public.is_eater_of_mine(eater_id)));

create index if not exists member_allergies_eater on public.member_allergies (eater_id) where eater_id is not null;
create index if not exists taste_rules_eater on public.taste_rules (eater_id) where eater_id is not null;

-- ---------------------------------------------------------------------------
-- Move the arrays
-- ---------------------------------------------------------------------------

do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'household_eaters' and column_name = 'allergens') then
    insert into public.member_allergies (eater_id, allergen)
    select e.id, a from public.household_eaters e cross join unnest(e.allergens) a
    where exists (select 1 from public.allergens k where k.key = a)
    on conflict do nothing;

    insert into public.member_allergies (eater_id, group_key)
    select e.id, g from public.household_eaters e cross join unnest(e.allergy_groups) g
    where exists (select 1 from public.ingredient_groups k where k.key = g)
    on conflict do nothing;

    insert into public.taste_rules (eater_id, kind, value, product_id)
    select e.id, 'never', p.name_fr, p.id
    from public.household_eaters e cross join unnest(e.never_products) n(id)
    join public.products p on p.id = n.id and (p.household_id is null or p.household_id = e.household_id)
    on conflict do nothing;

    alter table public.household_eaters drop column allergens, drop column allergy_groups, drop column never_products;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Saving an extra eater: the person and what they don't eat, in one go
-- ---------------------------------------------------------------------------

-- p_id null adds them to the caller's household. The lists replace what was
-- stored: allergen keys, ingredient group keys, products they never eat.
-- Runs as the caller, so the tables' policies decide.
create or replace function public.save_eater(
  p_id uuid, p_name text, p_age_band text, p_portion real,
  p_allergens text[] default '{}', p_groups text[] default '{}', p_products uuid[] default '{}')
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid := p_id;
begin
  if v_id is null then
    insert into public.household_eaters (name, age_band, portion)
    values (trim(p_name), p_age_band, p_portion)
    returning id into v_id;
  else
    update public.household_eaters set name = trim(p_name), age_band = p_age_band, portion = p_portion
    where id = v_id;
    if not found then
      raise exception 'not_found' using errcode = 'no_data_found';
    end if;
  end if;

  delete from public.member_allergies a
  where a.eater_id = v_id and a.ingredient is null
    and not coalesce(a.allergen = any (coalesce(p_allergens, '{}')), false)
    and not coalesce(a.group_key = any (coalesce(p_groups, '{}')), false);
  insert into public.member_allergies (eater_id, allergen)
  select v_id, k from unnest(coalesce(p_allergens, '{}')) k
  on conflict do nothing;
  insert into public.member_allergies (eater_id, group_key)
  select v_id, k from unnest(coalesce(p_groups, '{}')) k
  on conflict do nothing;

  delete from public.taste_rules r
  where r.eater_id = v_id and r.kind = 'never' and r.product_id is not null
    and not (r.product_id = any (coalesce(p_products, '{}')));
  insert into public.taste_rules (eater_id, kind, value, product_id)
  select v_id, 'never', p.name_fr, p.id
  from public.products p where p.id = any (coalesce(p_products, '{}'))
  on conflict do nothing;
  return v_id;
end;
$$;
revoke execute on function public.save_eater(uuid, text, text, real, text[], text[], uuid[]) from public, anon;
grant execute on function public.save_eater(uuid, text, text, real, text[], text[], uuid[]) to authenticated;
