-- Each part of a plate fitted on its own (migrations/20261214000001_plate_parts.sql,
-- 20261215000001_default_dinner.sql, 20261218000001_portion_fit.sql,
-- 20261220000001_portion_limits.sql, 20261223000001_couple_plates.sql).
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
select pg_temp.check((select factors = '{"protein": 0.85, "starch": 0.75, "veg": 1.25, "fat": 1, "rest": 1}'::jsonb
                             and abs(kcal - 607.5) < 0.5 and fits from my_portion(:'rid')),
                     'a lower calorie target comes out of the starch, down to 0.75; vegetables keep the plate full');

update member_goals set dinner_kcal = 900, dinner_protein_g = 50 where user_id = auth.uid();
select pg_temp.check((select factors = '{"protein": 1.35, "starch": 1.45, "veg": 1, "fat": 1, "rest": 1}'::jsonb
                             and abs(kcal - 905) < 0.5 and abs(protein_g - 54.1) < 0.05 from my_portion(:'rid')),
                     'more protein from the protein, then the starch makes up the calories');

update member_goals set dinner_kcal = 700, dinner_protein_g = 40, dinner_carbs_g = 50, dinner_fibre_g = 9 where user_id = auth.uid();
select pg_temp.check((select factors = '{"protein": 1.25, "starch": 0.75, "veg": 1.5, "fat": 1, "rest": 1}'::jsonb from my_portion(:'rid')),
                     'a carbs ceiling trims the starch, fibre adds vegetables, protein makes up the calories');

-- The pot: the member's plate plus an extra eater at their portion on every part.
insert into household_eaters (name, age_band, portion) values ('Léa', '4-8', 0.5);
select pg_temp.check((select pot_factors = '{"protein": 1.75, "starch": 1.25, "veg": 2, "fat": 1.5, "rest": 1.5}'::jsonb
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

-- The fat: an oily dish (240 kcal of oil a serving) and a 550 kcal goal. The oil can't be cut for one
-- plate, so it's cut in the pot, for everyone, extra eaters too (portions.test.ts, the same numbers).
select pg_temp.act_as(null);
update recipes set kcal_per_serving = 850 where id = :'rid';
select pg_temp.act_as('00000000-0000-0000-0000-0000000ee001');
update member_goals set dinner_kcal = 550, dinner_protein_g = 30, servings = 1 where user_id = auth.uid();
select pg_temp.check((select factors = '{"protein": 0.75, "starch": 0.75, "veg": 1.25, "fat": 0.5, "rest": 1}'::jsonb
                             and abs(kcal - 617.5) < 0.5 and fits
                             and (pot_factors ->> 'fat')::real = 0.75
                      from my_portion(:'rid', null, null, '{
    "protein": {"kcal": 200, "protein_g": 30, "carbs_g": 0, "fat_g": 8, "fiber_g": 0},
    "starch": {"kcal": 300, "protein_g": 8, "carbs_g": 60, "fat_g": 1, "fiber_g": 3},
    "veg": {"kcal": 50, "protein_g": 2, "carbs_g": 8, "fat_g": 0, "fiber_g": 4},
    "fat": {"kcal": 240, "protein_g": 0, "carbs_g": 0, "fat_g": 27, "fiber_g": 0},
    "rest": {"kcal": 60, "protein_g": 0, "carbs_g": 2, "fat_g": 6, "fiber_g": 0}}'::jsonb)),
                     'an oily dish: the pot keeps half its oil, for everyone');

-- A carbonara (portions.test.ts): its protein is guanciale and yolks, 11% of their calories. It isn't
-- raised for the protein target, nor the pasta cut under 0.75 to make room: short of protein, no fit.
insert into recipes (household_id, title, source_type) values (:'hid', 'Carbonara', 'typed') returning id as cid \gset
select pg_temp.act_as(null);
update recipes set kcal_per_serving = 832, protein_g_per_serving = 29, classification = '{
  "nutrition": {"kcal": 832, "protein_g": 29, "carbs_g": 57, "fat_g": 52, "fiber_g": 2},
  "parts": {
    "starch": {"kcal": 285, "protein_g": 10, "carbs_g": 57, "fat_g": 1, "fiber_g": 2},
    "protein": {"kcal": 450, "protein_g": 12, "carbs_g": 0, "fat_g": 44, "fiber_g": 0},
    "rest": {"kcal": 97, "protein_g": 7, "carbs_g": 0, "fat_g": 7, "fiber_g": 0}}}'
where id = :'cid';
select pg_temp.act_as('00000000-0000-0000-0000-0000000ee001');
delete from household_eaters;
update member_goals set dinner_kcal = 750, dinner_protein_g = 45 where user_id = auth.uid();
select pg_temp.check((select (factors ->> 'protein')::real = 1 and (factors ->> 'starch')::real = 0.75 and not fits
                      from my_portion(:'cid')),
                     'a fatty protein is not raised, nor the pasta cut for it: the plate misses');

-- Couples far apart (migrations/20261223000001_couple_plates.sql), the parts passed as the app does.
-- Served alongside, the starch goes down to a quarter; as the dish, three quarters (portions.test.ts).
insert into recipes (household_id, title, source_type) values (:'hid', 'Poulet riz', 'typed') returning id as kid \gset
select pg_temp.act_as(null);
update recipes set kcal_per_serving = 700, protein_g_per_serving = 40,
  classification = '{"nutrition": {"kcal": 700, "protein_g": 40, "carbs_g": 70, "fat_g": 25, "fiber_g": 7}}' where id = :'kid';
select pg_temp.act_as('00000000-0000-0000-0000-0000000ee001');
update member_goals set dinner_kcal = 450, dinner_protein_g = 30, dinner_carbs_g = null, dinner_fat_g = null, dinner_fibre_g = null,
  servings = 1 where user_id = auth.uid();
\set side_parts '{"starch_is_dish": false, "protein": {"kcal": 200, "protein_g": 30, "carbs_g": 0, "fat_g": 8, "fiber_g": 0}, "starch": {"kcal": 300, "protein_g": 8, "carbs_g": 60, "fat_g": 1, "fiber_g": 3}, "veg": {"kcal": 50, "protein_g": 2, "carbs_g": 8, "fat_g": 0, "fiber_g": 4}, "rest": {"kcal": 150, "protein_g": 0, "carbs_g": 2, "fat_g": 16, "fiber_g": 0}}'
select pg_temp.check((select factors = '{"protein": 0.85, "starch": 0.25, "veg": 1.75, "fat": 1, "rest": 1}'::jsonb
                             and abs(kcal - 482.5) < 0.5 and fits from my_portion(:'kid', null, null, :'side_parts'::jsonb)),
                     'rice with a curry: the starch goes down to a quarter, and a light plate fits');
select pg_temp.check((select factors = '{"protein": 0.75, "starch": 0.75, "veg": 1.25, "fat": 1, "rest": 1}'::jsonb and not fits
                      from my_portion(:'kid', null, null, jsonb_set(:'side_parts'::jsonb, '{starch_is_dish}', 'true'))),
                     'pasta: the starch keeps three quarters');
-- The protein up to 400 g as bought: 150 g a serving goes to 2.65 servings, not 2.
update member_goals set dinner_kcal = 1100, dinner_protein_g = 100 where user_id = auth.uid();
select pg_temp.check((select factors = '{"protein": 2.65, "starch": 1.2, "veg": 1, "fat": 1, "rest": 1}'::jsonb
                             and abs(protein_g - 91.1) < 0.1 and fits
                      from my_portion(:'kid', null, null, jsonb_set(:'side_parts'::jsonb, '{protein,grams}', '150'))),
                     'a high protein goal: a light serving goes past 2, up to 400 g, so the plate reaches it');
