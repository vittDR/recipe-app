-- Fixes from docs/DB-AUDIT-2026-12.md (migrations/20270107000001_db_audit_fixes.sql):
-- time zones checked, catalog fingerprints stored, recipe lines carry their
-- household and ingredient, classification cleared per statement, the
-- population snapshot gives the old numbers, retention, regions and locales.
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
  ('00000000-0000-0000-0000-0000000db001', 'dora@example.com', '{"first_name":"Dora"}'),
  ('00000000-0000-0000-0000-0000000db002', 'eli@example.com', '{"first_name":"Eli"}');

select pg_temp.act_as('00000000-0000-0000-0000-0000000db001');
select create_household('Chez Dora', 'Europe/Paris') as hd \gset
select pg_temp.act_as('00000000-0000-0000-0000-0000000db002');
select create_household('Chez Eli', 'Europe/Paris') as he \gset

-- ---------------------------------------------------------------------------
-- Time zones
-- ---------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-0000000db001');
select pg_temp.refused(format('update households set timezone = %L where id = %L', 'Mars/Olympus', :'hd'),
  'invalid_timezone', 'a member can''t save a time zone Postgres doesn''t know');
update households set timezone = 'America/New_York' where id = :'hd';
select pg_temp.act_as(null);
select pg_temp.check((select timezone = 'America/New_York' from households where id = :'hd'), 'a real time zone is saved');
select pg_temp.check(enqueue_due_prompts() >= 0, 'prompts still run');
update households set timezone = 'Europe/Paris' where id = :'hd';

-- ---------------------------------------------------------------------------
-- Catalog fingerprints: the same md5s as computing them live
-- ---------------------------------------------------------------------------
create function pg_temp.live_versions() returns jsonb language sql as $$
  select jsonb_build_object(
    'products', md5(coalesce((select string_agg(p::text, '|' order by p.id) from public.products p where p.household_id is null), '')
                    || coalesce((select string_agg(r::text, '|' order by r.product_id, r.region) from public.product_regions r), '')),
    'ingredients', md5(coalesce((select string_agg(c::text, '|' order by c.name) from public.ingredient_catalog c), '')),
    'tags', md5(coalesce((select string_agg(t::text, '|' order by t.id) from public.tag_catalog t where t.household_id is null), '')))
$$;
select pg_temp.check(catalog_version() = pg_temp.live_versions(), 'stored fingerprints match the catalogues');
select catalog_version() as v0 \gset

select pg_temp.act_as('00000000-0000-0000-0000-0000000db001');
insert into products (household_id, name_fr) values (:'hd', 'confiture de Dora');
select pg_temp.act_as(null);
select pg_temp.check(catalog_version() = :'v0'::jsonb, 'a household''s own product leaves the shared fingerprint');

update products set aliases = array_append(aliases, 'test alias') where id = (select id from products where household_id is null order by id limit 1);
select pg_temp.check(catalog_version() ->> 'products' <> :'v0'::jsonb ->> 'products'
                     and catalog_version() = pg_temp.live_versions(), 'a shared product change moves it');
update products set aliases = array_remove(aliases, 'test alias') where id = (select id from products where household_id is null order by id limit 1);
select pg_temp.check(catalog_version() = :'v0'::jsonb, 'and back');

update ingredient_catalog set aliases = aliases where name = (select min(name) from ingredient_catalog);
select pg_temp.check(catalog_version() ->> 'ingredients' = :'v0'::jsonb ->> 'ingredients',
  'an update that changes nothing keeps the ingredients fingerprint (stored classifications stay valid)');
select pg_temp.check(has_function_privilege('anon', 'public.catalog_version()', 'execute')
                     and has_table_privilege('anon', 'public.catalog_meta', 'select')
                     and not has_table_privilege('authenticated', 'public.catalog_meta', 'update'),
  'everyone reads fingerprints, nobody writes them');

-- ---------------------------------------------------------------------------
-- Recipe lines: household and ingredient, RLS, classification
-- ---------------------------------------------------------------------------
select pg_temp.check((select count(*) = 0 from recipe_ingredients i join recipes r on r.id = i.recipe_id
                      where i.household_id is distinct from r.household_id), 'every line carries its recipe''s household');
select pg_temp.check((select count(*) filter (where ingredient_id is not null) = count(*)
                      from recipe_ingredients i where exists (select 1 from ingredient_catalog c where c.name = i.name)),
  'lines named like a catalogue ingredient point at it');

select pg_temp.act_as('00000000-0000-0000-0000-0000000db001');
insert into recipes (household_id, title, source_type) values (:'hd', 'Dora''s soup', 'typed') returning id as rd \gset
insert into recipe_ingredients (recipe_id, name, household_id, ingredient_id)
values (:'rd', 'Onion', :'he', null);
select pg_temp.check((select household_id = :'hd' and ingredient_id = (select id from ingredient_catalog where name = 'onion')
                      from recipe_ingredients where recipe_id = :'rd'),
  'household and ingredient come from the recipe and the catalogue, not the client');
select pg_temp.act_as('00000000-0000-0000-0000-0000000db002');
select pg_temp.check((select count(*) = 0 from recipe_ingredients where recipe_id = :'rd'), 'another household doesn''t see the lines');
select pg_temp.check((select count(*) > 0 from recipe_ingredients where household_id is null), 'everyone sees the library''s lines');
select pg_temp.refused(format('insert into recipe_ingredients (recipe_id, name) values (%L, %L)', :'rd', 'salt'),
  '42501', 'nor adds to them');
select pg_temp.act_as(null);

select id as rc from recipes where household_id is null and classification is null order by title limit 1 \gset
select updated_at as u0 from recipes where id = :'rc' \gset
update recipes set classification = '{"version": 0}'::jsonb, classified_with = 'test' where id = :'rc';
update recipe_ingredients set household_id = null where recipe_id = :'rc';
select pg_temp.check((select classification is not null from recipes where id = :'rc'), 'touching only derived columns keeps the classification');
select pg_temp.check((select updated_at = :'u0'::timestamptz from recipes where id = :'rc'), 'nor does a classification move updated_at');
update recipe_ingredients set quantity = coalesce(quantity, 0) + 1 where recipe_id = :'rc';
select pg_temp.check((select classification is null from recipes where id = :'rc'), 'changing a line clears it, once per statement');
update recipe_ingredients set quantity = quantity - 1 where recipe_id = :'rc';
update recipes set title = title || ' ' where id = :'rc';
select pg_temp.check((select updated_at > :'u0'::timestamptz from recipes where id = :'rc'), 'editing the recipe moves updated_at');
update recipes set title = rtrim(title) where id = :'rc';

-- ---------------------------------------------------------------------------
-- Population snapshot: the same numbers as the old per-deal query
-- ---------------------------------------------------------------------------
create function pg_temp.population_live(p_exclude uuid[]) returns jsonb language sql as $$
  with answers as (
    select t.user_id, t.recipe_id,
      case t.value when 'pass' then 0 when 'sometimes' then 1 when 'yes' then 3 when 'must' then 4 end::real as y, 1::real as w
    from public.taste_signals t where t.kind = 'starter'
    union all
    select t.user_id, t.recipe_id, case t.value when 'loved' then 4 when 'fine' then 2.5 when 'not_again' then 0 end::real, 1::real
    from public.taste_signals t where t.kind = 'rating'
    union all
    select s.user_id, s.recipe_id, case s.verdict::text when 'yes' then 3 when 'must' then 4 else 0 end::real, 0.5::real
    from public.swipes s
    where s.verdict::text <> 'pass'
      or exists (select 1 from public.taste_signals t where t.kind = 'reason' and t.value = 'not_for_me'
                 and t.user_id = s.user_id and t.deck_id = s.deck_id and t.recipe_id = s.recipe_id)
  ), kept as (
    select a.user_id, coalesce(r.copied_from, r.id) as recipe_id, a.y, a.w,
      sum(a.w * a.y) over (partition by a.user_id) / sum(a.w) over (partition by a.user_id) as m,
      count(*) over (partition by a.user_id) as n
    from answers a join public.recipes r on r.id = a.recipe_id
    where a.y is not null and not (a.user_id = any (coalesce(p_exclude, '{}')))
  )
  select coalesce(jsonb_object_agg(x.recipe_id, jsonb_build_array(round(x.s::numeric, 3), round(x.w::numeric, 3))), '{}'::jsonb)
  from (select k.recipe_id, sum(k.w * (k.y - k.m)) as s, sum(k.w) as w
        from kept k join public.recipes r on r.id = k.recipe_id and r.household_id is null
        where k.n >= 5 group by k.recipe_id) x;
$$;

-- Six answers each from Dora and Eli, so both count.
insert into taste_signals (user_id, recipe_id, kind, value)
select '00000000-0000-0000-0000-0000000db001', id, 'starter', case when rn % 2 = 0 then 'yes' else 'pass' end
from (select id, row_number() over (order by title) rn from recipes where household_id is null order by title limit 6) x;
insert into taste_signals (user_id, recipe_id, kind, value)
select '00000000-0000-0000-0000-0000000db002', id, 'starter', case when rn <= 2 then 'must' else 'sometimes' end
from (select id, row_number() over (order by title) rn from recipes where household_id is null order by title limit 6) x;
select refresh_population_stats();

create function pg_temp.same(a jsonb, b jsonb) returns boolean language sql as $$
  select (select count(*) from jsonb_object_keys(a)) = (select count(*) from jsonb_object_keys(b))
     and not exists (select 1 from jsonb_each(a) e
                     where not (b ? e.key)
                        or abs((e.value ->> 0)::numeric - (b -> e.key ->> 0)::numeric) > 0.002
                        or abs((e.value ->> 1)::numeric - (b -> e.key ->> 1)::numeric) > 0.002)
$$;
select pg_temp.check(pg_temp.same(population_answers('{}'), pg_temp.population_live('{}')), 'snapshot equals the live numbers');
select pg_temp.check(pg_temp.same(population_answers(array['00000000-0000-0000-0000-0000000db001']::uuid[]),
                                  pg_temp.population_live(array['00000000-0000-0000-0000-0000000db001']::uuid[])),
  'and with the eaters left out');
select pg_temp.check(not has_function_privilege('authenticated', 'public.refresh_population_stats()', 'execute')
                     and not has_table_privilege('authenticated', 'public.population_totals', 'select'),
  'the snapshot is the server''s');

-- ---------------------------------------------------------------------------
-- Retention
-- ---------------------------------------------------------------------------
insert into push_outbox (user_id, kind, created_at, sent_at) values
  ('00000000-0000-0000-0000-0000000db001', 'prompt', now() - interval '30 days', now() - interval '30 days'),
  ('00000000-0000-0000-0000-0000000db001', 'prompt', now() - interval '1 day', now() - interval '1 day');
insert into decks (id, household_id, for_date, started_by, who_eating, status)
values ('30000000-0000-0000-0000-0000000000d1', :'hd', current_date - 200, '00000000-0000-0000-0000-0000000db001',
        array['00000000-0000-0000-0000-0000000db001']::uuid[], 'closed');
insert into deck_cards (deck_id, recipe_id, position) values ('30000000-0000-0000-0000-0000000000d1', :'rc', 1);
select purge_stale_rows();
-- Sent ones only: enqueue_due_prompts() above runs on the real clock, and during
-- the household's evening window it queues an unsent prompt for the same person.
select pg_temp.check((select count(*) = 1 from push_outbox
                      where user_id = '00000000-0000-0000-0000-0000000db001' and sent_at is not null),
  'sent pushes go after 14 days');
select pg_temp.check((select count(*) = 0 from deck_cards where deck_id = '30000000-0000-0000-0000-0000000000d1')
                     and exists (select 1 from decks where id = '30000000-0000-0000-0000-0000000000d1'),
  'old decks lose their cards, not the deck');

-- ---------------------------------------------------------------------------
-- Regions and locales
-- ---------------------------------------------------------------------------
select pg_temp.refused(format('update households set region = %L where id = %L', 'mars', :'hd'), '23503', 'unknown region');
select pg_temp.refused(format('update profiles set locale = %L where id = %L', 'it', '00000000-0000-0000-0000-0000000db001'),
  'unsupported_locale', 'a locale the app isn''t translated into');
update profiles set locale = 'en' where id = '00000000-0000-0000-0000-0000000db001';
select pg_temp.check((select count(*) > 0 from recipes where language = 'en'), 'recipes keep their languages');

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
select pg_temp.check(not has_function_privilege('anon', 'public.my_household_id()', 'execute')
                     and has_function_privilege('authenticated', 'public.my_household_id()', 'execute')
                     and not has_function_privilege('anon', 'public.on_swipe()', 'execute'),
  'membership helpers for signed-in callers only; trigger functions not callable');

-- Clean up
delete from taste_signals where user_id in ('00000000-0000-0000-0000-0000000db001', '00000000-0000-0000-0000-0000000db002');
delete from push_outbox where user_id in ('00000000-0000-0000-0000-0000000db001', '00000000-0000-0000-0000-0000000db002');
delete from households where id in (:'hd', :'he');
delete from auth.users where id in ('00000000-0000-0000-0000-0000000db001', '00000000-0000-0000-0000-0000000db002');
select refresh_population_stats();
