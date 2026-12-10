-- Us: people first (design/HANDOFF-redesign.md §7).
--
-- 1. The view-only card of each other member shows their diet and what they
--    never eat. Allergies were already readable by the household
--    (member_allergies_select); taste rules were private to their owner. The
--    household now reads each other's diet and "never" rules (they cook for
--    each other), not what they love. Writes stay with the owner (taste_all).
-- 2. Tastes can be a cuisine or a kind of dish ("I like… Japanese, Risotto"):
--    a rule on a recipe tag (tag_catalog.name), next to item and group rules.
-- 3. Deleting an account (the delete-account function): the household passes
--    to the member who joined first, or goes if nobody is left, as when
--    leaving; then the auth user goes and everything personal cascades.

-- ---------------------------------------------------------------------------
-- 1. Household members read each other's diet and no-eats
-- ---------------------------------------------------------------------------

drop policy if exists taste_rules_household_read on public.taste_rules;
create policy taste_rules_household_read on public.taste_rules for select to authenticated
  using (
    kind in ('diet', 'never')
    and exists (select 1 from public.household_members hm
                where hm.user_id = taste_rules.user_id and hm.household_id = (select public.my_household_id()))
  );

-- ---------------------------------------------------------------------------
-- 2. Rules on a cuisine or a kind of dish
-- ---------------------------------------------------------------------------

alter table public.taste_rules add column if not exists tag text;
comment on column public.taste_rules.tag is
  'A recipe tag (tag_catalog.name: a cuisine such as "japanese" or a dish such as "risotto") the rule is about.';
alter table public.taste_rules drop constraint if exists taste_rules_item;
alter table public.taste_rules add constraint taste_rules_item check (
  case when kind = 'diet' then product_id is null and group_key is null and tag is null
       else num_nonnulls(product_id, group_key, tag) = 1 end
);
create unique index if not exists taste_rules_one_per_tag on public.taste_rules (user_id, kind, tag)
  where tag is not null;

-- ---------------------------------------------------------------------------
-- 3. Deleting an account
-- ---------------------------------------------------------------------------

-- Run by the delete-account function (service role) before it deletes the auth
-- user. Leaves the household as leave_household() does: an owner hands it to
-- the member who joined first; the last one out deletes it (its decks, meals
-- and list with it). Decks this person started in a household that stays are
-- handed to its owner, since started_by can't be empty.
create or replace function public.prepare_account_deletion(p_user uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_household uuid;
  v_next uuid;
begin
  select household_id into v_household from public.household_members where user_id = p_user;
  if v_household is not null then
    delete from public.household_members where household_id = v_household and user_id = p_user;
    select user_id into v_next from public.household_members
    where household_id = v_household order by joined_at limit 1;
    if v_next is null then
      delete from public.households where id = v_household;
    else
      update public.households set owner_id = v_next where id = v_household and owner_id = p_user;
    end if;
  end if;

  update public.decks d set started_by = h.owner_id
  from public.households h
  where d.started_by = p_user and h.id = d.household_id;
end;
$$;

revoke execute on function public.prepare_account_deletion(uuid) from public, anon, authenticated;
grant execute on function public.prepare_account_deletion(uuid) to service_role;
