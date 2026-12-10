-- Us: each member reads the others' diet and no-eats (not their loves, never
-- writes them); rules on a cuisine or dish; deleting an account hands the
-- household to the member who joined first, or deletes it when alone.
\set ON_ERROR_STOP on

create or replace function pg_temp.act_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_user::text, ''), false);
  if p_user is null then
    execute 'reset role';
  else
    execute 'set role authenticated';
  end if;
end $$;

create or replace function pg_temp.check(p_ok boolean, p_msg text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAILED: %', p_msg; end if;
  raise notice 'ok - %', p_msg;
end $$;

-- Runs p_sql and checks it fails (any error, or a write RLS silently skips).
create or replace function pg_temp.refused(p_sql text, p_msg text) returns void language plpgsql as $$
declare
  v_rows int;
begin
  begin
    execute p_sql;
    get diagnostics v_rows = row_count;
  exception when others then
    raise notice 'ok - % (%)', p_msg, sqlerrm;
    return;
  end;
  if v_rows > 0 then raise exception 'FAILED: % (% rows changed)', p_msg, v_rows; end if;
  raise notice 'ok - % (no rows)', p_msg;
end $$;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000007d1', 'sam@example.com', '{"first_name":"Sam"}'),
  ('00000000-0000-0000-0000-0000000007d2', 'noa@example.com', '{"first_name":"Noa"}'),
  ('00000000-0000-0000-0000-0000000007d3', 'lea@example.com', '{"first_name":"Léa"}'),
  ('00000000-0000-0000-0000-0000000007d4', 'solo@example.com', '{"first_name":"Solo"}'),
  ('00000000-0000-0000-0000-0000000007d5', 'out@example.com', '{"first_name":"Out"}');

-- Sam's household; Noa joins, then Léa.
select pg_temp.act_as('00000000-0000-0000-0000-0000000007d1');
select create_household('Sam & Noa', 'Europe/Paris') as hid \gset
select code as code1 from create_invite() \gset
insert into taste_rules (user_id, kind, value) values (auth.uid(), 'diet', 'vegetarian');
select pg_temp.act_as('00000000-0000-0000-0000-0000000007d2');
select redeem_invite(:'code1');
select pg_temp.act_as('00000000-0000-0000-0000-0000000007d1');
select code as code2 from create_invite() \gset
select pg_temp.act_as('00000000-0000-0000-0000-0000000007d3');
select redeem_invite(:'code2');
select pg_temp.act_as(null);
-- Joined in this order, whatever the clock did between statements.
update household_members set joined_at = now() - interval '3 days' where user_id = '00000000-0000-0000-0000-0000000007d1';
update household_members set joined_at = now() - interval '2 days' where user_id = '00000000-0000-0000-0000-0000000007d2';
update household_members set joined_at = now() - interval '1 day' where user_id = '00000000-0000-0000-0000-0000000007d3';

-- Noa's rules: a diet, a no-eat group, a love on a cuisine, a no-eat dish.
select pg_temp.act_as('00000000-0000-0000-0000-0000000007d2');
insert into taste_rules (user_id, kind, value) values (auth.uid(), 'diet', 'pescatarian');
insert into taste_rules (user_id, kind, value, group_key) values (auth.uid(), 'never', 'Champignons (tous)', 'mushrooms');
insert into taste_rules (user_id, kind, value, tag) values (auth.uid(), 'love', 'Japonais', 'japanese');
insert into taste_rules (user_id, kind, value, tag) values (auth.uid(), 'never', 'Curry', 'curry');
select pg_temp.check((select count(*) = 1 from taste_rules where tag = 'japanese' and kind = 'love'), 'a love rule on a cuisine');
select pg_temp.refused($$insert into taste_rules (user_id, kind, value, tag) values (auth.uid(), 'love', 'Japonais encore', 'japanese')$$,
                       'one rule per tag and kind');
select pg_temp.refused($$insert into taste_rules (user_id, kind, value, tag, group_key) values (auth.uid(), 'never', 'Both', 'thai', 'pork')$$,
                       'a rule is about one thing');
select pg_temp.refused($$insert into taste_rules (user_id, kind, value, tag) values (auth.uid(), 'diet', 'vegetarian', 'thai')$$,
                       'a diet has no tag');

-- Sam sees Noa's diet and no-eats, not what Noa loves, and can't write them.
select pg_temp.act_as('00000000-0000-0000-0000-0000000007d1');
select pg_temp.check((select count(*) = 3 from taste_rules where user_id = '00000000-0000-0000-0000-0000000007d2'),
                     'a member reads the others'' diet and no-eats');
select pg_temp.check((select count(*) = 0 from taste_rules where user_id = '00000000-0000-0000-0000-0000000007d2' and kind = 'love'),
                     'not what they love');
select pg_temp.refused($$update taste_rules set value = 'vegetarian' where user_id = '00000000-0000-0000-0000-0000000007d2'$$,
                       'a member can''t edit another''s rules');
select pg_temp.refused($$delete from taste_rules where user_id = '00000000-0000-0000-0000-0000000007d2'$$,
                       'or delete them');
select pg_temp.refused($$insert into taste_rules (user_id, kind, value, tag) values ('00000000-0000-0000-0000-0000000007d2', 'never', 'Thaï', 'thai')$$,
                       'or add to them');

-- An outsider reads none of it.
select pg_temp.act_as('00000000-0000-0000-0000-0000000007d5');
select pg_temp.check((select count(*) = 0 from taste_rules where user_id <> auth.uid()), 'an outsider reads no one''s rules');

-- Only the delete-account function may prepare a deletion.
select pg_temp.act_as('00000000-0000-0000-0000-0000000007d2');
select pg_temp.refused($$select prepare_account_deletion('00000000-0000-0000-0000-0000000007d1')$$,
                       'members can''t delete someone''s account');

-- Sam (the owner) started a deck, then deletes their account.
select pg_temp.act_as(null);
insert into decks (household_id, for_date, started_by, who_eating)
values (:'hid', current_date, '00000000-0000-0000-0000-0000000007d1', '{00000000-0000-0000-0000-0000000007d1}')
returning id as deck \gset
set role service_role;
select prepare_account_deletion('00000000-0000-0000-0000-0000000007d1');
reset role;
delete from auth.users where id = '00000000-0000-0000-0000-0000000007d1';
select pg_temp.check((select owner_id = '00000000-0000-0000-0000-0000000007d2' from households where id = :'hid'),
                     'the owner''s household passes to the member who joined first');
select pg_temp.check((select count(*) = 2 from household_members where household_id = :'hid'), 'the others stay');
select pg_temp.check((select started_by = '00000000-0000-0000-0000-0000000007d2' from decks where id = :'deck'),
                     'decks they started stay with the household');
select pg_temp.check((select count(*) = 0 from profiles where id = '00000000-0000-0000-0000-0000000007d1'), 'the profile goes');
select pg_temp.check((select count(*) = 0 from taste_rules where user_id = '00000000-0000-0000-0000-0000000007d1'), 'their tastes go');

-- Léa, not the owner, deletes theirs: ownership doesn't move.
set role service_role;
select prepare_account_deletion('00000000-0000-0000-0000-0000000007d3');
reset role;
delete from auth.users where id = '00000000-0000-0000-0000-0000000007d3';
select pg_temp.check((select owner_id = '00000000-0000-0000-0000-0000000007d2' from households where id = :'hid'),
                     'a member leaving keeps the owner');

-- Alone: the household goes with the account.
select pg_temp.act_as('00000000-0000-0000-0000-0000000007d4');
select create_household('Solo', 'Europe/Paris') as solo \gset
select pg_temp.act_as(null);
insert into decks (household_id, for_date, started_by, who_eating)
values (:'solo', current_date, '00000000-0000-0000-0000-0000000007d4', '{00000000-0000-0000-0000-0000000007d4}');
set role service_role;
select prepare_account_deletion('00000000-0000-0000-0000-0000000007d4');
reset role;
delete from auth.users where id = '00000000-0000-0000-0000-0000000007d4';
select pg_temp.check((select count(*) = 0 from households where id = :'solo'), 'alone: the household is deleted');
select pg_temp.check((select count(*) = 0 from decks where household_id = :'solo'), 'with its decks');

-- Someone without a household can delete theirs too.
set role service_role;
select prepare_account_deletion('00000000-0000-0000-0000-0000000007d5');
reset role;
delete from auth.users where id = '00000000-0000-0000-0000-0000000007d5';
select pg_temp.check((select count(*) = 0 from profiles where id = '00000000-0000-0000-0000-0000000007d5'), 'no household: just the account');
