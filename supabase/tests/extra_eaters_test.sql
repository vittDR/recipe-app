-- People who eat but don't choose (migrations/20261209000001_extra_eaters.sql).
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
  ('00000000-0000-0000-0000-00000000dd01', 'parent@example.com', '{"first_name":"Parent"}'),
  ('00000000-0000-0000-0000-00000000dd02', 'stranger@example.com', '{"first_name":"Stranger"}');

select pg_temp.act_as('00000000-0000-0000-0000-00000000dd01');
select create_household('Famille', 'Europe/Paris') as hid \gset
insert into household_eaters (name, age_band, portion) values ('Léa', '4-8', 0.5) returning id as lea \gset
insert into household_eaters (name, age_band, portion) values ('Mamie', '14+', 1) returning id as mamie \gset
-- What they don't eat is stored like a member's (migrations/20270107000004_eater_rules.sql).
insert into member_allergies (eater_id, allergen) values (:'lea', 'nuts');
insert into member_allergies (eater_id, group_key) values (:'mamie', 'cheese');
select pg_temp.check((select user_id is null from member_allergies where eater_id = :'lea'), 'an extra eater''s allergy has no user');
select pg_temp.check(exists (select 1 from member_allergies where eater_id = :'mamie' and group_key = 'cheese'), 'an extra eater can be allergic to a group');
insert into taste_rules (eater_id, kind, value, product_id)
select :'lea', 'never', name_fr, id from products where household_id is null order by name_fr limit 1;
select pg_temp.check((select count(*) = 1 from taste_rules where eater_id = :'lea' and kind = 'never'), 'and never eat a product');
do $$ begin
  insert into member_allergies (eater_id, allergen) select eater_id, allergen from member_allergies where allergen = 'nuts' and eater_id is not null;
  raise exception 'FAILED: the same allergy twice';
exception when unique_violation then raise notice 'ok - one row per allergy';
end $$;
select pg_temp.check((select count(*) = 2 and bool_and(household_id = :'hid') from household_eaters), 'a member adds extra eaters to the household');

-- save_eater: the person and their lists in one go; the lists replace what was stored.
select save_eater(null, ' Tom ', '9-13', 0.75, '{milk,eggs}', '{cheese}',
                  array(select id from products where household_id is null order by name_fr limit 2)) as tom \gset
select pg_temp.check((select name = 'Tom' from household_eaters where id = :'tom'), 'save_eater adds someone');
select pg_temp.check((select count(*) = 3 from member_allergies where eater_id = :'tom'), 'with their allergies and groups');
select pg_temp.check((select count(*) = 2 from taste_rules where eater_id = :'tom' and kind = 'never'), 'and their never items');
select save_eater(:'tom', 'Tom', '9-13', 1, '{eggs}', '{}',
                  array(select id from products where household_id is null order by name_fr limit 1));
select pg_temp.check((select array_agg(coalesce(allergen, group_key)) = '{eggs}' from member_allergies where eater_id = :'tom'),
                     'saving again replaces the allergies');
select pg_temp.check((select count(*) = 1 from taste_rules where eater_id = :'tom'), 'and the never items');
select pg_temp.check((select portion = 1 from household_eaters where id = :'tom'), 'and the portion');
delete from household_eaters where id = :'tom';
select pg_temp.check(not exists (select 1 from member_allergies where eater_id = :'tom')
                     and not exists (select 1 from taste_rules where eater_id = :'tom'), 'removing someone removes their lists');

do $$ begin
  insert into household_eaters (name, age_band, portion) values ('Tom', '9-13', 0.3);
  raise exception 'FAILED: a portion off the quarter steps was saved';
exception when check_violation then raise notice 'ok - portions go in quarter steps';
end $$;
do $$ begin
  insert into household_eaters (name, age_band, portion) values ('Bébé', '0-3', 0.25);
  raise exception 'FAILED: a baby was saved';
exception when check_violation then raise notice 'ok - no 0-3 age band';
end $$;

-- The pot: 1 serving for the member, plus the extra eaters at the table.
insert into recipes (household_id, title, source_type) values (:'hid', 'Gratin', 'typed') returning id as rid \gset
select pg_temp.act_as(null);
update recipes set kcal_per_serving = 600, protein_g_per_serving = 30 where id = :'rid';
select pg_temp.act_as('00000000-0000-0000-0000-00000000dd01');
select pg_temp.check((select pot_servings = 2.5 from my_portion(:'rid')), 'no deck: everyone, 1 + 0.5 + 1');
select pg_temp.check((select pot_servings = 1.5 from my_portion(:'rid', null, array[:'lea'::uuid])), 'tonight with Léa: 1 + 0.5');
select pg_temp.check((select pot_servings = 1 from my_portion(:'rid', null, '{}')), 'tonight alone: 1');
select pg_temp.check((select servings = 1 from my_portion(:'rid', null, array[:'lea'::uuid])), 'my own plate stays mine');

-- Another household sees none of them and can't add to this one.
select pg_temp.act_as('00000000-0000-0000-0000-00000000dd02');
select create_household('Ailleurs', 'Europe/Paris');
select pg_temp.check((select count(*) = 0 from household_eaters), 'other households see no extra eaters');
select pg_temp.check((select count(*) = 0 from member_allergies where eater_id is not null), 'nor their allergies');
select pg_temp.check((select count(*) = 0 from taste_rules where eater_id is not null), 'nor what they never eat');
do $$ begin
  insert into household_eaters (household_id, name, age_band, portion)
  select household_id, 'Intrus', '14+', 1 from household_eaters limit 1;
  insert into household_eaters (household_id, name, age_band, portion)
  values ((select id from households where name = 'Famille' limit 1), 'Intrus', '14+', 1);
  raise exception 'FAILED: wrote into another household';
exception when insufficient_privilege or not_null_violation or foreign_key_violation then
  raise notice 'ok - no extra eater in another household';
end $$;

select pg_temp.act_as(null);
select pg_temp.check((select extra_eaters = '{}' from decks limit 1) is not false, 'decks carry extra_eaters (empty by default)');
-- Leave nothing behind: later tests count households.
delete from households where name in ('Famille', 'Ailleurs');
delete from auth.users where id in ('00000000-0000-0000-0000-00000000dd01', '00000000-0000-0000-0000-00000000dd02');
