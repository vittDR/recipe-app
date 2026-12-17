-- Production audit (docs/AUDIT-2026-12-production.md), performance and upkeep:
--
--  1. Indexes on the foreign keys that deletes walk (2.7), and on
--     recipe_ingredients.household_id, which RLS filters on.
--  2. refresh_population_stats() works only on what changed (2.6): the people
--     whose quiz answers, ratings, pass reasons or swipes changed since the
--     last run, and the dishes whose contributions went. Triggers note them in
--     population_pending; the result is the full rebuild's.
--  3. purge_stale_rows() also drops pg_cron's run history past 7 days (about
--     3,000 rows a day) and failed invite codes past a day (6).
--  4. reset_test_account() also forgets the account's devices, failed invite
--     codes, and its name on a real household's ratings and list lines (6).

-- ---------------------------------------------------------------------------
-- 1. Indexes
-- ---------------------------------------------------------------------------

-- Partial where the column is mostly empty: a delete looks up a value, never null.
create index if not exists grocery_items_added_by on public.grocery_items (added_by) where added_by is not null;
create index if not exists grocery_items_checked_by on public.grocery_items (checked_by) where checked_by is not null;
-- grocery_items_product covers only live lines, by household first.
create index if not exists grocery_items_product_id on public.grocery_items (product_id);
create index if not exists recipes_created_by on public.recipes (created_by) where created_by is not null;
create index if not exists products_created_by on public.products (created_by) where created_by is not null;
create index if not exists decks_started_by on public.decks (started_by) where started_by is not null;
create index if not exists household_recipes_rated_by on public.household_recipes (rated_by) where rated_by is not null;
create index if not exists invites_created_by on public.invites (created_by);
create index if not exists invites_used_by on public.invites (used_by) where used_by is not null;
create index if not exists recipe_ingredients_household on public.recipe_ingredients (household_id) where household_id is not null;

-- ---------------------------------------------------------------------------
-- 2. Population statistics, incrementally
-- ---------------------------------------------------------------------------

-- What changed since the last refresh: a person (their answers changed, so
-- their mean and every one of their contributions may have), or a dish (a
-- contribution to it went with its person or its recipe). Kept by triggers,
-- emptied by refresh_population_stats(). An append-only log, so a swipe never
-- waits on the refresh. To rebuild everything:
--   insert into public.population_pending (user_id) select id from public.profiles;
create table if not exists public.population_pending (
  user_id uuid,
  recipe_id uuid,
  noted_at timestamptz not null default now(),
  check ((user_id is null) <> (recipe_id is null))
);
alter table public.population_pending enable row level security;
revoke all on public.population_pending from anon, authenticated;
comment on table public.population_pending is
  'People and dishes whose population statistics changed since the last refresh_population_stats().';

-- Statement triggers with transition tables: one insert per statement.
create or replace function public.note_population_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_table_name = 'population_contributions' then
    insert into public.population_pending (recipe_id) select distinct recipe_id from old_rows;
    return null;
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    if tg_table_name = 'taste_signals' then
      insert into public.population_pending (user_id)
      select distinct user_id from new_rows where kind in ('starter', 'rating', 'reason');
    else
      insert into public.population_pending (user_id) select distinct user_id from new_rows;
    end if;
  end if;
  if tg_op in ('UPDATE', 'DELETE') then
    if tg_table_name = 'taste_signals' then
      insert into public.population_pending (user_id)
      select distinct user_id from old_rows where kind in ('starter', 'rating', 'reason');
    else
      insert into public.population_pending (user_id) select distinct user_id from old_rows;
    end if;
  end if;
  return null;
end;
$$;
revoke execute on function public.note_population_change() from public, anon, authenticated;

do $$
declare
  t text;
begin
  foreach t in array array['taste_signals', 'swipes'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_population_insert', t);
    execute format('create trigger %I after insert on public.%I referencing new table as new_rows
                    for each statement execute function public.note_population_change()', t || '_population_insert', t);
    execute format('drop trigger if exists %I on public.%I', t || '_population_update', t);
    execute format('create trigger %I after update on public.%I referencing old table as old_rows new table as new_rows
                    for each statement execute function public.note_population_change()', t || '_population_update', t);
    execute format('drop trigger if exists %I on public.%I', t || '_population_delete', t);
    execute format('create trigger %I after delete on public.%I referencing old table as old_rows
                    for each statement execute function public.note_population_change()', t || '_population_delete', t);
  end loop;
end;
$$;
-- A contribution deleted by a cascade (a person's account, a recipe) leaves its dish's total to redo.
drop trigger if exists population_contributions_delete on public.population_contributions;
create trigger population_contributions_delete after delete on public.population_contributions
  referencing old table as old_rows
  for each statement execute function public.note_population_change();

-- Everyone, once: changes before this migration weren't noted.
insert into public.population_pending (user_id)
select user_id from public.population_contributions
union select user_id from public.taste_signals where kind in ('starter', 'rating', 'reason')
union select user_id from public.swipes;

-- The same rows as the full rebuild (each person's contributions depend only on
-- their own answers, each dish's total only on its contributions), for the
-- people and dishes noted since the last run. Not tracked: a household recipe's
-- copied_from changing (nothing changes it); rebuild everything if it ever does.
create or replace function public.refresh_population_stats()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_users uuid[];
  v_recipes uuid[];
  v_count int;
begin
  if not pg_try_advisory_xact_lock(hashtext('public.refresh_population_stats')) then
    return 0;
  end if;

  with taken as (delete from public.population_pending where user_id is not null returning user_id)
  select array_agg(distinct user_id) into v_users from taken;

  if v_users is not null then
    -- Their old contributions go (the trigger notes those dishes), then come back from their answers.
    delete from public.population_contributions where user_id = any (v_users);

    insert into public.population_contributions (recipe_id, user_id, s, w)
    with answers as (
      select t.user_id, t.recipe_id,
        case t.value when 'pass' then 0 when 'sometimes' then 1 when 'yes' then 3 when 'must' then 4 end::double precision as y,
        1::double precision as w
      from public.taste_signals t where t.kind = 'starter' and t.user_id = any (v_users)
      union all
      select t.user_id, t.recipe_id,
        case t.value when 'loved' then 4 when 'fine' then 2.5 when 'not_again' then 0 end::double precision, 1
      from public.taste_signals t where t.kind = 'rating' and t.user_id = any (v_users)
      union all
      select s.user_id, s.recipe_id, case s.verdict::text when 'yes' then 3 when 'must' then 4 else 0 end::double precision, 0.5
      from public.swipes s
      where s.user_id = any (v_users)
        and (s.verdict::text <> 'pass'
          or exists (select 1 from public.taste_signals t
            where t.kind = 'reason' and t.value = 'not_for_me'
              and t.user_id = s.user_id and t.deck_id = s.deck_id and t.recipe_id = s.recipe_id))
    ), kept as (
      select a.user_id, coalesce(r.copied_from, r.id) as recipe_id, a.y, a.w,
        sum(a.w * a.y) over (partition by a.user_id) / sum(a.w) over (partition by a.user_id) as m,
        count(*) over (partition by a.user_id) as n
      from answers a
      join public.recipes r on r.id = a.recipe_id
      where a.y is not null
    )
    select k.recipe_id, k.user_id, sum(k.w * (k.y - k.m)), sum(k.w)
    from kept k join public.recipes r on r.id = k.recipe_id and r.household_id is null
    where k.n >= 5
    group by k.recipe_id, k.user_id;
  end if;

  -- The dishes to total again: those whose contributions went (noted above, or
  -- by a cascade since the last run) and those the people above contribute to now.
  with taken as (delete from public.population_pending where recipe_id is not null returning recipe_id)
  select array_agg(distinct x) into v_recipes
  from (select recipe_id as x from taken
        union select recipe_id from public.population_contributions where user_id = any (coalesce(v_users, '{}'))) d;
  if v_recipes is null then
    return 0;
  end if;

  delete from public.population_totals where recipe_id = any (v_recipes);
  insert into public.population_totals (recipe_id, s, w, users)
  select recipe_id, sum(s), sum(w), count(*) from public.population_contributions
  where recipe_id = any (v_recipes)
  group by recipe_id;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke execute on function public.refresh_population_stats() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Retention
-- ---------------------------------------------------------------------------

create or replace function public.purge_stale_rows()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_push int;
  v_ai int;
  v_cards int;
  v_portions int;
  v_attempts int;
  v_cron int;
begin
  delete from public.push_outbox where sent_at < now() - interval '14 days';
  get diagnostics v_push = row_count;
  delete from public.ai_cache where created_at < now() - interval '90 days';
  get diagnostics v_ai = row_count;
  delete from public.member_portions p using public.decks d
   where d.id = p.deck_id and d.status <> 'open' and d.for_date < current_date - 180;
  get diagnostics v_portions = row_count;
  delete from public.deck_cards c using public.decks d
   where d.id = c.deck_id and d.status <> 'open' and d.for_date < current_date - 180;
  get diagnostics v_cards = row_count;
  delete from public.invite_attempts where attempted_at < now() - interval '1 day';
  get diagnostics v_attempts = row_count;
  -- pg_cron's run history, where pg_cron is installed.
  if to_regclass('cron.job_run_details') is not null then
    begin
      execute 'delete from cron.job_run_details where start_time < now() - interval ''7 days''';
      get diagnostics v_cron = row_count;
    exception when insufficient_privilege then
      raise notice 'cron.job_run_details not purged: %', sqlerrm;
    end;
  end if;
  return jsonb_build_object('push_outbox', v_push, 'ai_cache', v_ai, 'deck_cards', v_cards, 'member_portions', v_portions,
                            'invite_attempts', v_attempts, 'cron_runs', v_cron);
end;
$$;
revoke execute on function public.purge_stale_rows() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Test accounts
-- ---------------------------------------------------------------------------

-- Who rated a dish changes only with the stars, except that the server (no
-- signed-in caller) may take the name off: reset_test_account() below.
create or replace function public.household_recipes_stamp()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  if new.stars is null then
    new.rated_by := null;
    new.rated_at := null;
  elsif tg_op = 'INSERT' or new.stars is distinct from old.stars then
    new.rated_by := coalesce(auth.uid(), new.rated_by);
    new.rated_at := now();
  else
    if auth.uid() is not null or new.rated_by is not null then
      new.rated_by := old.rated_by;
    end if;
    new.rated_at := old.rated_at;
  end if;
  return new;
end;
$$;

create or replace function public.reset_test_account(p_user uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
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
  -- From a real household, just leave; its ratings and list lines stay, without the test account's name.
  perform public.leave_household_for(p_user);
  update public.household_recipes set rated_by = null where rated_by = p_user;
  update public.grocery_items set added_by = null where added_by = p_user;
  update public.grocery_items set checked_by = null where checked_by = p_user;

  delete from public.member_goals where user_id = p_user;
  delete from public.taste_rules where user_id = p_user;
  delete from public.member_allergies where user_id = p_user;
  delete from public.taste_signals where user_id = p_user;
  delete from public.swipes where user_id = p_user;
  delete from public.member_portions where user_id = p_user;
  delete from public.deck_members where user_id = p_user;
  delete from public.invites where created_by = p_user;
  delete from public.invite_attempts where user_id = p_user;
  delete from public.push_subscriptions where user_id = p_user;
  delete from public.push_devices where user_id = p_user;
  delete from public.push_outbox where user_id = p_user;
  delete from public.grocery_add_batches where user_id = p_user;
  delete from public.grocery_presence where user_id = p_user;

  update public.profiles set onboarded_at = null where id = p_user;
  return true;
end;
$$;
revoke execute on function public.reset_test_account(uuid) from public, anon, authenticated;
