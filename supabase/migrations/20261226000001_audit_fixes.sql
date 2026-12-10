-- Fixes from the December 2026 audit (docs/AUDIT-2026-12.md).
--
--  1. choose_match rewrites the dinner that came from the deck (meals.deck_id),
--     not whatever sits on the deck's original evening (§1 #1).
--  2. One open deck per household and evening (§1 #12).
--  3. One leave-household helper with owner hand-over, used by
--     leave_household, prepare_account_deletion and reset_test_account (§1 #18).
--  4. create_household_product matches like the rest of the list (aliases,
--     match keys) and refuses an id another household uses (§1 #20).
--  5. copy_recipe: one copy per household and original, even when two calls
--     race (§1 #21).
--  6. undo_swipe locks the deck before checking it (§1 #21).
--  7. notify_meal uses household_today() (§3).
--  8. population_answers: search_path = '' (§3).
--  9. starter_staples() is internal; RPCs that need a member are revoked from
--     anon explicitly (§2, §3).
-- 10. deck_mutual_yes loses its unused musts column (§2).
-- 11. learned_patterns goes: tag preferences are dropped (§1 #4).

-- ---------------------------------------------------------------------------
-- 1. choose_match
-- ---------------------------------------------------------------------------

-- "See other matches": the deck's dinner becomes another of its matches. The
-- dinner is found by its deck, wherever it is now (move_meal keeps deck_id).
-- If no dinner carries the deck any more (plan_meal replaced it, which clears
-- deck_id, or it was removed or changed), the evening was decided by hand
-- since: nothing is overwritten and the call raises meal_changed, leaving the
-- deck as it was.
create or replace function public.choose_match(p_deck uuid, p_recipe uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_deck public.decks;
begin
  select * into v_deck from public.decks where id = p_deck for update;
  if not found or not public.is_member(v_deck.household_id) or v_deck.status <> 'matched' then
    raise exception 'not_allowed';
  end if;
  if not exists (select 1 from public.deck_mutual_yes(p_deck) y where y.recipe_id = p_recipe) then
    raise exception 'not_a_match';
  end if;
  update public.meals set recipe_id = p_recipe
  where deck_id = p_deck and household_id = v_deck.household_id;
  if not found then
    raise exception 'meal_changed';
  end if;
  update public.decks set matched_recipe_id = p_recipe where id = p_deck;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. One open deck per household and evening
-- ---------------------------------------------------------------------------

-- A new deck can follow one that was closed, matched or ended without a match;
-- two open at once can't happen. deal-deck checks first and, when it loses a
-- race, gets 23505 and returns the deck already there. Existing duplicates: the
-- newest stays open, the others close.
update public.decks d set status = 'closed', resolved_at = coalesce(d.resolved_at, now())
from (
  select id, row_number() over (partition by household_id, for_date order by created_at desc, id desc) as n
  from public.decks where status = 'open'
) dup
where d.id = dup.id and dup.n > 1;

create unique index if not exists decks_one_open
  on public.decks (household_id, for_date) where status = 'open';

-- ---------------------------------------------------------------------------
-- 3. Leaving a household
-- ---------------------------------------------------------------------------

-- Takes p_user out of their household. If they owned it, it passes to the
-- member who joined first; the last one out deletes it (its decks, meals and
-- list with it). Internal: callers check who may do this.
create or replace function public.leave_household_for(p_user uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_household uuid;
  v_next uuid;
begin
  for v_household in
    select household_id from public.household_members where user_id = p_user
  loop
    delete from public.household_members where household_id = v_household and user_id = p_user;
    select user_id into v_next from public.household_members
    where household_id = v_household order by joined_at limit 1;
    if v_next is null then
      delete from public.households where id = v_household;
    else
      update public.households set owner_id = v_next where id = v_household and owner_id = p_user;
    end if;
  end loop;
end;
$$;
revoke execute on function public.leave_household_for(uuid) from public, anon, authenticated;

-- Leaving keeps the account and personal preferences.
create or replace function public.leave_household()
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then
    return;
  end if;
  perform public.leave_household_for(auth.uid());
end;
$$;

-- Run by the delete-account function (service role) before it deletes the auth
-- user. Leaves the household; decks this person started in a household that
-- stays are handed to its owner, since started_by can't be empty.
create or replace function public.prepare_account_deletion(p_user uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.leave_household_for(p_user);

  update public.decks d set started_by = h.owner_id
  from public.households h
  where d.started_by = p_user and h.id = d.household_id;
end;
$$;
revoke execute on function public.prepare_account_deletion(uuid) from public, anon, authenticated;
grant execute on function public.prepare_account_deletion(uuid) to service_role;

-- As in 20261205000001_test_accounts.sql, except that leaving a real household
-- now hands it over like leave_household() (it used to keep a non-member owner),
-- and learned_patterns is gone (section 11).
create or replace function public.reset_test_account(p_user uuid)
returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.test_accounts where user_id = p_user) then
    return false;
  end if;

  -- Households made only of test accounts go entirely (rows cascade).
  delete from public.households h
  where exists (select 1 from public.household_members m where m.household_id = h.id and m.user_id = p_user)
    and not exists (
      select 1 from public.household_members m
      where m.household_id = h.id and m.user_id not in (select user_id from public.test_accounts));
  -- From a real household, just leave.
  perform public.leave_household_for(p_user);

  delete from public.member_goals where user_id = p_user;
  delete from public.taste_rules where user_id = p_user;
  delete from public.member_allergies where user_id = p_user;
  delete from public.taste_signals where user_id = p_user;
  delete from public.swipes where user_id = p_user;
  delete from public.member_portions where user_id = p_user;
  delete from public.deck_members where user_id = p_user;
  delete from public.invites where created_by = p_user;
  delete from public.push_subscriptions where user_id = p_user;
  delete from public.push_outbox where user_id = p_user;
  delete from public.grocery_add_batches where user_id = p_user;
  delete from public.grocery_presence where user_id = p_user;

  update public.profiles set onboarded_at = null where id = p_user;
  return true;
end;
$$;
revoke execute on function public.reset_test_account(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. create_household_product
-- ---------------------------------------------------------------------------

-- A household item made from the New catalog item sheet, with the id the phone
-- gave it. Saving the same id again returns it (retries are safe); an id
-- another household uses raises id_taken. A product the name already matches
-- (shared or the household's, aliases included: find_product, as the list
-- uses) is returned instead of a duplicate. `p_store` puts it in a store.
create or replace function public.create_household_product(
  p_id uuid, p_name text, p_aisle public.aisle, p_unit text default null, p_store uuid default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_household uuid := public.my_household_id();
  v_key text := public.product_key(p_name);
  v_id uuid;
  v_owner uuid;
  v_unit text := nullif(lower(trim(p_unit)), '');
begin
  if v_household is null then
    raise exception 'no_household';
  end if;
  if v_key = '' then
    raise exception 'empty_name';
  end if;
  select id, household_id into v_id, v_owner from public.products where id = p_id;
  if v_id is not null and v_owner is not null and v_owner <> v_household then
    raise exception 'id_taken';
  end if;
  if v_id is null then
    v_id := public.find_product(v_household, p_name);
  end if;
  if v_id is null then
    insert into public.products (id, household_id, name_fr, default_aisle, default_unit, suggested_units, created_by)
    values (p_id, v_household, trim(p_name), coalesce(p_aisle, 'other'), v_unit,
            case when v_unit is null then '{}' else array[v_unit] end, auth.uid())
    on conflict do nothing
    returning id into v_id;
    if v_id is null then
      -- Someone else created it at the same moment: the same id, or the same name.
      select id, household_id into v_id, v_owner from public.products where id = p_id;
      if v_id is not null and v_owner is not null and v_owner <> v_household then
        raise exception 'id_taken';
      end if;
      v_id := coalesce(v_id, public.find_product(v_household, p_name));
    end if;
  end if;
  if p_store is not null and exists (select 1 from public.household_stores
                                     where id = p_store and household_id = v_household) then
    insert into public.household_products (household_id, product_id, store_id)
    values (v_household, v_id, p_store)
    on conflict (household_id, product_id) do update set store_id = excluded.store_id;
  end if;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. copy_recipe: one copy per household and original
-- ---------------------------------------------------------------------------

-- Existing duplicate copies are not deleted: meals, decks, swipes, ratings and
-- signals point at them (most cascade), and the person may have edited one.
-- The oldest copy keeps copied_from; the others become the household's own
-- recipes (copied_from cleared), so nothing is lost. The library still hides
-- the original, since one copy still points at it.
update public.recipes r set copied_from = null
from (
  select id, row_number() over (partition by household_id, copied_from order by created_at, id) as n
  from public.recipes where copied_from is not null and household_id is not null
) dup
where r.id = dup.id and dup.n > 1;

create unique index if not exists recipes_one_copy
  on public.recipes (household_id, copied_from) where copied_from is not null;

-- Same as 20261217000001_recipe_components.sql, except that a copy made by a
-- concurrent call is returned instead of a second one.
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
    ai_generated_recipe, translations, components)
  select v_household, v_src.id, v_src.title, v_src.source_type, v_src.source_url, v_src.image_path,
    v_src.servings, v_src.total_min, v_src.prep_min, v_src.cook_min, v_src.steps, v_src.tags, v_src.kcal_per_serving,
    v_src.protein_g_per_serving, v_src.macros_estimated, v_src.language, auth.uid(),
    v_src.source_name, v_src.original_servings, v_src.cuisine, v_src.image_source_url,
    v_src.difficulty, v_src.equipment, v_src.ai_generated_recipe, v_src.translations, v_src.components
  on conflict (household_id, copied_from) where copied_from is not null do nothing
  returning id into v_new;

  if v_new is null then
    -- Another call copied it first (it waited on the index until that one committed).
    select id into v_new from public.recipes where household_id = v_household and copied_from = p_recipe;
    return v_new;
  end if;

  insert into public.recipe_ingredients (recipe_id, position, name, quantity, unit, aisle, is_staple, guessed,
    raw_text, original_text, optional, component)
  select v_new, position, name, quantity, unit, aisle, is_staple, guessed, raw_text, original_text, optional, component
  from public.recipe_ingredients where recipe_id = v_src.id;

  return v_new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. undo_swipe locks the deck
-- ---------------------------------------------------------------------------

-- As in 20261118000001_undo_swipe.sql, with the deck locked (as resolve_deck
-- does) so a last swipe and its resolution can't slip between the check and
-- the delete.
create or replace function public.undo_swipe(p_deck uuid)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_deck public.decks;
  v_recipe uuid;
begin
  select * into v_deck from public.decks where id = p_deck for update;
  if not found or v_deck.status <> 'open' or not (v_me = any (v_deck.who_eating))
     or v_deck.household_id is distinct from public.my_household_id() then
    return null;
  end if;
  if exists (select 1 from public.deck_members where deck_id = p_deck and user_id = v_me and finished_at is not null) then
    return null;
  end if;

  delete from public.swipes s
  where s.ctid = (select ctid from public.swipes
                  where deck_id = p_deck and user_id = v_me
                  order by created_at desc limit 1)
  returning s.recipe_id into v_recipe;
  if v_recipe is null then
    return null;
  end if;

  -- A pass reason belongs to the choice it explained.
  delete from public.taste_signals
  where user_id = v_me and kind = 'reason' and deck_id = p_deck and recipe_id = v_recipe;
  update public.deck_members
  set swiped_count = (select count(*) from public.swipes where deck_id = p_deck and user_id = v_me)
  where deck_id = p_deck and user_id = v_me;
  return v_recipe;
end;
$$;

-- The swipe trigger takes the same lock before counting, so an undo and a
-- swipe on one deck run one after the other (otherwise the lock above would
-- only order undo against resolve_deck). Otherwise as in 20261027000002.
create or replace function public.on_swipe()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_deck public.decks;
  v_cards int;
  v_done int;
  v_name text;
begin
  select * into v_deck from public.decks where id = new.deck_id for update;
  select count(*) into v_cards from public.deck_cards where deck_id = new.deck_id;
  select count(*) into v_done from public.swipes where deck_id = new.deck_id and user_id = new.user_id;

  insert into public.deck_members (deck_id, user_id, swiped_count, finished_at)
  values (new.deck_id, new.user_id, v_done, case when v_done >= v_cards then now() end)
  on conflict (deck_id, user_id) do update
  set swiped_count = excluded.swiped_count,
      finished_at = coalesce(public.deck_members.finished_at, excluded.finished_at);

  -- A just-me deck skips matching: the first yes is dinner.
  if cardinality(v_deck.who_eating) = 1 then
    if new.verdict in ('yes', 'must') then
      perform public.record_match(new.deck_id, new.recipe_id);
    elsif v_done >= v_cards then
      update public.decks set status = 'closed', resolved_at = now() where id = new.deck_id;
    end if;
    return new;
  end if;

  if v_done >= v_cards then
    select first_name into v_name from public.profiles where id = new.user_id;
    perform public.enqueue_push(
      array(select u from unnest(v_deck.who_eating) as u
            where u <> new.user_id
              and not exists (select 1 from public.deck_members dm
                              where dm.deck_id = new.deck_id and dm.user_id = u
                                and dm.finished_at is not null)),
      'partner_finished', jsonb_build_object('deck_id', new.deck_id, 'name', v_name));
    perform public.resolve_deck(new.deck_id);
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. notify_meal uses household_today()
-- ---------------------------------------------------------------------------

create or replace function public.notify_meal(p_household uuid, p_kind text, p_recipe uuid, p_date date, p_to date default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_others uuid[];
  v_recipe public.recipes;
begin
  select array_agg(m.user_id) into v_others
  from public.household_members m
  where m.household_id = p_household and m.user_id <> auth.uid();
  if v_others is null then
    return;
  end if;
  select * into v_recipe from public.recipes where id = p_recipe;
  perform public.enqueue_push(v_others, p_kind, jsonb_strip_nulls(jsonb_build_object(
    'name', (select first_name from public.profiles where id = auth.uid()),
    -- The title in each language: its own when written in it, else the translation, else the original.
    'recipe_en', case when v_recipe.language = 'en' then v_recipe.title
                      else coalesce(nullif(v_recipe.translations -> 'en' ->> 'title', ''), v_recipe.title) end,
    'recipe_fr', case when v_recipe.language = 'fr' then v_recipe.title
                      else coalesce(nullif(v_recipe.translations -> 'fr' ->> 'title', ''), v_recipe.title) end,
    'date', p_date,
    'to_date', p_to,
    'today', public.household_today(p_household))));
end;
$$;
revoke execute on function public.notify_meal(uuid, text, uuid, date, date) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 8. population_answers: every name is already schema-qualified
-- ---------------------------------------------------------------------------

alter function public.population_answers(uuid[]) set search_path = '';

-- ---------------------------------------------------------------------------
-- 9. Grants
-- ---------------------------------------------------------------------------

-- Only create_household (security definer) uses it.
revoke execute on function public.starter_staples() from public, anon, authenticated;

-- RPCs for signed-in members only. They already refuse anon (is_member() and
-- auth.uid() are null), but the default grant to public let anon call them.
-- The signed-out app calls no RPC but catalog_version(), which stays public.
do $$
declare
  f regprocedure;
begin
  foreach f in array array[
    'public.create_household(text, text)',
    'public.create_invite()',
    'public.preview_invite(text)',
    'public.redeem_invite(text)',
    'public.leave_household()',
    'public.remove_member(uuid)',
    'public.copy_recipe(uuid)',
    'public.member_fits(uuid)',
    'public.deck_matches(uuid)',
    'public.choose_match(uuid, uuid)',
    'public.close_deck(uuid)',
    'public.nudge(uuid)',
    'public.set_product_section(uuid, public.aisle, uuid)',
    'public.add_store(text)',
    'public.is_catalog_admin()',
    'public.create_household_product(uuid, text, public.aisle, text, uuid)',
    'public.put_grocery_item(uuid, jsonb)',
    'public.my_portion(uuid, uuid[], uuid[], jsonb, integer)'
  ]::regprocedure[] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 10. deck_mutual_yes without musts
-- ---------------------------------------------------------------------------

-- Nothing reads musts (partner_musts answers that). Its callers (resolve_deck,
-- deck_matches, choose_match) only read recipe_id and card_position, and
-- their bodies aren't tracked dependencies, so the function can be recreated.
drop function public.deck_mutual_yes(uuid);
create function public.deck_mutual_yes(p_deck uuid)
returns table (recipe_id uuid, card_position int)
language sql stable security definer set search_path = ''
as $$
  select c.recipe_id, c.position
  from public.deck_cards c
  join public.decks d on d.id = c.deck_id
  join public.swipes s on s.deck_id = c.deck_id and s.recipe_id = c.recipe_id
  where c.deck_id = p_deck
    and s.user_id = any (d.who_eating)
    and s.verdict in ('yes', 'must')
  group by c.recipe_id, c.position, c.score, d.who_eating
  having count(distinct s.user_id) = cardinality(d.who_eating)
  order by c.score desc, c.position;
$$;
revoke execute on function public.deck_mutual_yes(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 11. learned_patterns
-- ---------------------------------------------------------------------------

-- Tag love/never rules moved here (20261115000001) were never read by
-- anything; tag preferences are dropped rather than converted. The table's
-- policy and index go with it; pattern_status was used by it only.
drop table if exists public.learned_patterns;
drop type if exists public.pattern_status;
