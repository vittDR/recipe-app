-- Fixes from docs/DB-AUDIT-2026-12.md that need no app change. Each section
-- names its finding. What the apps and edge functions read keeps its shape:
-- same columns, same RPC results.

-- ---------------------------------------------------------------------------
-- S1. A household's time zone must be one Postgres knows: one bad value made
-- enqueue_due_prompts raise for every household.
-- ---------------------------------------------------------------------------

create or replace function public.check_household_timezone()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform now() at time zone new.timezone;
  return new;
exception when invalid_parameter_value then
  raise exception 'invalid_timezone' using errcode = 'check_violation';
end;
$$;
revoke execute on function public.check_household_timezone() from public, anon, authenticated;

drop trigger if exists households_timezone_check on public.households;
create trigger households_timezone_check
  before insert or update of timezone on public.households
  for each row execute function public.check_household_timezone();

-- ---------------------------------------------------------------------------
-- S2. Prompts and reminders in one set-based statement instead of a loop with
-- a few queries per household. Same rules as the loop in
-- 20270106000002_sql_helpers.sql: the latest slot (due_slot), sent within two hours, once a day, only on cook-at-home days, and
-- not when the evening already has a deck (prompt) or a dinner (reminder).
-- Overlapping runs skip instead of sending twice.
-- ---------------------------------------------------------------------------

create or replace function public.enqueue_due_prompts(p_now timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count int;
begin
  if not pg_try_advisory_xact_lock(hashtext('public.enqueue_due_prompts')) then
    return 0;
  end if;

  with slots as (
    -- due_slot() (20270106000002_sql_helpers.sql): the evening due at local time, for two hours.
    select h.id, h.name, k.kind, k.day
    from public.households h
    cross join lateral (values
      ('prompt', public.due_slot(p_now at time zone h.timezone, h.prompt_time), h.last_prompt_on),
      ('reminder', public.due_slot(p_now at time zone h.timezone, h.reminder_time), h.last_reminder_on)
    ) as k(kind, day, last_on)
    where k.day is not null
      and k.last_on is distinct from k.day
  ), due as (
    select s.* from slots s
    where public.is_cook_day(s.id, s.day)
      and case s.kind
            when 'prompt' then not exists (
              select 1 from public.decks d where d.household_id = s.id and d.for_date = s.day)
            else not exists (
              select 1 from public.meals m where m.household_id = s.id and m.for_date = s.day)
          end
  ), marked as (
    -- One update per household: a row can't be updated twice in one statement.
    update public.households h
       set last_prompt_on = coalesce(x.prompt_day, h.last_prompt_on),
           last_reminder_on = coalesce(x.reminder_day, h.last_reminder_on)
      from (select id,
                   max(day) filter (where kind = 'prompt') as prompt_day,
                   max(day) filter (where kind = 'reminder') as reminder_day
              from due group by id) x
     where h.id = x.id
  ), pushed as (
    -- As enqueue_push(): members who allow it, with the household's name.
    insert into public.push_outbox (user_id, kind, payload)
    select m.user_id, d.kind, jsonb_strip_nulls(jsonb_build_object('household', d.name))
    from due d
    join public.household_members m on m.household_id = d.id
    join public.profiles p on p.id = m.user_id
    where p.push_enabled and not (d.kind = any (p.push_muted))
  )
  select count(*)::int into v_count from due;
  return v_count;
end;
$$;
revoke execute on function public.enqueue_due_prompts(timestamptz) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- S6, S7. Row-level security evaluated once per query, not once per row:
-- auth.uid() and my_household_id() wrapped in a select, one permissive policy
-- per action, and recipe lines carrying their recipe's household.
-- ---------------------------------------------------------------------------

-- profiles
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid())
         or id in (select m.user_id from public.household_members m
                   where m.household_id = (select public.my_household_id())));
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- households
drop policy if exists households_delete on public.households;
create policy households_delete on public.households for delete to authenticated
  using (owner_id = (select auth.uid()));

-- invites
drop policy if exists invites_select on public.invites;
create policy invites_select on public.invites for select to authenticated
  using (created_by = (select auth.uid()));

-- member_goals: the person writes theirs; the household reads them.
drop policy if exists goals_all on public.member_goals;
drop policy if exists goals_household_select on public.member_goals;
drop policy if exists goals_select on public.member_goals;
create policy goals_select on public.member_goals for select to authenticated
  using (user_id = (select auth.uid())
         or user_id in (select m.user_id from public.household_members m
                        where m.household_id = (select public.my_household_id())));
drop policy if exists goals_insert on public.member_goals;
create policy goals_insert on public.member_goals for insert to authenticated
  with check (user_id = (select auth.uid()));
drop policy if exists goals_update on public.member_goals;
create policy goals_update on public.member_goals for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists goals_delete on public.member_goals;
create policy goals_delete on public.member_goals for delete to authenticated
  using (user_id = (select auth.uid()));

-- taste_rules: the person's own; diets and nevers readable by the household.
drop policy if exists taste_all on public.taste_rules;
drop policy if exists taste_rules_household_read on public.taste_rules;
drop policy if exists taste_rules_select on public.taste_rules;
create policy taste_rules_select on public.taste_rules for select to authenticated
  using (user_id = (select auth.uid())
         or (kind in ('diet', 'never')
             and user_id in (select m.user_id from public.household_members m
                             where m.household_id = (select public.my_household_id()))));
drop policy if exists taste_rules_insert on public.taste_rules;
create policy taste_rules_insert on public.taste_rules for insert to authenticated
  with check (user_id = (select auth.uid()));
drop policy if exists taste_rules_update on public.taste_rules;
create policy taste_rules_update on public.taste_rules for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists taste_rules_delete on public.taste_rules;
create policy taste_rules_delete on public.taste_rules for delete to authenticated
  using (user_id = (select auth.uid()));

-- push, presence
drop policy if exists push_subscriptions_all on public.push_subscriptions;
create policy push_subscriptions_all on public.push_subscriptions for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists push_devices_all on public.push_devices;
create policy push_devices_all on public.push_devices for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists grocery_presence_own on public.grocery_presence;
create policy grocery_presence_own on public.grocery_presence for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- member_portions: one policy (own, or any in the household's decks).
drop policy if exists portions_select on public.member_portions;
drop policy if exists portions_household_select on public.member_portions;
create policy portions_select on public.member_portions for select to authenticated
  using (user_id = (select auth.uid())
         or deck_id in (select d.id from public.decks d
                        where d.household_id = (select public.my_household_id())));

-- recipe_ingredients: the recipe's household on the line (M1's ingredient_id
-- with it, see below), so policies compare a column instead of joining.
alter table public.recipe_ingredients
  add column if not exists household_id uuid references public.households (id) on delete cascade,
  add column if not exists ingredient_id uuid references public.ingredient_catalog (id) on update cascade on delete set null;

create or replace function public.recipe_ingredient_refs()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Never from the client: always the recipe's household and the catalogue's entry.
  new.household_id := (select r.household_id from public.recipes r where r.id = new.recipe_id);
  new.ingredient_id := (select c.id from public.ingredient_catalog c where c.name = lower(trim(new.name)));
  return new;
end;
$$;
revoke execute on function public.recipe_ingredient_refs() from public, anon, authenticated;

drop trigger if exists recipe_ingredients_refs on public.recipe_ingredients;
create trigger recipe_ingredients_refs
  before insert or update of recipe_id, name, household_id, ingredient_id on public.recipe_ingredients
  for each row execute function public.recipe_ingredient_refs();

drop policy if exists ingredients_select on public.recipe_ingredients;
drop policy if exists ingredients_write on public.recipe_ingredients;
create policy ingredients_select on public.recipe_ingredients for select to authenticated
  using (household_id is null or household_id = (select public.my_household_id()));
drop policy if exists ingredients_insert on public.recipe_ingredients;
create policy ingredients_insert on public.recipe_ingredients for insert to authenticated
  with check (household_id = (select public.my_household_id()));
drop policy if exists ingredients_update on public.recipe_ingredients;
create policy ingredients_update on public.recipe_ingredients for update to authenticated
  using (household_id = (select public.my_household_id()))
  with check (household_id = (select public.my_household_id()));
drop policy if exists ingredients_delete on public.recipe_ingredients;
create policy ingredients_delete on public.recipe_ingredients for delete to authenticated
  using (household_id = (select public.my_household_id()));

-- library_recipes: my_household_id() once per query.
create or replace view public.library_recipes
with (security_invoker = true)
as
  select r.* from public.recipes r
  where r.household_id = (select public.my_household_id())
     or (r.household_id is null and r.collection <> 'web' and not exists (
           select 1 from public.recipes c
           where c.copied_from = r.id and c.household_id = (select public.my_household_id())));

-- ---------------------------------------------------------------------------
-- S9. Recipe lines clear their recipe's classification once per statement,
-- not once per line (a bulk update rewrote each recipe ~13 times). Changes to
-- household_id / ingredient_id alone, which the classification doesn't read,
-- leave it.
-- ---------------------------------------------------------------------------

create or replace function public.clear_classification_for_lines()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    update public.recipes r set classification = null, classified_with = null
    where r.classification is not null and r.id in (select n.recipe_id from new_rows n);
  elsif tg_op = 'DELETE' then
    update public.recipes r set classification = null, classified_with = null
    where r.classification is not null and r.id in (select o.recipe_id from old_rows o);
  else
    update public.recipes r set classification = null, classified_with = null
    where r.classification is not null and r.id in (
      select x.recipe_id
      from new_rows n join old_rows o on o.id = n.id
      cross join lateral (values (n.recipe_id), (o.recipe_id)) as x(recipe_id)
      where (to_jsonb(n) - 'household_id' - 'ingredient_id')
            is distinct from (to_jsonb(o) - 'household_id' - 'ingredient_id'));
  end if;
  return null;
end;
$$;
revoke execute on function public.clear_classification_for_lines() from public, anon, authenticated;

drop trigger if exists recipe_ingredients_classification_stale on public.recipe_ingredients;
drop trigger if exists recipe_ingredients_classification_stale_ins on public.recipe_ingredients;
drop trigger if exists recipe_ingredients_classification_stale_upd on public.recipe_ingredients;
drop trigger if exists recipe_ingredients_classification_stale_del on public.recipe_ingredients;
create trigger recipe_ingredients_classification_stale_ins
  after insert on public.recipe_ingredients referencing new table as new_rows
  for each statement execute function public.clear_classification_for_lines();
create trigger recipe_ingredients_classification_stale_upd
  after update on public.recipe_ingredients referencing old table as old_rows new table as new_rows
  for each statement execute function public.clear_classification_for_lines();
create trigger recipe_ingredients_classification_stale_del
  after delete on public.recipe_ingredients referencing old table as old_rows
  for each statement execute function public.clear_classification_for_lines();

-- Backfill (after the triggers above, so it leaves classifications alone).
update public.recipe_ingredients i
   set household_id = r.household_id
  from public.recipes r
 where r.id = i.recipe_id;

-- ---------------------------------------------------------------------------
-- S8, S10. Indexes on the foreign keys that cascades and lookups use.
-- ---------------------------------------------------------------------------

create index if not exists swipes_recipe on public.swipes (recipe_id);
create index if not exists deck_cards_recipe on public.deck_cards (recipe_id);
create index if not exists deck_members_user on public.deck_members (user_id);
create index if not exists member_portions_recipe on public.member_portions (recipe_id);
create index if not exists member_portions_user on public.member_portions (user_id);
create index if not exists taste_signals_recipe on public.taste_signals (recipe_id) where recipe_id is not null;
create index if not exists taste_signals_other_recipe on public.taste_signals (other_recipe_id) where other_recipe_id is not null;
create index if not exists taste_signals_deck on public.taste_signals (deck_id) where deck_id is not null;
create index if not exists taste_signals_meal on public.taste_signals (meal_id) where meal_id is not null;
create index if not exists meals_recipe on public.meals (recipe_id);
create index if not exists meals_deck on public.meals (deck_id) where deck_id is not null;
create index if not exists decks_matched_recipe on public.decks (matched_recipe_id) where matched_recipe_id is not null;
create index if not exists grocery_items_recipe on public.grocery_items (recipe_id) where recipe_id is not null;
create index if not exists grocery_items_store on public.grocery_items (store_id) where store_id is not null;
create index if not exists household_products_product on public.household_products (product_id);
create index if not exists household_products_store on public.household_products (store_id) where store_id is not null;
create index if not exists household_recipes_recipe on public.household_recipes (recipe_id);
create index if not exists household_staples_product on public.household_staples (product_id);
create index if not exists household_staple_skips_product on public.household_staple_skips (product_id);
create index if not exists plan_days_recipe on public.plan_days (recipe_id) where recipe_id is not null;
create index if not exists recipes_copied_from on public.recipes (copied_from) where copied_from is not null;
create index if not exists recipe_ingredients_product on public.recipe_ingredients (product_id) where product_id is not null;
create index if not exists recipe_ingredients_ingredient on public.recipe_ingredients (ingredient_id) where ingredient_id is not null;
create index if not exists taste_rules_product on public.taste_rules (product_id) where product_id is not null;
create index if not exists push_outbox_user on public.push_outbox (user_id);
create index if not exists invites_household on public.invites (household_id);
create index if not exists households_owner on public.households (owner_id);
create index if not exists grocery_add_batches_last_add on public.grocery_add_batches (last_add_at);

-- ---------------------------------------------------------------------------
-- S3. Other households' answers per dish from a snapshot refreshed hourly,
-- instead of reading every user's whole history on every deal. Each person's
-- part depends only on their own answers, so leaving the eaters out is the
-- snapshot's total minus their parts: the same numbers as before, an hour old
-- at most.
-- ---------------------------------------------------------------------------

create table if not exists public.population_contributions (
  recipe_id uuid not null references public.recipes (id) on update cascade on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  s double precision not null,
  w double precision not null,
  primary key (recipe_id, user_id)
);
create index if not exists population_contributions_user on public.population_contributions (user_id);
alter table public.population_contributions enable row level security;

create table if not exists public.population_totals (
  recipe_id uuid primary key references public.recipes (id) on update cascade on delete cascade,
  s double precision not null,
  w double precision not null,
  users int not null,
  refreshed_at timestamptz not null default now()
);
alter table public.population_totals enable row level security;
revoke all on public.population_contributions, public.population_totals from anon, authenticated;

create or replace function public.refresh_population_stats()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count int;
begin
  if not pg_try_advisory_xact_lock(hashtext('public.refresh_population_stats')) then
    return 0;
  end if;
  delete from public.population_contributions;
  insert into public.population_contributions (recipe_id, user_id, s, w)
  with answers as (
    select t.user_id, t.recipe_id,
      case t.value when 'pass' then 0 when 'sometimes' then 1 when 'yes' then 3 when 'must' then 4 end::double precision as y,
      1::double precision as w
    from public.taste_signals t where t.kind = 'starter'
    union all
    select t.user_id, t.recipe_id,
      case t.value when 'loved' then 4 when 'fine' then 2.5 when 'not_again' then 0 end::double precision, 1
    from public.taste_signals t where t.kind = 'rating'
    union all
    select s.user_id, s.recipe_id, case s.verdict::text when 'yes' then 3 when 'must' then 4 else 0 end::double precision, 0.5
    from public.swipes s
    where s.verdict::text <> 'pass'
      or exists (select 1 from public.taste_signals t
        where t.kind = 'reason' and t.value = 'not_for_me'
          and t.user_id = s.user_id and t.deck_id = s.deck_id and t.recipe_id = s.recipe_id)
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

  delete from public.population_totals;
  insert into public.population_totals (recipe_id, s, w, users)
  select recipe_id, sum(s), sum(w), count(*) from public.population_contributions group by recipe_id;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke execute on function public.refresh_population_stats() from public, anon, authenticated;

create or replace function public.population_answers(p_exclude uuid[])
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(t.recipe_id, jsonb_build_array(
           round((t.s - coalesce(x.s, 0))::numeric, 3), round((t.w - coalesce(x.w, 0))::numeric, 3))), '{}'::jsonb)
  from public.population_totals t
  left join (
    select c.recipe_id, sum(c.s) as s, sum(c.w) as w, count(*) as users
    from public.population_contributions c
    where c.user_id = any (coalesce(p_exclude, '{}'))
    group by c.recipe_id
  ) x on x.recipe_id = t.recipe_id
  where t.users - coalesce(x.users, 0) > 0;
$$;
revoke all on function public.population_answers(uuid[]) from public, anon, authenticated;
grant execute on function public.population_answers(uuid[]) to service_role;

select public.refresh_population_stats();

-- ---------------------------------------------------------------------------
-- S5. catalog_version() reads stored fingerprints instead of hashing three
-- tables on every call. They're the same md5s as before, recomputed when a
-- statement changes a shared row, so stored classifications stay valid.
-- ---------------------------------------------------------------------------

create table if not exists public.catalog_meta (
  name text primary key check (name in ('products', 'ingredients', 'tags')),
  version text not null,
  changed_at timestamptz not null default now()
);
alter table public.catalog_meta enable row level security;
drop policy if exists catalog_meta_read on public.catalog_meta;
create policy catalog_meta_read on public.catalog_meta for select using (true);
grant select on public.catalog_meta to anon, authenticated;
revoke insert, update, delete, truncate on public.catalog_meta from anon, authenticated;

create or replace function public.refresh_catalog_meta(p_name text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.catalog_meta (name, version, changed_at)
  select p_name, case p_name
    when 'products' then md5(coalesce((select string_agg(p::text, '|' order by p.id)
                                       from public.products p where p.household_id is null), ''))
    when 'ingredients' then md5(coalesce((select string_agg(c::text, '|' order by c.name)
                                          from public.ingredient_catalog c), ''))
    when 'tags' then md5(coalesce((select string_agg(t::text, '|' order by t.id)
                                   from public.tag_catalog t where t.household_id is null), ''))
  end, now()
  on conflict (name) do update set version = excluded.version, changed_at = excluded.changed_at
  where public.catalog_meta.version is distinct from excluded.version;
$$;
revoke execute on function public.refresh_catalog_meta(text) from public, anon, authenticated;

-- Any change: ingredient_catalog is all shared.
create or replace function public.catalog_touch()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.refresh_catalog_meta(tg_argv[0]);
  return null;
end;
$$;

-- products and tag_catalog: only when a shared row (household_id is null) changed.
create or replace function public.catalog_touch_shared()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shared boolean := false;
begin
  if tg_op in ('INSERT', 'UPDATE') then
    if exists (select 1 from new_rows n where n.household_id is null) then v_shared := true; end if;
  end if;
  if not v_shared and tg_op in ('UPDATE', 'DELETE') then
    if exists (select 1 from old_rows o where o.household_id is null) then v_shared := true; end if;
  end if;
  if v_shared then
    perform public.refresh_catalog_meta(tg_argv[0]);
  end if;
  return null;
end;
$$;
revoke execute on function public.catalog_touch(), public.catalog_touch_shared() from public, anon, authenticated;

drop trigger if exists ingredient_catalog_version on public.ingredient_catalog;
create trigger ingredient_catalog_version
  after insert or update or delete or truncate on public.ingredient_catalog
  for each statement execute function public.catalog_touch('ingredients');

do $$
declare
  t text;
  n text;
begin
  foreach t in array array['products', 'tag_catalog'] loop
    n := case t when 'products' then 'products' else 'tags' end;
    execute format('drop trigger if exists %1$s_version_ins on public.%1$s', t);
    execute format('drop trigger if exists %1$s_version_upd on public.%1$s', t);
    execute format('drop trigger if exists %1$s_version_del on public.%1$s', t);
    execute format('drop trigger if exists %1$s_version_trunc on public.%1$s', t);
    execute format('create trigger %1$s_version_ins after insert on public.%1$s referencing new table as new_rows
                    for each statement execute function public.catalog_touch_shared(%2$L)', t, n);
    execute format('create trigger %1$s_version_upd after update on public.%1$s referencing old table as old_rows new table as new_rows
                    for each statement execute function public.catalog_touch_shared(%2$L)', t, n);
    execute format('create trigger %1$s_version_del after delete on public.%1$s referencing old table as old_rows
                    for each statement execute function public.catalog_touch_shared(%2$L)', t, n);
    execute format('create trigger %1$s_version_trunc after truncate on public.%1$s
                    for each statement execute function public.catalog_touch(%2$L)', t, n);
  end loop;
end;
$$;

select public.refresh_catalog_meta('products'), public.refresh_catalog_meta('ingredients'), public.refresh_catalog_meta('tags');

create or replace function public.catalog_version()
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'products', (select m.version from public.catalog_meta m where m.name = 'products'),
    'ingredients', (select m.version from public.catalog_meta m where m.name = 'ingredients'),
    'tags', (select m.version from public.catalog_meta m where m.name = 'tags'));
$$;

-- ---------------------------------------------------------------------------
-- L1, L2. Retention: sent pushes after 14 days, the AI cache after 90 days,
-- the cards and portions of decks over 180 days old (swipes, the learning
-- signal, stay). Daily.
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
  return jsonb_build_object('push_outbox', v_push, 'ai_cache', v_ai, 'deck_cards', v_cards, 'member_portions', v_portions);
end;
$$;
revoke execute on function public.purge_stale_rows() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('dineamite-purge-stale', '41 3 * * *', 'select public.purge_stale_rows()');
    perform cron.schedule('dineamite-population-stats', '7 * * * *', 'select public.refresh_population_stats()');
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- L3. updated_at kept up to date: on recipes when the recipe itself changes
-- (not its derived classification), on member_goals on any change.
-- ---------------------------------------------------------------------------

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  -- tg_argv: columns whose change alone doesn't count. updated_at never counts,
  -- nor do generated columns (not computed yet in a BEFORE trigger's new row).
  v_skip text[] := array['updated_at'] || coalesce(tg_argv, '{}') || array(
    select a.attname::text from pg_catalog.pg_attribute a
    where a.attrelid = tg_relid and a.attnum > 0 and a.attgenerated <> '');
begin
  if (to_jsonb(new) - v_skip) is distinct from (to_jsonb(old) - v_skip) then
    new.updated_at := now();
  end if;
  return new;
end;
$$;
revoke execute on function public.set_updated_at() from public, anon, authenticated;

drop trigger if exists recipes_updated_at on public.recipes;
create trigger recipes_updated_at before update on public.recipes
  for each row execute function public.set_updated_at('classification', 'classified_with');
drop trigger if exists member_goals_updated_at on public.member_goals;
create trigger member_goals_updated_at before update on public.member_goals
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- G2, G4. Regions and languages as reference tables instead of CHECK lists
-- repeated across tables. Adding one is an insert.
-- ---------------------------------------------------------------------------

create table if not exists public.regions (
  code text primary key,
  name_en text not null,
  name_fr text not null,
  measure_system text not null check (measure_system in ('metric', 'us')),
  position int not null
);
alter table public.regions enable row level security;
drop policy if exists regions_read on public.regions;
create policy regions_read on public.regions for select using (true);
grant select on public.regions to anon, authenticated;
insert into public.regions (code, name_en, name_fr, measure_system, position) values
  ('eu', 'Europe', 'Europe', 'metric', 1),
  ('us', 'United States', 'États-Unis', 'us', 2)
on conflict (code) do update set name_en = excluded.name_en, name_fr = excluded.name_fr,
  measure_system = excluded.measure_system, position = excluded.position;

alter table public.households drop constraint if exists households_region_check;
alter table public.households drop constraint if exists households_region_fkey;
alter table public.households add constraint households_region_fkey
  foreign key (region) references public.regions (code) on update cascade;
alter table public.allergen_regions drop constraint if exists allergen_regions_region_check;
alter table public.allergen_regions drop constraint if exists allergen_regions_region_fkey;
alter table public.allergen_regions add constraint allergen_regions_region_fkey
  foreign key (region) references public.regions (code) on update cascade on delete cascade;

-- Languages: recipes may be written in any; people choose among those the
-- app's interface is translated into (ui).
create table if not exists public.locales (
  code text primary key check (code ~ '^[a-z]{2}(-[A-Z]{2})?$'),
  name text not null,
  ui boolean not null default false,
  position int not null
);
alter table public.locales enable row level security;
drop policy if exists locales_read on public.locales;
create policy locales_read on public.locales for select using (true);
grant select on public.locales to anon, authenticated;
insert into public.locales (code, name, ui, position) values
  ('en', 'English', true, 1), ('fr', 'Français', true, 2), ('it', 'Italiano', false, 3)
on conflict (code) do update set name = excluded.name, ui = excluded.ui, position = excluded.position;

alter table public.recipes drop constraint if exists recipes_language_check;
alter table public.recipes drop constraint if exists recipes_language_fkey;
alter table public.recipes add constraint recipes_language_fkey
  foreign key (language) references public.locales (code) on update cascade;
alter table public.profiles drop constraint if exists profiles_locale_check;
alter table public.profiles drop constraint if exists profiles_locale_fkey;
alter table public.profiles add constraint profiles_locale_fkey
  foreign key (locale) references public.locales (code) on update cascade;

create or replace function public.check_profile_locale()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.locales l where l.code = new.locale and l.ui) then
    raise exception 'unsupported_locale' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
revoke execute on function public.check_profile_locale() from public, anon, authenticated;
drop trigger if exists profiles_locale_check on public.profiles;
create trigger profiles_locale_check before insert or update of locale on public.profiles
  for each row execute function public.check_profile_locale();

-- ---------------------------------------------------------------------------
-- §5. Function grants: trigger functions aren't API, and the membership
-- helpers aren't for signed-out callers.
-- ---------------------------------------------------------------------------

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.on_swipe()', 'public.recipe_ingredient_product()', 'public.clear_recipe_classification()',
    'public.on_grocery_item_added()', 'public.household_recipes_stamp()', 'public.meals_reset_listed()',
    'public.check_household_equipment()', 'public.rls_auto_enable()'] loop
    if to_regprocedure(f) is not null then
      begin
        execute format('revoke execute on function %s from public, anon, authenticated', f);
      exception when insufficient_privilege then
        raise notice 'not the owner of %, left as it is', f;
      end;
    end if;
  end loop;
  foreach f in array array[
    'public.is_member(uuid)', 'public.is_owner(uuid)', 'public.shares_household(uuid)', 'public.my_household_id()'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end;
$$;
