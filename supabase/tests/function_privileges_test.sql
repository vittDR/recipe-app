-- Which functions the API roles can call (migrations/20270112000001_security_hardening.sql):
-- no security definer function in public is callable by anon; those the app
-- calls are an explicit list; every one pins its search_path; and a function
-- made from now on is callable by neither PUBLIC nor anon until granted.
-- A new RPC for the app: grant it to authenticated and add it below.
\set ON_ERROR_STOP on

create or replace function pg_temp.check(p_ok boolean, p_msg text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAILED: %', p_msg; end if;
  raise notice 'ok - %', p_msg;
end $$;

create temp table definers as
select p.oid::regprocedure::text as fn, p.oid, p.proconfig
from pg_proc p
where p.pronamespace = 'public'::regnamespace and p.prosecdef;

-- Security definer functions the app (or RLS, as the signed-in person) calls.
create temp table allowed (fn text primary key);
insert into allowed values
  ('add_store(text)'),
  ('answer_dinner(uuid,boolean)'),
  ('cancel_suggestion(uuid)'),
  ('change_meal(uuid)'),
  ('claim_push_device(text,text)'),
  ('close_deck(uuid)'),
  ('create_household(text,text,text)'),
  ('create_household_product(uuid,text,aisle,text,uuid)'),
  ('create_invite()'),
  ('deck_matches(uuid)'),
  ('is_catalog_admin()'),
  ('is_eater_of_mine(uuid)'),
  ('is_member(uuid)'),
  ('is_owner(uuid)'),
  ('leave_household()'),
  ('member_fits(uuid)'),
  ('move_meal(uuid,date)'),
  ('my_household_id()'),
  ('my_portion(uuid,uuid[],uuid[],jsonb,integer)'),
  ('nudge(uuid)'),
  ('partner_musts(uuid)'),
  ('pick_dinner(uuid,uuid)'),
  ('plan_meal(uuid,date)'),
  ('put_grocery_item(uuid,jsonb)'),
  ('record_list_choices(uuid[],uuid[])'),
  ('redeem_invite(text)'),
  ('remove_meal(uuid)'),
  ('remove_member(uuid)'),
  ('set_current_household(uuid)'),
  ('set_product_section(uuid,aisle,uuid)'),
  ('suggest_dinner(uuid,uuid,uuid)'),
  ('undo_swipe(uuid)');

do $$
declare
  v_list text;
begin
  select string_agg(fn, ', ' order by fn) into v_list from definers
  where has_function_privilege('anon', oid, 'execute');
  if v_list is not null then
    raise exception 'FAILED: security definer functions anon can call: %', v_list;
  end if;
  raise notice 'ok - anon can call no security definer function';

  select string_agg(fn, ', ' order by fn) into v_list from definers d
  where has_function_privilege('authenticated', d.oid, 'execute')
    and not exists (select 1 from allowed a where a.fn = d.fn);
  if v_list is not null then
    raise exception 'FAILED: security definer functions the app can call that are not in the list (grant on purpose, then add them): %', v_list;
  end if;
  raise notice 'ok - the app calls only the listed security definer functions';

  select string_agg(a.fn, ', ' order by a.fn) into v_list from allowed a
  where not exists (select 1 from definers d where d.fn = a.fn and has_function_privilege('authenticated', d.oid, 'execute'));
  if v_list is not null then
    raise exception 'FAILED: listed but gone or not callable (take them off the list): %', v_list;
  end if;
  raise notice 'ok - every listed function exists and is callable';

  select string_agg(fn, ', ' order by fn) into v_list from definers
  where not exists (select 1 from unnest(coalesce(proconfig, '{}')) c where c like 'search_path=%');
  if v_list is not null then
    raise exception 'FAILED: security definer functions without a pinned search_path: %', v_list;
  end if;
  raise notice 'ok - every security definer function pins its search_path';
end $$;

-- Default privileges: a function made now (as the migrations make them).
create function public.zz_privileges_probe() returns int language sql security definer set search_path = '' as 'select 1';
select pg_temp.check(not has_function_privilege('anon', 'public.zz_privileges_probe()', 'execute'),
  'a new function is not callable by anon');
select pg_temp.check(not exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                                 where p.oid = 'public.zz_privileges_probe()'::regprocedure and a.grantee = 0),
  'nor by PUBLIC');
drop function public.zz_privileges_probe();
