-- Production audit (docs/AUDIT-2026-12-production.md), the database's share:
--
--  1. Functions made from now on are not executable by PUBLIC or anon unless
--     granted (3.1). tests/function_privileges_test.sql checks every security
--     definer function against an allowlist.
--  2. Invite codes (1.2): ten characters (about 50 bits, no modulo bias) and
--     ten failed tries an hour per person. redeem_invite() answers null for a
--     code that is wrong, expired or used, so the failed try it records is kept
--     (raising would roll it back); 'too_many_attempts' past the limit.
--     preview_invite(), which nothing calls and which named the household and
--     the inviter, is gone.
--  3. create_household() and redeem_invite() take a lock per person before
--     their "already in a household" check (3.2), so two at once can't both
--     pass it. Still one household per person through the apps (5.1 undecided).
--  4. grocery_items.added_by is whoever adds the line, checked_by whoever ticks
--     it (3.6). A household's market is one of its region's (3.6).
--  5. recipes.source_url is a web address; recipes.image_path one of the shapes
--     shared/lib/photoUrl.ts reads, a household's uploads under its own u/<id>/
--     (3.7).
--  6. Unused SQL (5.2): choose_match, copy_recipe, shares_household,
--     find_tag (product_keys stays: products.match_keys is generated from
--     it). The empty recipe-images bucket is removed where the project still
--     has it.

-- ---------------------------------------------------------------------------
-- 1. Default privileges
-- ---------------------------------------------------------------------------

-- Postgres grants EXECUTE to PUBLIC on every new function: only a revoke
-- without a schema removes that (a per-schema revoke can't undo a global
-- grant). The platform's per-schema grants to authenticated and service_role in
-- public stay; anon's goes. Functions in extensions (made by later CREATE
-- EXTENSIONs) keep PUBLIC's EXECUTE, as before.
alter default privileges revoke execute on functions from public;
alter default privileges in schema public revoke execute on functions from anon;
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'extensions') then
    execute 'alter default privileges in schema extensions grant execute on functions to public';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Invite codes
-- ---------------------------------------------------------------------------

-- Each code that didn't work, per person; redeem_invite() reads the last hour,
-- purge_stale_rows() drops the rest.
create table if not exists public.invite_attempts (
  user_id uuid not null references auth.users (id) on delete cascade,
  attempted_at timestamptz not null default now()
);
create index if not exists invite_attempts_user on public.invite_attempts (user_id, attempted_at);
alter table public.invite_attempts enable row level security;
revoke all on public.invite_attempts from anon, authenticated;
comment on table public.invite_attempts is
  'Failed invite codes per person (redeem_invite: 10 an hour). Kept a day (purge_stale_rows).';

-- Codes made before this stay valid until they expire (48 h).
alter table public.invites drop constraint if exists invites_code_check;
alter table public.invites add constraint invites_code_check
  check (code ~ '^([A-HJ-NP-Z2-9]{10}|[A-HJ-NP-Z2-9]{6})$');

-- Ten characters from 31 (no I, L, O, 0, 1): 31^10, about 8 * 10^14 codes.
-- A byte from 248 up is dropped (248 = 8 * 31), so every character is as likely.
create or replace function public.random_invite_code()
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_code text := '';
  v_bytes bytea;
  v_byte int;
begin
  while length(v_code) < 10 loop
    v_bytes := extensions.gen_random_bytes(16);
    for i in 0..15 loop
      v_byte := get_byte(v_bytes, i);
      if v_byte < 248 and length(v_code) < 10 then
        v_code := v_code || substr(v_alphabet, v_byte % 31 + 1, 1);
      end if;
    end loop;
  end loop;
  return v_code;
end;
$$;
revoke execute on function public.random_invite_code() from public, anon, authenticated;

drop function if exists public.preview_invite(text);

-- Null for a code that is wrong, expired or already used: the try is counted,
-- and a raise would undo that. Errors: not_authenticated, already_in_household
-- (checked first, so members can't test codes), too_many_attempts (10 failed
-- tries in the last hour).
create or replace function public.redeem_invite(p_code text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_invite public.invites;
  v_others uuid[];
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  -- One join or household creation per person at a time (create_household too).
  perform pg_advisory_xact_lock(hashtext('public.household_membership'), hashtext(v_uid::text));
  if exists (select 1 from public.household_members where user_id = v_uid) then
    raise exception 'already_in_household';
  end if;
  if (select count(*) from public.invite_attempts a
      where a.user_id = v_uid and a.attempted_at > now() - interval '1 hour') >= 10 then
    raise exception 'too_many_attempts';
  end if;

  select * into v_invite from public.invites
  where code = upper(regexp_replace(coalesce(p_code, ''), '[\s-]', '', 'g'))
  for update;
  if not found or v_invite.used_by is not null or v_invite.expires_at <= now() then
    insert into public.invite_attempts (user_id) values (v_uid);
    return null;
  end if;

  v_others := public.household_others(v_invite.household_id, v_uid);
  insert into public.household_members (household_id, user_id) values (v_invite.household_id, v_uid);
  update public.invites set used_by = v_uid, used_at = now() where code = v_invite.code;
  perform public.enqueue_push(v_others, 'partner_joined', '{}'::jsonb, v_uid);
  return v_invite.household_id;
end;
$$;
revoke execute on function public.redeem_invite(text) from public, anon;
grant execute on function public.redeem_invite(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. create_household: the same lock as redeem_invite
-- ---------------------------------------------------------------------------

create or replace function public.create_household(p_name text, p_timezone text default 'Europe/Paris', p_region text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_uid uuid := auth.uid();
  v_region text := coalesce(p_region, public.region_of_timezone(p_timezone));
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  perform pg_advisory_xact_lock(hashtext('public.household_membership'), hashtext(v_uid::text));
  if exists (select 1 from public.household_members where user_id = v_uid) then
    raise exception 'already_in_household';
  end if;
  if v_region not in ('eu', 'us') then
    raise exception 'unknown_region';
  end if;
  -- Validates the time zone name; raises on unknown zones.
  perform now() at time zone p_timezone;

  insert into public.households (name, owner_id, timezone, region)
  values (trim(p_name), v_uid, p_timezone, v_region)
  returning id into v_id;

  insert into public.household_members (household_id, user_id) values (v_id, v_uid);

  -- Cook at home every day until the couple says otherwise.
  insert into public.plan_days (household_id, weekday, cook_at_home)
  select v_id, d, true from generate_series(1, 7) as d;

  -- A few basics; the rest is learned (record_list_choices).
  insert into public.household_staples (household_id, product_id)
  select v_id, s from public.starter_staples() as s;

  insert into public.household_aisle_order (household_id, aisle, position)
  select v_id, a, row_number() over ()
  from unnest(enum_range(null::public.aisle)) as a;

  return v_id;
end;
$$;
revoke execute on function public.create_household(text, text, text) from public, anon;
grant execute on function public.create_household(text, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Who wrote a list line; a household's market
-- ---------------------------------------------------------------------------

-- A person adds lines as themselves. A tick names the caller or another member
-- of the line's household (undoing a removal puts the partner's tick back).
-- Without a signed-in caller (service role, cron, back office) anything goes,
-- as before. put_grocery_item() writes auth.uid() already.
create or replace function public.check_grocery_item_author()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.added_by := coalesce(new.added_by, v_uid);
    if new.added_by <> v_uid then
      raise exception 'added_by_not_caller' using errcode = '42501';
    end if;
  elsif new.added_by is distinct from old.added_by and new.added_by is not null then
    raise exception 'added_by_not_caller' using errcode = '42501';
  end if;
  if new.checked_by is not null and new.checked_by <> v_uid
     and (tg_op = 'INSERT' or new.checked_by is distinct from old.checked_by)
     and not exists (
       select 1 from public.household_members m
       where m.household_id = new.household_id and m.user_id = new.checked_by
     ) then
    raise exception 'checked_by_not_caller' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke execute on function public.check_grocery_item_author() from public, anon, authenticated;
drop trigger if exists grocery_items_author on public.grocery_items;
create trigger grocery_items_author
  before insert or update of added_by, checked_by on public.grocery_items
  for each row execute function public.check_grocery_item_author();

-- The market is one of the household's region's (prices are a market's, and a
-- US household reads US packs). A new household takes its time zone's market
-- when it's in its region (as before). The app changes the region on its own
-- (Us > Household): the market then follows, to the time zone's in the new
-- region, else none. Setting a market of another region is refused. A trigger
-- rather than a (market, region) foreign key, which would refuse that region
-- change instead.
create or replace function public.set_household_market()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.market is not null
     and exists (select 1 from public.markets m where m.code = new.market and m.region = new.region) then
    return new;
  end if;
  if (tg_op = 'INSERT' and new.market is null)
     or (tg_op = 'UPDATE' and new.region is distinct from old.region and new.market is not distinct from old.market) then
    select m.code into new.market from public.markets m
    where m.code = public.market_of_timezone(new.timezone) and m.region = new.region;
    return new;
  end if;
  if new.market is null then
    return new;
  end if;
  raise exception 'market_not_in_region' using errcode = '23514';
end;
$$;
revoke execute on function public.set_household_market() from public, anon, authenticated;
drop trigger if exists households_market on public.households;
create trigger households_market
  before insert or update of region, market on public.households
  for each row execute function public.set_household_market();

-- Households whose market is another region's: their time zone's in their region, else none.
update public.households h
set market = (select m.code from public.markets m
              where m.code = public.market_of_timezone(h.timezone) and m.region = h.region)
where h.market is not null
  and not exists (select 1 from public.markets m where m.code = h.market and m.region = h.region);

-- ---------------------------------------------------------------------------
-- 5. Addresses in recipes
-- ---------------------------------------------------------------------------

-- source_url is opened in the browser: a web address only. image_path is
-- shown as the photo (shared/lib/photoUrl.ts): a web address, a seed key, an
-- old /recipe-photos/ path, or a household's own upload, u/<household>/<file>
-- (the photo-upload function's keys). A key never holds '..' (a web address
-- may: photo..jpg). Checked when written, so rows
-- from before (none known) don't block other updates.
create or replace function public.check_recipe_addresses()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.source_url is not null
     and (tg_op = 'INSERT' or new.source_url is distinct from old.source_url)
     and new.source_url !~* '^https?://[^\s/]+[^\s]*$' then
    raise exception 'bad_source_url' using errcode = '23514';
  end if;
  if new.image_path is not null
     and (tg_op = 'INSERT' or new.image_path is distinct from old.image_path
          or new.household_id is distinct from old.household_id)
     and not (new.image_path ~* '^https?://[^\s/]+[^\s]*$'
              or (new.image_path !~ '\.\.'
                  and (new.image_path ~ '^seed/\S+$'
                       or new.image_path ~ '^/recipe-photos/\S+$'
                       or (new.household_id is not null
                           and new.image_path ~ ('^u/' || new.household_id::text || '/[^/\s]+$'))))) then
    raise exception 'bad_image_path' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke execute on function public.check_recipe_addresses() from public, anon, authenticated;
drop trigger if exists recipes_addresses on public.recipes;
create trigger recipes_addresses
  before insert or update of source_url, image_path, household_id on public.recipes
  for each row execute function public.check_recipe_addresses();

-- ---------------------------------------------------------------------------
-- 6. Unused SQL
-- ---------------------------------------------------------------------------

-- Nothing calls these (the apps, the edge functions, the scripts, the back
-- office or other SQL); only their own tests did. The recipe_ingredient_amounts
-- view stays: the back office lists it.
drop function if exists public.choose_match(uuid, uuid);
drop function if exists public.copy_recipe(uuid);
drop function if exists public.shares_household(uuid);
drop function if exists public.find_tag(uuid, text);

-- 20261027000004 makes the recipe-images bucket and 20261112000001 deletes it,
-- which newer projects refuse outside the Storage API: a new project keeps an
-- empty, private bucket. Remove it where that's allowed; otherwise it's
-- harmless (delete it in the dashboard).
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    begin
      perform set_config('storage.allow_delete_query', 'true', true);
      execute $q$
        delete from storage.buckets b
        where b.id = 'recipe-images'
          and not exists (select 1 from storage.objects o where o.bucket_id = b.id)
      $q$;
    exception when others then
      raise notice 'recipe-images bucket kept (delete it in the dashboard): %', sqlerrm;
    end;
  end if;
end;
$$;
