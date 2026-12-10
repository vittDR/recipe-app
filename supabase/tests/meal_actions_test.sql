-- Meal actions: plan a recipe for a day, move a dinner (swapping when the day
-- is taken), remove it, or drop it for a new deck; members only, never a past
-- evening, and the other members (not the person acting) are told.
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
create or replace function pg_temp.refused(p_sql text, p_msg text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    raise notice 'ok - % (%)', p_msg, sqlerrm;
    return;
  end;
  raise exception 'FAILED: %', p_msg;
end $$;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000ac001', 'lisa@example.com', '{"first_name":"Lisa"}'),
  ('00000000-0000-0000-0000-0000000ac002', 'dario@example.com', '{"first_name":"Dario"}'),
  ('00000000-0000-0000-0000-0000000ac003', 'olga@example.com', '{"first_name":"Olga"}');

select id as r1 from recipes where household_id is null order by title limit 1 \gset
select id as r2 from recipes where household_id is null order by title limit 1 offset 1 \gset
select id as r3 from recipes where household_id is null order by title limit 1 offset 2 \gset
select (now() at time zone 'Europe/Paris')::date as today \gset

select pg_temp.act_as('00000000-0000-0000-0000-0000000ac001');
select create_household('Chez Lisa', 'Europe/Paris') as hl \gset
select pg_temp.act_as(null);
insert into household_members (household_id, user_id) values (:'hl', '00000000-0000-0000-0000-0000000ac002');
update profiles set first_name = 'Lisa' where id = '00000000-0000-0000-0000-0000000ac001';
delete from push_outbox;

-- Plan for a day: a planned dinner, no deck; Dario is told, Lisa isn't.
select pg_temp.act_as('00000000-0000-0000-0000-0000000ac001');
select plan_meal(:'r1', :'today'::date + 2) as m1 \gset
select plan_meal(:'r2', :'today'::date + 3) as m2 \gset
select pg_temp.check((select status = 'planned' and deck_id is null and recipe_id = :'r1'::uuid and household_id = :'hl'::uuid
                      from meals where id = :'m1'), 'plan_meal saves a planned dinner without a deck');
select pg_temp.refused(format('select plan_meal(%L, %L)', :'r1', :'today'::date - 1), 'no planning a past evening');
select pg_temp.act_as(null);
select pg_temp.check((select count(*) = 2 from push_outbox
                      where kind = 'meal_planned' and user_id = '00000000-0000-0000-0000-0000000ac002'),
                     'the other member is told about each plan');
select pg_temp.check((select count(*) = 0 from push_outbox where user_id = '00000000-0000-0000-0000-0000000ac001'),
                     'the person planning is not');
select pg_temp.check((select payload ->> 'name' = 'Lisa' and payload ->> 'date' = (:'today'::date + 2)::text
                             and payload ->> 'today' = :'today' and payload ->> 'household' = 'Chez Lisa'
                             and payload ? 'recipe_en' and payload ? 'recipe_fr' and not payload ? 'to_date'
                      from push_outbox where kind = 'meal_planned' and payload ->> 'date' = (:'today'::date + 2)::text),
                     'the plan push names who, what, when and the household');

-- Planning a day that has a dinner replaces it.
select pg_temp.act_as('00000000-0000-0000-0000-0000000ac002');
update meals set status = 'cooked' where id = :'m2';
select plan_meal(:'r3', :'today'::date + 3) as m2b \gset
select pg_temp.check(:'m2b' = :'m2'
                     and (select recipe_id = :'r3'::uuid and status = 'planned' from meals where id = :'m2')
                     and (select count(*) = 1 from meals where for_date = :'today'::date + 3),
                     'plan_meal replaces the dinner already on that day');
select pg_temp.act_as(null);
select pg_temp.check((select count(*) = 1 from push_outbox
                      where kind = 'meal_planned' and user_id = '00000000-0000-0000-0000-0000000ac001'),
                     'and tells Lisa, not Dario');
delete from push_outbox;

-- Two planned days swap.
select pg_temp.act_as('00000000-0000-0000-0000-0000000ac001');
select move_meal(:'m1', :'today'::date + 3);
select pg_temp.check((select for_date = :'today'::date + 3 from meals where id = :'m1')
                     and (select for_date = :'today'::date + 2 from meals where id = :'m2'),
                     'moving onto a planned day swaps the two dinners');
-- A move to a free day.
select move_meal(:'m1', :'today'::date + 10);
select pg_temp.check((select for_date = :'today'::date + 10 from meals where id = :'m1')
                     and (select count(*) = 0 from meals where household_id = :'hl' and for_date = :'today'::date + 3),
                     'moving to a free day leaves the old one empty');
-- Today is fine; a past day isn't.
select move_meal(:'m1', :'today');
select pg_temp.check((select for_date = :'today'::date from meals where id = :'m1'), 'a dinner can move to tonight');
select pg_temp.refused(format('select move_meal(%L, %L)', :'m1', :'today'::date - 1), 'no moving to a past evening');
select pg_temp.check((select for_date = :'today'::date from meals where id = :'m1'), 'a refused move changes nothing');
-- A dinner gone by can't swap with a planned one: the other would land on a past evening.
select pg_temp.act_as(null);
insert into meals (household_id, for_date, recipe_id, status) values (:'hl', :'today'::date - 2, :'r1', 'cooked') returning id as mpast \gset
select pg_temp.act_as('00000000-0000-0000-0000-0000000ac001');
select pg_temp.refused(format('select move_meal(%L, %L)', :'mpast', :'today'::date + 2), 'no swap that puts a dinner on a past evening');
select pg_temp.act_as(null);
delete from meals where id = :'mpast';
select pg_temp.act_as('00000000-0000-0000-0000-0000000ac001');
select pg_temp.act_as(null);
select pg_temp.check((select count(*) = 3 from push_outbox
                      where kind = 'meal_moved' and user_id = '00000000-0000-0000-0000-0000000ac002'),
                     'each move tells the other member');
select pg_temp.check((select count(*) = 0 from push_outbox where user_id = '00000000-0000-0000-0000-0000000ac001'),
                     'and not the person moving');
select pg_temp.check((select payload ->> 'date' = (:'today'::date + 2)::text and payload ->> 'to_date' = (:'today'::date + 3)::text
                      from push_outbox where kind = 'meal_moved' order by id limit 1),
                     'the move push says from and to');

-- Someone from another household can't touch them.
select pg_temp.act_as('00000000-0000-0000-0000-0000000ac003');
select create_household('Chez Olga', 'Europe/Paris') as ho \gset
select pg_temp.refused(format('select move_meal(%L, %L)', :'m1', :'today'::date + 5), 'a non-member can''t move a dinner');
select pg_temp.refused(format('select remove_meal(%L)', :'m1'), 'or remove it');
select pg_temp.refused(format('select change_meal(%L)', :'m1'), 'or drop it');
select pg_temp.act_as(null);
select pg_temp.check((select for_date = :'today'::date from meals where id = :'m1'), 'the dinner stays put');
delete from push_outbox;

-- Remove deletes and tells the others.
select pg_temp.act_as('00000000-0000-0000-0000-0000000ac002');
select remove_meal(:'m2');
select pg_temp.check((select count(*) = 0 from meals where id = :'m2'), 'remove_meal deletes the dinner');
select pg_temp.act_as(null);
select pg_temp.check((select count(*) = 1 and min(user_id::text) = '00000000-0000-0000-0000-0000000ac001'
                             and min(payload ->> 'date') = (:'today'::date + 2)::text
                      from push_outbox where kind = 'meal_removed'),
                     'the removal tells the other member only');
delete from push_outbox;

-- Change drops the dinner quietly and says which evening to deal for.
select pg_temp.act_as('00000000-0000-0000-0000-0000000ac001');
select change_meal(:'m1') as freed \gset
select pg_temp.check(:'freed' = :'today' and (select count(*) = 0 from meals where id = :'m1'),
                     'change_meal deletes the dinner and returns its evening');
select pg_temp.act_as(null);
select pg_temp.check((select count(*) = 0 from push_outbox), 'change_meal enqueues nothing');

-- A muted kind isn't queued.
update profiles set push_muted = '{meal_planned}' where id = '00000000-0000-0000-0000-0000000ac002';
select pg_temp.act_as('00000000-0000-0000-0000-0000000ac001');
select plan_meal(:'r1', :'today'::date + 1);
select pg_temp.act_as(null);
select pg_temp.check((select count(*) = 0 from push_outbox), 'a muted kind is not queued');

-- Leave nothing behind: later tests count households.
delete from households where id in (:'hl', :'ho');
delete from auth.users where id in ('00000000-0000-0000-0000-0000000ac001', '00000000-0000-0000-0000-0000000ac002', '00000000-0000-0000-0000-0000000ac003');
