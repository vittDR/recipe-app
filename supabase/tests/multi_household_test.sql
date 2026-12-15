-- One person in two households (migrations/20270107000002_multi_household.sql):
-- the current household decides what they see; switching, leaving one, pushes
-- and rules work with two memberships. The app still joins people to one.
\set ON_ERROR_STOP on

create or replace function pg_temp.act_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_user::text, ''), false);
  if p_user is null then execute 'reset role'; else execute 'set role authenticated'; end if;
end $$;
create or replace function pg_temp.check(p_ok boolean, p_msg text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAILED: %', p_msg; end if;
  raise notice 'ok - %', p_msg;
end $$;
create or replace function pg_temp.refused(p_sql text, p_err text, p_msg text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlerrm <> p_err and sqlstate <> p_err then
      raise exception 'FAILED: % (got % %)', p_msg, sqlstate, sqlerrm;
    end if;
    raise notice 'ok - % (%)', p_msg, sqlerrm;
    return;
  end;
  raise exception 'FAILED: %', p_msg;
end $$;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000aa001', 'mia@example.com', '{"first_name":"Mia"}'),
  ('00000000-0000-0000-0000-0000000aa002', 'noa@example.com', '{"first_name":"Noa"}'),
  ('00000000-0000-0000-0000-0000000aa003', 'oli@example.com', '{"first_name":"Oli"}');

-- Mia's family, then Noa's flat-share.
select pg_temp.act_as('00000000-0000-0000-0000-0000000aa001');
select create_household('Family', 'Europe/Paris') as family \gset
select pg_temp.check(my_household_id() = :'family', 'making a household makes it current');
insert into grocery_items (household_id, name) values (:'family', 'family milk');

select pg_temp.act_as('00000000-0000-0000-0000-0000000aa002');
select create_household('Flat', 'Europe/Paris') as flat \gset
insert into grocery_items (household_id, name) values (:'flat', 'flat bread');
insert into products (household_id, name_fr) values (:'flat', 'sauce de la coloc') returning id as flat_product \gset

-- The app still offers one household per person.
select pg_temp.act_as('00000000-0000-0000-0000-0000000aa001');
select pg_temp.refused($$select create_household('Third', 'Europe/Paris')$$, 'already_in_household', 'the apps still join people to one household');

-- The database allows two: Mia joins the flat too (as the server would).
select pg_temp.act_as(null);
insert into household_members (household_id, user_id) values (:'flat', '00000000-0000-0000-0000-0000000aa001');

select pg_temp.act_as('00000000-0000-0000-0000-0000000aa001');
select pg_temp.check(my_household_id() = :'flat', 'joining makes the new household current');
select pg_temp.check((select array_agg(name) = array['flat bread'] from grocery_items), 'and she sees its list, not the family''s');

select set_current_household(:'family');
select pg_temp.check(my_household_id() = :'family', 'switching back');
select pg_temp.check((select array_agg(name) = array['family milk'] from grocery_items), 'the family''s list again');
select pg_temp.check((select count(*) = 1 from household_members), 'members: only the current household''s');

-- A rule may name a product of either of her households.
insert into taste_rules (user_id, kind, value, product_id) values (auth.uid(), 'never', 'flat sauce', :'flat_product');
select pg_temp.check((select count(*) = 1 from taste_rules where product_id = :'flat_product'), 'a rule on her other household''s product');

-- Outsiders can't switch into a household.
select pg_temp.act_as('00000000-0000-0000-0000-0000000aa003');
select pg_temp.refused(format('select set_current_household(%L)', :'flat'), 'not_member', 'only members switch to a household');
select pg_temp.check(my_household_id() is null, 'no household for someone in none');

-- Pushes: one per person, named after the household they're about.
select pg_temp.act_as(null);
select enqueue_push(array['00000000-0000-0000-0000-0000000aa001']::uuid[], 'nudge', '{}'::jsonb, '00000000-0000-0000-0000-0000000aa002');
select pg_temp.check((select count(*) = 1 and bool_and(payload ->> 'household' = 'Flat' and payload ->> 'household_id' = :'flat')
                      from push_outbox where user_id = '00000000-0000-0000-0000-0000000aa001' and kind = 'nudge'),
  'a push from a flatmate is about the flat, once');
select enqueue_push(array['00000000-0000-0000-0000-0000000aa001']::uuid[], 'prompt', '{}'::jsonb, null, :'family');
select pg_temp.check((select payload ->> 'household' = 'Family' from push_outbox
                      where user_id = '00000000-0000-0000-0000-0000000aa001' and kind = 'prompt'), 'or about the household named');

-- Leaving: the current household only; the other becomes current.
select pg_temp.act_as('00000000-0000-0000-0000-0000000aa001');
select set_current_household(:'flat');
select leave_household();
select pg_temp.check(my_household_id() = :'family', 'leaving the flat keeps the family, now current');
select pg_temp.act_as(null);
select pg_temp.check((select count(*) = 1 from household_members where household_id = :'flat'), 'the flat keeps Noa');

-- Account deletion leaves every household.
insert into household_members (household_id, user_id) values (:'flat', '00000000-0000-0000-0000-0000000aa001');
select prepare_account_deletion('00000000-0000-0000-0000-0000000aa001');
select pg_temp.check(not exists (select 1 from household_members where user_id = '00000000-0000-0000-0000-0000000aa001'),
  'deleting an account leaves all its households');
select pg_temp.check(not exists (select 1 from households where id = :'family')
                     and exists (select 1 from households where id = :'flat'), 'an emptied household goes, a shared one stays');

-- Clean up
delete from push_outbox where user_id in ('00000000-0000-0000-0000-0000000aa001', '00000000-0000-0000-0000-0000000aa002');
delete from households where id in (:'family', :'flat');
delete from auth.users where id in ('00000000-0000-0000-0000-0000000aa001', '00000000-0000-0000-0000-0000000aa002', '00000000-0000-0000-0000-0000000aa003');
