-- Small helpers for what several functions wrote out each time (no change in
-- what they do):
-- - household_others(): the members of a household but one, for pushes.
-- - enqueue_push(..., p_from): adds the sender's first name to the payload.
-- - recipe_title(): a recipe's title in a language, as the app shows it.
-- - due_slot(): the evening a scheduled push is due for, if any.
-- - lock_my_deck(): a deck row, locked, for a member of its household.
-- - product_with_id(): an item id, refused when another household has it.

-- The household's members except one person (null: all of them); null when none.
create or replace function public.household_others(p_household uuid, p_except uuid)
returns uuid[]
language sql stable security definer set search_path = ''
as $$
  select array_agg(m.user_id) from public.household_members m
  where m.household_id = p_household and m.user_id is distinct from p_except;
$$;
revoke execute on function public.household_others(uuid, uuid) from public, anon, authenticated;

-- The queue, with the household's name and, given p_from, who did it.
drop function public.enqueue_push(uuid[], text, jsonb);
create function public.enqueue_push(p_users uuid[], p_kind text, p_payload jsonb, p_from uuid default null)
returns void
language sql security definer set search_path = ''
as $$
  insert into public.push_outbox (user_id, kind, payload)
  select u, p_kind,
    jsonb_strip_nulls(jsonb_build_object('household', h.name,
      'name', (select f.first_name from public.profiles f where f.id = p_from)))
    || coalesce(p_payload, '{}'::jsonb)
  from unnest(p_users) as u
  join public.profiles p on p.id = u
  left join public.household_members m on m.user_id = u
  left join public.households h on h.id = m.household_id
  where p.push_enabled and not (p_kind = any(p.push_muted));
$$;
revoke execute on function public.enqueue_push(uuid[], text, jsonb, uuid) from public, anon, authenticated;

-- The title in a language: its own when written in it, else the translation, else the original.
create or replace function public.recipe_title(r public.recipes, p_lang text)
returns text
language sql immutable set search_path = ''
as $$
  select case when r.language = p_lang then r.title
              else coalesce(nullif(r.translations -> p_lang ->> 'title', ''), r.title) end;
$$;

-- The evening a push set for p_time is due for at local time p_local: the last
-- slot at or before it, for two hours; null outside that window.
create or replace function public.due_slot(p_local timestamp, p_time time)
returns date
language sql immutable set search_path = ''
as $$
  select case when p_local < s + interval '2 hours' then s::date end
  from (select case when p_local::date + p_time > p_local then p_local::date + p_time - interval '1 day'
                    else p_local::date + p_time end as s) x;
$$;

-- A deck, locked, when the caller belongs to its household (else not_allowed).
create or replace function public.lock_my_deck(p_deck uuid)
returns public.decks
language plpgsql security definer set search_path = ''
as $$
declare
  v_deck public.decks;
begin
  select * into v_deck from public.decks where id = p_deck for update;
  if not found or not public.is_member(v_deck.household_id) then
    raise exception 'not_allowed';
  end if;
  return v_deck;
end;
$$;
revoke execute on function public.lock_my_deck(uuid) from public, anon, authenticated;

-- The item with this id, if this household may use it (its own or a shared
-- one); id_taken when it is another household's; null when there is none.
create or replace function public.product_with_id(p_id uuid, p_household uuid)
returns uuid
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_id uuid;
  v_owner uuid;
begin
  select id, household_id into v_id, v_owner from public.products where id = p_id;
  if v_id is not null and v_owner is not null and v_owner <> p_household then
    raise exception 'id_taken';
  end if;
  return v_id;
end;
$$;
revoke execute on function public.product_with_id(uuid, uuid) from public, anon, authenticated;

create or replace function public.create_household_product(
  p_id uuid, p_name text, p_aisle public.aisle, p_unit text default null, p_store uuid default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_household uuid := public.my_household_id();
  v_key text := public.product_key(p_name);
  v_id uuid;
  v_unit text := nullif(lower(trim(p_unit)), '');
begin
  if v_household is null then
    raise exception 'no_household';
  end if;
  if v_key = '' then
    raise exception 'empty_name';
  end if;
  v_id := coalesce(public.product_with_id(p_id, v_household), public.find_product(v_household, p_name));
  if v_id is null then
    insert into public.products (id, household_id, name_fr, default_aisle, default_unit, suggested_units, created_by)
    values (p_id, v_household, trim(p_name), coalesce(p_aisle, 'other'), v_unit,
            case when v_unit is null then '{}' else array[v_unit] end, auth.uid())
    on conflict do nothing
    returning id into v_id;
    -- Someone else created it at the same moment: the same id, or the same name.
    v_id := coalesce(v_id, public.product_with_id(p_id, v_household), public.find_product(v_household, p_name));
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

create or replace function public.choose_match(p_deck uuid, p_recipe uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_deck public.decks := public.lock_my_deck(p_deck);
begin
  if v_deck.status <> 'matched' then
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

create or replace function public.close_deck(p_deck uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.lock_my_deck(p_deck);
  update public.decks set status = 'closed', resolved_at = coalesce(resolved_at, now())
  where id = p_deck and status = 'open';
end;
$$;

create or replace function public.enqueue_due_prompts(p_now timestamptz default now())
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_h record;
  v_count int := 0;
  v_members uuid[];
  v_day date;
begin
  for v_h in
    select h.*, (p_now at time zone h.timezone) as local_ts
    from public.households h
  loop
    v_members := public.household_others(v_h.id, null);

    -- The evening question, on cook-at-home days with no deck yet.
    v_day := public.due_slot(v_h.local_ts, v_h.prompt_time);
    if v_day is not null
       and v_h.last_prompt_on is distinct from v_day
       and public.is_cook_day(v_h.id, v_day)
       and not exists (select 1 from public.decks d
                       where d.household_id = v_h.id and d.for_date = v_day) then
      perform public.enqueue_push(v_members, 'prompt', '{}'::jsonb);
      update public.households set last_prompt_on = v_day where id = v_h.id;
      v_count := v_count + 1;
    end if;

    -- The follow-up, on cook-at-home days with no dinner yet.
    v_day := public.due_slot(v_h.local_ts, v_h.reminder_time);
    if v_day is not null
       and v_h.last_reminder_on is distinct from v_day
       and public.is_cook_day(v_h.id, v_day)
       and not exists (select 1 from public.meals m
                       where m.household_id = v_h.id and m.for_date = v_day) then
      perform public.enqueue_push(v_members, 'reminder', '{}'::jsonb);
      update public.households set last_reminder_on = v_day where id = v_h.id;
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end;
$$;

create or replace function public.enqueue_grocery_pushes()
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_batch public.grocery_add_batches;
  v_count int;
  v_item record;
  v_to uuid[];
  v_sent int := 0;
begin
  for v_batch in
    delete from public.grocery_add_batches
    where last_add_at < now() - interval '5 minutes'
    returning *
  loop
    select count(distinct coalesce(g.product_id::text, g.name)) into v_count
    from public.grocery_items g
    where g.id = any(v_batch.item_ids) and g.household_id = v_batch.household_id and g.cleared_at is null;
    continue when v_count = 0;

    select g.name as name_fr, p.name_en into v_item
    from public.grocery_items g left join public.products p on p.id = g.product_id
    where g.id = any(v_batch.item_ids) and g.household_id = v_batch.household_id and g.cleared_at is null
    limit 1;

    -- Not those looking at the list right now.
    select array_agg(u) into v_to
    from unnest(public.household_others(v_batch.household_id, v_batch.user_id)) u
    where not exists (select 1 from public.grocery_presence s
                      where s.user_id = u and s.seen_at > now() - interval '90 seconds');
    continue when v_to is null;

    perform public.enqueue_push(v_to, 'groceries_added', jsonb_build_object(
      'count', v_count,
      'item_fr', case when v_count = 1 then v_item.name_fr end,
      'item_en', case when v_count = 1 then coalesce(v_item.name_en, v_item.name_fr) end), v_batch.user_id);
    v_sent := v_sent + 1;
  end loop;
  return v_sent;
end;
$$;

create or replace function public.notify_meal(p_household uuid, p_kind text, p_recipe uuid, p_date date, p_to date default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_others uuid[] := public.household_others(p_household, auth.uid());
  v_recipe public.recipes;
begin
  if v_others is null then
    return;
  end if;
  select * into v_recipe from public.recipes where id = p_recipe;
  perform public.enqueue_push(v_others, p_kind, jsonb_strip_nulls(jsonb_build_object(
    'recipe_en', public.recipe_title(v_recipe, 'en'),
    'recipe_fr', public.recipe_title(v_recipe, 'fr'),
    'date', p_date,
    'to_date', p_to,
    'today', public.household_today(p_household))), auth.uid());
end;
$$;

create or replace function public.nudge(p_deck uuid)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_deck public.decks;
  v_targets uuid[];
begin
  select * into v_deck from public.decks where id = p_deck;
  if not found or not public.is_member(v_deck.household_id) or v_deck.status <> 'open' then
    return false;
  end if;

  select array_agg(u) into v_targets
  from unnest(v_deck.who_eating) as u
  left join public.deck_members dm on dm.deck_id = p_deck and dm.user_id = u
  where u <> auth.uid()
    and dm.finished_at is null
    and (dm.nudged_at is null or dm.nudged_at < now() - interval '5 minutes');

  if v_targets is null then
    return false;
  end if;

  insert into public.deck_members (deck_id, user_id, nudged_at)
  select p_deck, u, now() from unnest(v_targets) as u
  on conflict (deck_id, user_id) do update set nudged_at = now();

  perform public.enqueue_push(v_targets, 'nudge', jsonb_build_object('deck_id', p_deck), auth.uid());
  return true;
end;
$$;

create or replace function public.on_swipe()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_deck public.decks;
  v_cards int;
  v_done int;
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
    perform public.enqueue_push(
      array(select u from unnest(v_deck.who_eating) as u
            where u <> new.user_id
              and not exists (select 1 from public.deck_members dm
                              where dm.deck_id = new.deck_id and dm.user_id = u
                                and dm.finished_at is not null)),
      'partner_finished', jsonb_build_object('deck_id', new.deck_id), new.user_id);
    perform public.resolve_deck(new.deck_id);
  end if;
  return new;
end;
$$;

create or replace function public.redeem_invite(p_code text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_invite public.invites;
  v_others uuid[];
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  select * into v_invite from public.invites
  where code = upper(trim(p_code))
  for update;

  if not found or v_invite.used_by is not null or v_invite.expires_at <= now() then
    raise exception 'invalid_invite';
  end if;
  if exists (select 1 from public.household_members where user_id = v_uid) then
    raise exception 'already_in_household';
  end if;

  v_others := public.household_others(v_invite.household_id, v_uid);

  insert into public.household_members (household_id, user_id) values (v_invite.household_id, v_uid);

  update public.invites set used_by = v_uid, used_at = now() where code = v_invite.code;

  perform public.enqueue_push(v_others, 'partner_joined', '{}'::jsonb, v_uid);

  return v_invite.household_id;
end;
$$;
