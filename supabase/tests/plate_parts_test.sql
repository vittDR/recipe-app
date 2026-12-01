-- Each part of a plate fitted on its own (migrations/20261214000001_plate_parts.sql,
-- 20261215000001_default_dinner.sql, 20261218000001_portion_fit.sql).
-- The numbers match logic/tests/portions.test.ts: planPlate and plate_factors agree.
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

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000ee001', 'plate@example.com', '{"first_name":"Plate"}');
select pg_temp.act_as('00000000-0000-0000-0000-0000000ee001');
select create_household('Assiettes', 'Europe/Paris') as hid \gset
insert into recipes (household_id, title, source_type) values (:'hid', 'Poulet pâtes brocoli', 'typed') returning id as rid \gset

-- 700 kcal and 40 g protein a serving: 200 kcal of chicken, 300 of pasta, 50 of vegetables, 150 of sauce.
select pg_temp.act_as(null);
update recipes set kcal_per_serving = 700, protein_g_per_serving = 40, classification = '{
  "nutrition": {"kcal": 700, "protein_g": 40, "carbs_g": 70, "fat_g": 25, "fiber_g": 7},
  "parts": {
    "protein": {"kcal": 200, "protein_g": 30, "carbs_g": 0, "fat_g": 8, "fiber_g": 0},
    "starch": {"kcal": 300, "protein_g": 8, "carbs_g": 60, "fat_g": 1, "fiber_g": 3},
    "veg": {"kcal": 50, "protein_g": 2, "carbs_g": 8, "fat_g": 0, "fiber_g": 4},
    "rest": {"kcal": 150, "protein_g": 0, "carbs_g": 2, "fat_g": 16, "fiber_g": 0}}}'
where id = :'rid';
select pg_temp.act_as('00000000-0000-0000-0000-0000000ee001');

insert into member_goals (user_id, dinner_kcal, dinner_protein_g) values (auth.uid(), 550, 0);
select pg_temp.check((select factors = '{"protein": 1, "starch": 0.4, "veg": 1.5, "fat": 1, "rest": 1}'::jsonb
                             and abs(kcal - 545) < 0.5 and fits from my_portion(:'rid')),
                     'a lower calorie target comes out of the starch; vegetables keep the plate full');

update member_goals set dinner_kcal = 900, dinner_protein_g = 50 where user_id = auth.uid();
select pg_temp.check((select factors = '{"protein": 1.35, "starch": 1.45, "veg": 1, "fat": 1, "rest": 1}'::jsonb
                             and abs(kcal - 905) < 0.5 and abs(protein_g - 54.1) < 0.05 from my_portion(:'rid')),
                     'more protein from the protein, then the starch makes up the calories');

update member_goals set dinner_kcal = 700, dinner_protein_g = 40, dinner_carbs_g = 50, dinner_fibre_g = 9 where user_id = auth.uid();
select pg_temp.check((select factors = '{"protein": 1.5, "starch": 0.6, "veg": 1.5, "fat": 1, "rest": 1}'::jsonb from my_portion(:'rid')),
                     'a carbs ceiling trims the starch, fibre adds vegetables, protein makes up the calories');

-- The pot: the member's plate plus an extra eater at their portion on every part.
insert into household_eaters (name, age_band, portion) values ('Léa', '4-8', 0.5);
select pg_temp.check((select pot_factors = '{"protein": 2, "starch": 1.1, "veg": 2, "fat": 1.5, "rest": 1.5}'::jsonb
                             and pot_servings = 1.5 from my_portion(:'rid')), 'the pot sums the plates part by part');

-- Parts passed by the app win over the stored ones; no parts, the plate is scaled as a whole.
select pg_temp.check((select factors = '{"protein": 1, "starch": 1, "veg": 1, "fat": 1, "rest": 1}'::jsonb
                      from my_portion(:'rid', null, null, '"none"'::jsonb)), 'no parts: one serving of everything');
-- A calorie goal sizes the plate: servings don't count while it's on.
update member_goals set dinner_kcal = 900, dinner_protein_g = null, dinner_carbs_g = null, dinner_fibre_g = null, servings = 1.5
where user_id = auth.uid();
select pg_temp.check((select servings = 1 and factors = '{"protein": 1.45, "starch": 1.35, "veg": 1, "fat": 1, "rest": 1}'::jsonb
                      from my_portion(:'rid')), 'with a calorie goal, servings are ignored');
-- No goals: that many standard dinners (750 kcal, 45 g protein each).
update member_goals set dinner_kcal = null where user_id = auth.uid();
select pg_temp.check((select servings = 1.5 and factors = '{"protein": 1.75, "starch": 1.6, "veg": 1.5, "fat": 1.5, "rest": 1.5}'::jsonb
                             and abs(kcal - 1130) < 0.5 from my_portion(:'rid')), 'no goals: servings of a standard dinner');
update member_goals set servings = 0.75 where user_id = auth.uid();
select pg_temp.check((select factors = '{"protein": 0.85, "starch": 0.75, "veg": 1, "fat": 0.75, "rest": 0.75}'::jsonb
                      from my_portion(:'rid')), 'a small eater still gets a full serving of vegetables');

-- The fat: an oily dish (240 kcal of oil a serving) and a 450 kcal goal. The oil can't be cut for one
-- plate, so it's cut in the pot, for everyone, extra eaters too (portions.test.ts, the same numbers).
select pg_temp.act_as(null);
update recipes set kcal_per_serving = 850 where id = :'rid';
select pg_temp.act_as('00000000-0000-0000-0000-0000000ee001');
update member_goals set dinner_kcal = 450, dinner_protein_g = 30, servings = 1 where user_id = auth.uid();
select pg_temp.check((select factors = '{"protein": 0.85, "starch": 0.25, "veg": 1.75, "fat": 0.5, "rest": 1}'::jsonb
                             and abs(kcal - 512.5) < 0.5 and fits
                             and (pot_factors ->> 'fat')::real = 0.75
                      from my_portion(:'rid', null, null, '{
    "protein": {"kcal": 200, "protein_g": 30, "carbs_g": 0, "fat_g": 8, "fiber_g": 0},
    "starch": {"kcal": 300, "protein_g": 8, "carbs_g": 60, "fat_g": 1, "fiber_g": 3},
    "veg": {"kcal": 50, "protein_g": 2, "carbs_g": 8, "fat_g": 0, "fiber_g": 4},
    "fat": {"kcal": 240, "protein_g": 0, "carbs_g": 0, "fat_g": 27, "fiber_g": 0},
    "rest": {"kcal": 60, "protein_g": 0, "carbs_g": 2, "fat_g": 6, "fiber_g": 0}}'::jsonb)),
                     'an oily dish: the pot keeps half its oil, for everyone');
