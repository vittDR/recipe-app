-- my_portion() and the functions under it (migrations/20261229000001_portion_parity.sql)
-- give the numbers they gave when the app stopped calling them: every case of
-- tests/fixtures/portions_frozen_sql.json, a copy of portions.json as it was then.
-- The app sizes plates in logic/portions.ts alone now (shared/lib/portion.ts tableFor);
-- the SQL stays, unchanged, for app versions released before, until it is dropped.
\set ON_ERROR_STOP on
\set fixtures `cat tests/fixtures/portions_frozen_sql.json`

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

-- Same number, give or take float4 (the SQL's real) against float8 (portions.ts).
create or replace function pg_temp.near(p_sql real, p_ts jsonb) returns boolean language sql as $$
  select case when p_ts is null or jsonb_typeof(p_ts) = 'null' then p_sql is null
    else p_sql is not null and abs(p_sql - (p_ts #>> '{}')::float8) <= 0.01 + 1e-5 * abs((p_ts #>> '{}')::float8) end;
$$;

create or replace function pg_temp.same_factors(p_sql jsonb, p_ts jsonb) returns boolean language sql as $$
  select bool_and(abs((p_sql ->> k)::float8 - (p_ts ->> k)::float8) < 1e-4)
  from unnest(array['protein', 'starch', 'veg', 'fat', 'rest']) k;
$$;

select set_config('test.fixtures', :'fixtures', false);

do $$
declare
  c jsonb;
  e jsonb;
  v_recipe public.recipes;
  v_parts jsonb;
  v_goals public.member_goals[];
  v_fat real;
  v_pot record;
  v_plate record;
  v_want jsonb;
  i int;
begin
  for c in select jsonb_array_elements(current_setting('test.fixtures')::jsonb -> 'cases') loop
    v_recipe := jsonb_populate_record(null::public.recipes, jsonb_build_object(
      'kcal_per_serving', c #> '{recipe,kcal_per_serving}',
      'protein_g_per_serving', c #> '{recipe,protein_g_per_serving}',
      'classification', jsonb_strip_nulls(jsonb_build_object('nutrition', c #> '{recipe,nutrition}', 'parts', c #> '{recipe,parts}'))));
    v_parts := c #> '{recipe,parts}';
    v_goals := array(select case when jsonb_typeof(x) = 'object' then jsonb_populate_record(null::public.member_goals, x) end
                     from jsonb_array_elements(c -> 'eaters') with ordinality t(x, n) order by n);

    v_fat := public.table_fat(v_recipe, v_parts, v_goals);
    perform pg_temp.check(pg_temp.near(v_fat, c #> '{expected,fat}'), format('%s: the pot''s fat (%s)', c ->> 'name', v_fat));

    select * into v_pot from public.table_pot(v_parts, v_goals, coalesce((c ->> 'extra')::real, 0), coalesce((c ->> 'guests')::int, 0), v_fat);
    perform pg_temp.check(pg_temp.near(v_pot.pot_servings, c #> '{expected,pot_servings}')
      and pg_temp.same_factors(v_pot.pot_factors, c #> '{expected,pot_factors}'),
      format('%s: the pot (%s, %s)', c ->> 'name', v_pot.pot_servings, v_pot.pot_factors));

    for i in 1 .. cardinality(v_goals) loop
      v_want := c #> array['expected', 'plates', (i - 1)::text];
      select * into v_plate from public.plate_eval(v_recipe, v_parts, v_goals[i], v_fat);
      perform pg_temp.check(
        pg_temp.near(v_plate.servings, v_want -> 'servings')
        and pg_temp.same_factors(v_plate.factors, v_want -> 'factors')
        and pg_temp.near(v_plate.kcal, v_want -> 'kcal')
        and pg_temp.near(v_plate.protein_g, v_want -> 'protein_g')
        and pg_temp.near(v_plate.carbs_g, v_want -> 'carbs_g')
        and pg_temp.near(v_plate.fat_g, v_want -> 'fat_g')
        and pg_temp.near(v_plate.fibre_g, v_want -> 'fibre_g')
        and v_plate.fits = (v_want ->> 'fits')::boolean,
        format('%s: plate %s (%s)', c ->> 'name', i, to_jsonb(v_plate)));
    end loop;
  end loop;
end $$ ;

-- my_portion() end to end: the table is the eaters given, extra eaters default to all of them.
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000df01', 'cook@example.com', '{"first_name":"Cook"}'),
  ('00000000-0000-0000-0000-00000000df02', 'partner@example.com', '{"first_name":"Partner"}');
select pg_temp.act_as('00000000-0000-0000-0000-00000000df01');
select create_household('Parité', 'Europe/Paris') as hid \gset
insert into household_eaters (name, age_band, portion) values ('Léa', '4-8', 0.5) returning id as lea \gset
insert into recipes (household_id, title, source_type) values (:'hid', 'Gratin', 'typed') returning id as rid \gset
select pg_temp.act_as(null);
insert into household_members (household_id, user_id) values (:'hid', '00000000-0000-0000-0000-00000000df02');
update recipes set kcal_per_serving = 600, protein_g_per_serving = 30 where id = :'rid';
insert into member_goals (user_id, dinner_kcal, dinner_protein_g) values ('00000000-0000-0000-0000-00000000df01', 900, 45);

select pg_temp.act_as('00000000-0000-0000-0000-00000000df01');
select pg_temp.check((select pot_servings = 2.5 from my_portion(:'rid')), 'no table: both members and Léa');
select pg_temp.check((select pot_servings = 2 from my_portion(:'rid', null, '{}')), 'no extra eaters: the two members');
select pg_temp.check((select pot_servings = 1.5 from my_portion(:'rid', '{00000000-0000-0000-0000-00000000df02}', null)),
  'not eating: the pot is my partner and Léa, without me');
select pg_temp.check((select servings = 1 and kcal = 600 from my_portion(:'rid', '{00000000-0000-0000-0000-00000000df02}', null)),
  'not eating: my own plate still comes back');
select pg_temp.check((select pot_servings = 1 from my_portion(:'rid', '{00000000-0000-0000-0000-00000000df02}', '{}')),
  'not eating, no extra eaters: my partner alone');
select pg_temp.check((select pot_servings = 22.5 from my_portion(:'rid', null, null, null, 50)), 'guests over 20 count as 20');

-- Leave nothing behind: later tests count households.
select pg_temp.act_as(null);
delete from households where id = :'hid';
delete from auth.users where id in ('00000000-0000-0000-0000-00000000df01', '00000000-0000-0000-0000-00000000df02');
