-- ---------------------------------------------------------------------------
-- A decided dinner can change: plan a recipe for a day, move a dinner to
-- another day (swapping when that day has one), remove it, or drop it to deal
-- a new deck. Each tells the household's other members (push_outbox kinds
-- meal_planned, meal_moved, meal_removed), except the drop: a new deck follows
-- and its match says what's for dinner.
--
-- meals has a unique index on (household_id, for_date) that can't be deferred,
-- so a swap parks one dinner on -infinity (a date no real evening has) for the
-- moment between the two updates.
--
-- Pushes also carry the household's name now (enqueue_push adds it), so copy
-- can name the household when the person hasn't named themselves.
-- ---------------------------------------------------------------------------

-- Every push carries the recipient's household name, under what the caller sent.
create or replace function public.enqueue_push(p_users uuid[], p_kind text, p_payload jsonb)
returns void
language sql security definer set search_path = ''
as $$
  insert into public.push_outbox (user_id, kind, payload)
  select u, p_kind, jsonb_strip_nulls(jsonb_build_object('household', h.name)) || coalesce(p_payload, '{}'::jsonb)
  from unnest(p_users) as u
  join public.profiles p on p.id = u
  left join public.household_members m on m.user_id = u
  left join public.households h on h.id = m.household_id
  where p.push_enabled and not (p_kind = any(p.push_muted));
$$;
revoke execute on function public.enqueue_push(uuid[], text, jsonb) from public, anon, authenticated;

-- Tells the other members of the household (not the caller) about a dinner.
-- Payload: name (the caller), recipe_en, recipe_fr, date, to_date (moves),
-- and today in the household's time zone, so the copy can say "Saturday".
create or replace function public.notify_meal(p_household uuid, p_kind text, p_recipe uuid, p_date date, p_to date default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_others uuid[];
  v_recipe public.recipes;
  v_today date;
begin
  select array_agg(m.user_id) into v_others
  from public.household_members m
  where m.household_id = p_household and m.user_id <> auth.uid();
  if v_others is null then
    return;
  end if;
  select * into v_recipe from public.recipes where id = p_recipe;
  select (now() at time zone h.timezone)::date into v_today from public.households h where h.id = p_household;
  perform public.enqueue_push(v_others, p_kind, jsonb_strip_nulls(jsonb_build_object(
    'name', (select first_name from public.profiles where id = auth.uid()),
    -- The title in each language: its own when written in it, else the translation, else the original.
    'recipe_en', case when v_recipe.language = 'en' then v_recipe.title
                      else coalesce(nullif(v_recipe.translations -> 'en' ->> 'title', ''), v_recipe.title) end,
    'recipe_fr', case when v_recipe.language = 'fr' then v_recipe.title
                      else coalesce(nullif(v_recipe.translations -> 'fr' ->> 'title', ''), v_recipe.title) end,
    'date', p_date,
    'to_date', p_to,
    'today', v_today)));
end;
$$;
revoke execute on function public.notify_meal(uuid, text, uuid, date, date) from public, anon, authenticated;

-- Today in the household's time zone: evenings before it can't be planned or moved to.
create or replace function public.household_today(p_household uuid)
returns date
language sql stable security definer set search_path = ''
as $$
  select (now() at time zone h.timezone)::date from public.households h where h.id = p_household;
$$;
revoke execute on function public.household_today(uuid) from public, anon, authenticated;

-- The caller's household's meal, locked for the change; not_allowed for anyone else's.
create or replace function public.lock_my_meal(p_meal uuid)
returns public.meals
language plpgsql security definer set search_path = ''
as $$
declare
  v_meal public.meals;
begin
  select * into v_meal from public.meals where id = p_meal for update;
  if not found or not public.is_member(v_meal.household_id) then
    raise exception 'not_allowed';
  end if;
  return v_meal;
end;
$$;
revoke execute on function public.lock_my_meal(uuid) from public, anon, authenticated;

-- Plan for a day (the recipe page, or a recipe picked for a coming evening):
-- the household's dinner that evening, replacing what was there. Not for deck
-- matches, which record_match saves (and announce as a match).
create or replace function public.plan_meal(p_recipe uuid, p_date date)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_household uuid := public.my_household_id();
  v_id uuid;
begin
  if v_household is null then
    raise exception 'no_household';
  end if;
  if p_date is null or p_date < public.household_today(v_household) then
    raise exception 'past_date';
  end if;
  -- meals_refs checks the recipe is the household's or the library's.
  insert into public.meals (household_id, for_date, recipe_id, deck_id, status)
  values (v_household, p_date, p_recipe, null, 'planned')
  on conflict (household_id, for_date)
  do update set recipe_id = excluded.recipe_id, deck_id = null, status = 'planned'
  returning id into v_id;
  perform public.notify_meal(v_household, 'meal_planned', p_recipe, p_date);
  return v_id;
end;
$$;

-- Moves a dinner to another evening. When that evening has a dinner, the two
-- swap. The moved dinner keeps its deck and its "sent to the list" mark.
create or replace function public.move_meal(p_meal uuid, p_to date)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_meal public.meals := public.lock_my_meal(p_meal);
  v_other public.meals;
begin
  if p_to is null or p_to < public.household_today(v_meal.household_id) then
    raise exception 'past_date';
  end if;
  if p_to = v_meal.for_date then
    return;
  end if;
  select * into v_other from public.meals
  where household_id = v_meal.household_id and for_date = p_to
  for update;
  if found then
    -- A swap would put the other dinner on the moved one's evening: never on one gone by.
    if v_meal.for_date < public.household_today(v_meal.household_id) then
      raise exception 'past_date';
    end if;
    update public.meals set for_date = '-infinity' where id = v_meal.id;
    update public.meals set for_date = v_meal.for_date where id = v_other.id;
  end if;
  update public.meals set for_date = p_to where id = v_meal.id;
  perform public.notify_meal(v_meal.household_id, 'meal_moved', v_meal.recipe_id, v_meal.for_date, p_to);
end;
$$;

-- Removes a dinner: the evening is back to nothing planned.
create or replace function public.remove_meal(p_meal uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_meal public.meals := public.lock_my_meal(p_meal);
begin
  delete from public.meals where id = v_meal.id;
  perform public.notify_meal(v_meal.household_id, 'meal_removed', v_meal.recipe_id, v_meal.for_date);
end;
$$;

-- "Change": drops the dinner without telling anyone, and returns its evening
-- for the new deck the app deals next.
create or replace function public.change_meal(p_meal uuid)
returns date
language plpgsql security definer set search_path = ''
as $$
declare
  v_meal public.meals := public.lock_my_meal(p_meal);
begin
  delete from public.meals where id = v_meal.id;
  return v_meal.for_date;
end;
$$;

revoke execute on function public.plan_meal(uuid, date) from public, anon;
revoke execute on function public.move_meal(uuid, date) from public, anon;
revoke execute on function public.remove_meal(uuid) from public, anon;
revoke execute on function public.change_meal(uuid) from public, anon;
grant execute on function public.plan_meal(uuid, date) to authenticated;
grant execute on function public.move_meal(uuid, date) to authenticated;
grant execute on function public.remove_meal(uuid) to authenticated;
grant execute on function public.change_meal(uuid) to authenticated;

comment on column public.push_outbox.kind is
  'prompt | reminder | deck_dealt | partner_finished | nudge | match | no_match | partner_joined | groceries_added | meal_planned | meal_moved | meal_removed';
