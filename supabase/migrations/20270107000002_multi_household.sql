-- A person can belong to more than one household; the app acts in one at a
-- time, their current household. Most people have one, and create_household /
-- redeem_invite still refuse a second ('already_in_household'): that check is
-- the one switch to lift once the app lets people pick a household. Nothing
-- else assumes a single membership any more.
--
-- - profiles.current_household_id, kept by a trigger on household_members
--   (joining makes it current; leaving falls back to another membership).
-- - my_household_id(), and so every policy and RPC, reads it.
-- - set_current_household(): switch, for a member.
-- - leave_household() leaves the current household only.
-- - enqueue_push(): one push per person, named after the household it's about.
-- - check_household_refs(): a person's rules may name any of their households' products.

-- ---------------------------------------------------------------------------
-- Current household
-- ---------------------------------------------------------------------------

alter table public.profiles
  add column if not exists current_household_id uuid references public.households (id) on delete set null;
-- The app switches through set_current_household(); a value set any other way
-- counts only while the person is a member (my_household_id() checks).

update public.profiles p set current_household_id = m.household_id
from (select distinct on (user_id) user_id, household_id
      from public.household_members order by user_id, joined_at) m
where m.user_id = p.id and p.current_household_id is null;

drop index if exists public.household_members_one_per_user;
create index if not exists household_members_user on public.household_members (user_id, joined_at);

create or replace function public.my_household_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  -- The current household while still a member of it, else the first joined.
  select coalesce(
    (select p.current_household_id
     from public.profiles p
     join public.household_members m on m.household_id = p.current_household_id and m.user_id = p.id
     where p.id = auth.uid()),
    (select m.household_id from public.household_members m
     where m.user_id = auth.uid() order by m.joined_at limit 1));
$$;
revoke execute on function public.my_household_id() from public, anon;
grant execute on function public.my_household_id() to authenticated, service_role;

create or replace function public.household_membership_changed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    update public.profiles set current_household_id = new.household_id where id = new.user_id;
    return new;
  end if;
  update public.profiles p
     set current_household_id = (select m.household_id from public.household_members m
                                 where m.user_id = old.user_id order by m.joined_at limit 1)
   where p.id = old.user_id and p.current_household_id is not distinct from old.household_id;
  return old;
end;
$$;
revoke execute on function public.household_membership_changed() from public, anon, authenticated;

drop trigger if exists household_members_current on public.household_members;
create trigger household_members_current
  after insert or delete on public.household_members
  for each row execute function public.household_membership_changed();

create or replace function public.set_current_household(p_household uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_member(p_household) then
    raise exception 'not_member';
  end if;
  update public.profiles set current_household_id = p_household where id = auth.uid();
end;
$$;
revoke execute on function public.set_current_household(uuid) from public, anon;
grant execute on function public.set_current_household(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Leaving: one household, or all of them (account deletion, test resets)
-- ---------------------------------------------------------------------------

drop function if exists public.leave_household_for(uuid);
create or replace function public.leave_household_for(p_user uuid, p_household uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_household uuid;
  v_next uuid;
begin
  for v_household in
    select household_id from public.household_members
    where user_id = p_user and (p_household is null or household_id = p_household)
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
revoke execute on function public.leave_household_for(uuid, uuid) from public, anon, authenticated;

create or replace function public.leave_household()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_household uuid := public.my_household_id();
begin
  if auth.uid() is null or v_household is null then
    return;
  end if;
  perform public.leave_household_for(auth.uid(), v_household);
end;
$$;

-- ---------------------------------------------------------------------------
-- Pushes: one per person, about one household
-- ---------------------------------------------------------------------------

drop function if exists public.enqueue_push(uuid[], text, jsonb, uuid);
create function public.enqueue_push(p_users uuid[], p_kind text, p_payload jsonb,
                                    p_from uuid default null, p_household uuid default null)
returns void
language sql
security definer
set search_path = ''
as $$
  -- The household: the one given; else the one the sender and the person share
  -- (the sender's current first); else the person's current one.
  insert into public.push_outbox (user_id, kind, payload)
  select u, p_kind,
    jsonb_strip_nulls(jsonb_build_object(
      'household', h.name,
      'household_id', h.id,
      'name', (select f.first_name from public.profiles f where f.id = p_from)))
    || coalesce(p_payload, '{}'::jsonb)
  from unnest(p_users) as u
  join public.profiles p on p.id = u
  left join lateral (
    select x.id, x.name from public.households x
    where x.id = coalesce(
      p_household,
      (select a.household_id
       from public.household_members a
       join public.household_members b on b.household_id = a.household_id and b.user_id = p_from
       left join public.profiles s on s.id = p_from
       where a.user_id = u
       order by (a.household_id = s.current_household_id) desc nulls last, a.joined_at
       limit 1),
      p.current_household_id)
  ) h on true
  where p.push_enabled and not (p_kind = any (p.push_muted));
$$;
revoke execute on function public.enqueue_push(uuid[], text, jsonb, uuid, uuid) from public, anon, authenticated;
grant execute on function public.enqueue_push(uuid[], text, jsonb, uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Cross-household references: a person's rules span their households
-- ---------------------------------------------------------------------------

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
    v_households := array(select m.household_id from public.household_members m where m.user_id = new.user_id);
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
