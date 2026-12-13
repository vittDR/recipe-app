-- Fixes from the December 2026 audit (migrations/20261226000001_audit_fixes.sql):
-- choose_match follows the deck's dinner, one open deck per evening, leaving
-- hands the household over, create_household_product matches aliases and
-- refuses another household's id, copy_recipe makes one copy.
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
-- Runs p_sql and expects it to fail with p_err (a message or an SQLSTATE).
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
  ('00000000-0000-0000-0000-0000000af001', 'ana@example.com', '{"first_name":"Ana"}'),
  ('00000000-0000-0000-0000-0000000af002', 'ben@example.com', '{"first_name":"Ben"}'),
  ('00000000-0000-0000-0000-0000000af003', 'cy@example.com', '{"first_name":"Cy"}'),
  ('00000000-0000-0000-0000-0000000af004', 'tess@example.com', '{"first_name":"Tess"}'),
  ('00000000-0000-0000-0000-0000000af005', 'rob@example.com', '{"first_name":"Rob"}');

select id as r1 from recipes where household_id is null order by title limit 1 \gset
select id as r2 from recipes where household_id is null order by title limit 1 offset 1 \gset
select id as r3 from recipes where household_id is null order by title limit 1 offset 2 \gset
select (now() at time zone 'Europe/Paris')::date as today \gset

select pg_temp.act_as('00000000-0000-0000-0000-0000000af001');
select create_household('Chez Ana', 'Europe/Paris') as ha \gset
select pg_temp.act_as(null);
insert into household_members (household_id, user_id) values (:'ha', '00000000-0000-0000-0000-0000000af002');

-- ---------------------------------------------------------------------------
-- choose_match rewrites the deck's dinner, wherever it moved
-- ---------------------------------------------------------------------------
insert into decks (id, household_id, for_date, started_by, who_eating)
values ('20000000-0000-0000-0000-0000000000a1', :'ha', :'today'::date + 2, '00000000-0000-0000-0000-0000000af001',
        array['00000000-0000-0000-0000-0000000af001', '00000000-0000-0000-0000-0000000af002']::uuid[]);
insert into deck_cards (deck_id, recipe_id, position, score) values
  ('20000000-0000-0000-0000-0000000000a1', :'r1', 1, 1.0),
  ('20000000-0000-0000-0000-0000000000a1', :'r2', 2, 2.0);
select pg_temp.act_as('00000000-0000-0000-0000-0000000af001');
insert into swipes (deck_id, recipe_id, user_id, verdict) values
  ('20000000-0000-0000-0000-0000000000a1', :'r1', auth.uid(), 'yes'),
  ('20000000-0000-0000-0000-0000000000a1', :'r2', auth.uid(), 'yes');
select pg_temp.act_as('00000000-0000-0000-0000-0000000af002');
insert into swipes (deck_id, recipe_id, user_id, verdict) values
  ('20000000-0000-0000-0000-0000000000a1', :'r1', auth.uid(), 'yes'),
  ('20000000-0000-0000-0000-0000000000a1', :'r2', auth.uid(), 'yes');
select id as dm from meals where deck_id = '20000000-0000-0000-0000-0000000000a1' \gset
select pg_temp.check((select recipe_id = :'r2' and for_date = :'today'::date + 2 from meals where id = :'dm'),
                     'the deck matched r2 on its evening');

-- Plan another evening, then move the deck's dinner onto it (they swap).
select plan_meal(:'r3', :'today'::date + 5) as pm \gset
select move_meal(:'dm', :'today'::date + 5);
select choose_match('20000000-0000-0000-0000-0000000000a1', :'r1');
select pg_temp.check((select recipe_id = :'r1' and for_date = :'today'::date + 5 from meals where id = :'dm'),
                     'choose_match after move_meal changes the moved dinner');
select pg_temp.check((select recipe_id = :'r3' and for_date = :'today'::date + 2 from meals where id = :'pm'),
                     'and leaves the dinner now on the deck''s original evening alone');

-- Planned over by hand: the deck no longer owns the evening.
select plan_meal(:'r3', :'today'::date + 5);
select pg_temp.refused($$select choose_match('20000000-0000-0000-0000-0000000000a1', '$$ || :'r2' || $$')$$,
                       'meal_changed', 'no other match once the dinner was planned over');
select pg_temp.check((select recipe_id = :'r3' and deck_id is null from meals where for_date = :'today'::date + 5
                      and household_id = :'ha'), 'the planned dinner stays');
select pg_temp.check((select matched_recipe_id = :'r1' from decks where id = '20000000-0000-0000-0000-0000000000a1'),
                     'and the deck is unchanged');
select pg_temp.act_as(null);

-- ---------------------------------------------------------------------------
-- One open deck per household and evening
-- ---------------------------------------------------------------------------
insert into decks (id, household_id, for_date, started_by, who_eating)
values ('20000000-0000-0000-0000-0000000000b1', :'ha', :'today'::date + 7, '00000000-0000-0000-0000-0000000af001',
        array['00000000-0000-0000-0000-0000000af001']::uuid[]);
select pg_temp.refused(format($$insert into decks (household_id, for_date, started_by, who_eating)
                                values (%L, %L, '00000000-0000-0000-0000-0000000af002',
                                        array['00000000-0000-0000-0000-0000000af002']::uuid[])$$,
                              :'ha', :'today'::date + 7),
                       '23505', 'a second open deck for the same evening is refused');
insert into decks (household_id, for_date, started_by, who_eating)
values (:'ha', :'today'::date + 8, '00000000-0000-0000-0000-0000000af001', array['00000000-0000-0000-0000-0000000af001']::uuid[]);
select pg_temp.act_as('00000000-0000-0000-0000-0000000af001');
select close_deck('20000000-0000-0000-0000-0000000000b1');
select pg_temp.act_as(null);
insert into decks (household_id, for_date, started_by, who_eating)
values (:'ha', :'today'::date + 7, '00000000-0000-0000-0000-0000000af001', array['00000000-0000-0000-0000-0000000af001']::uuid[]);
select pg_temp.check((select count(*) = 2 and count(*) filter (where status = 'open') = 1
                      from decks where household_id = :'ha' and for_date = :'today'::date + 7),
                     'a new deck can be dealt once the first is closed');

-- ---------------------------------------------------------------------------
-- A test account's reset leaves a real household like leave_household()
-- ---------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-0000000af004');
select create_household('Tess and Rob', 'Europe/Paris') as ht \gset
select code from create_invite() \gset
select pg_temp.act_as('00000000-0000-0000-0000-0000000af005');
select redeem_invite(:'code');
select pg_temp.act_as(null);
insert into test_accounts (user_id) values ('00000000-0000-0000-0000-0000000af004');
insert into auth.sessions (user_id) values ('00000000-0000-0000-0000-0000000af004');
select pg_temp.check((select owner_id = '00000000-0000-0000-0000-0000000af005' from households where id = :'ht'),
                     'reset_test_account hands the real household to the member left');
select pg_temp.check((select array_agg(user_id) = array['00000000-0000-0000-0000-0000000af005'::uuid]
                      from household_members where household_id = :'ht'), 'and the test account has left it');
select pg_temp.act_as('00000000-0000-0000-0000-0000000af005');
select pg_temp.refused('select leave_household_for(auth.uid())', '42501', 'leave_household_for is internal');
select pg_temp.act_as(null);
select pg_temp.check(to_regclass('public.learned_patterns') is null, 'learned_patterns is gone');

-- ---------------------------------------------------------------------------
-- create_household_product
-- ---------------------------------------------------------------------------
select id as bananas from products where household_id is null and search_key = 'bananes' \gset
select pg_temp.act_as('00000000-0000-0000-0000-0000000af001');
select pg_temp.check(create_household_product(gen_random_uuid(), 'Bananas', 'produce') = :'bananas',
                     'an alias finds the shared product');
select pg_temp.check((select count(*) = 0 from products where household_id = :'ha'), 'no duplicate made');
select pg_temp.check(create_household_product('20000000-0000-0000-0000-0000000000c1', 'Sauce maison Ana', 'other')
                     = '20000000-0000-0000-0000-0000000000c1', 'a new name makes a household product');
select pg_temp.check(create_household_product('20000000-0000-0000-0000-0000000000c1', 'Sauce maison Ana', 'other')
                     = '20000000-0000-0000-0000-0000000000c1', 'saving the same id again returns it');
select pg_temp.act_as('00000000-0000-0000-0000-0000000af003');
select create_household('Chez Cy', 'Europe/Paris') as hc \gset
select pg_temp.refused($$select create_household_product('20000000-0000-0000-0000-0000000000c1', 'Autre chose', 'other')$$,
                       'id_taken', 'another household''s id is refused');
select pg_temp.act_as(null);

-- ---------------------------------------------------------------------------
-- copy_recipe makes one copy
-- ---------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-0000000af001');
select copy_recipe(:'r1') as c1 \gset
select copy_recipe(:'r1') as c2 \gset
select pg_temp.check(:'c1' = :'c2', 'copy_recipe twice returns the same copy');
select pg_temp.act_as(null);
select pg_temp.check((select count(*) = 1 from recipes where household_id = :'ha' and copied_from = :'r1'),
                     'one copy in the household');
select pg_temp.check(not exists (select 1 from recipe_ingredients o join recipe_ingredients c on c.position = o.position
                                 where o.recipe_id = :'r1' and c.recipe_id = :'c1'
                                   and (c.role is distinct from o.role or c.role_source is distinct from o.role_source)),
                     'the copy keeps each line''s role');
select pg_temp.check((select (c.whole, c.whole_source) = (o.whole, o.whole_source) from recipes o, recipes c
                      where o.id = :'r1' and c.id = :'c1'), 'the copy keeps whole');
select pg_temp.refused(format($$insert into recipes (household_id, copied_from, title, source_type)
                                values (%L, %L, 'dup', 'typed')$$, :'ha', :'r1'),
                       '23505', 'a second copy of the same original is refused');

-- Leave nothing behind for the other test files (they count pushes, decks…).
delete from households where id in (:'ha', :'ht', :'hc');
delete from push_outbox where user_id::text like '00000000-0000-0000-0000-0000000af00%';
delete from test_accounts where user_id = '00000000-0000-0000-0000-0000000af004';
