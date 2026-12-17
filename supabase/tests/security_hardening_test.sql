-- Writes the database checks itself (migrations/20270110000001_security_hardening.sql
-- and 20270110000002_indexes_population_retention.sql): who wrote a list line,
-- a household's market against its region, addresses in recipes, and what a
-- test account's reset clears.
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
    if sqlerrm <> p_err and sqlstate <> p_err then raise exception 'FAILED: % (got % %)', p_msg, sqlstate, sqlerrm; end if;
    raise notice 'ok - % (%)', p_msg, sqlerrm;
    return;
  end;
  raise exception 'FAILED: %', p_msg;
end $$;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000d5e01', 'hana@example.com', '{"first_name":"Hana"}'),
  ('00000000-0000-0000-0000-0000000d5e02', 'ivo@example.com', '{"first_name":"Ivo"}'),
  ('00000000-0000-0000-0000-0000000d5e03', 'tester2@example.com', '{"first_name":"Tester"}');

select pg_temp.act_as('00000000-0000-0000-0000-0000000d5e01');
select create_household('Chez Hana', 'Europe/Paris') as hid \gset
select code from create_invite() \gset
select pg_temp.act_as('00000000-0000-0000-0000-0000000d5e02');
select redeem_invite(:'code');
select id as product from products where household_id is null and ingredient = 'onion' \gset

-- ---------------------------------------------------------------------------
-- List lines: added and ticked as oneself
-- ---------------------------------------------------------------------------
select put_grocery_item('44444444-0000-0000-0000-0000000d5e01', format('{"product_id":"%s"}', :'product')::jsonb);
select pg_temp.check((select added_by = auth.uid() from grocery_items where id = '44444444-0000-0000-0000-0000000d5e01'),
  'put_grocery_item writes the caller');
insert into grocery_items (id, household_id, name) values ('44444444-0000-0000-0000-0000000d5e02', :'hid', 'pain');
select pg_temp.check((select added_by = auth.uid() from grocery_items where id = '44444444-0000-0000-0000-0000000d5e02'),
  'a line written directly is the writer''s');
select pg_temp.refused(format($$insert into grocery_items (household_id, name, added_by) values (%L, 'x', '00000000-0000-0000-0000-0000000d5e01')$$, :'hid'),
  'added_by_not_caller', 'a line cannot be added in someone else''s name');
select pg_temp.refused($$update grocery_items set added_by = '00000000-0000-0000-0000-0000000d5e01' where id = '44444444-0000-0000-0000-0000000d5e02'$$,
  'added_by_not_caller', 'nor handed to someone else');
update grocery_items set checked_at = now(), checked_by = auth.uid() where id = '44444444-0000-0000-0000-0000000d5e01';
select pg_temp.check((select checked_by = auth.uid() from grocery_items where id = '44444444-0000-0000-0000-0000000d5e01'),
  'ticking a line is in one''s own name');
update grocery_items set checked_at = now(), checked_by = '00000000-0000-0000-0000-0000000d5e01' where id = '44444444-0000-0000-0000-0000000d5e02';
select pg_temp.check((select checked_by = '00000000-0000-0000-0000-0000000d5e01' from grocery_items where id = '44444444-0000-0000-0000-0000000d5e02'),
  'a partner''s tick can be put back (undoing a removal)');
update grocery_items set checked_at = null, checked_by = null where id = '44444444-0000-0000-0000-0000000d5e02';
select pg_temp.refused($$update grocery_items set checked_by = '00000000-0000-0000-0000-0000000d5e03' where id = '44444444-0000-0000-0000-0000000d5e02'$$,
  'checked_by_not_caller', 'but never in an outsider''s name');
update grocery_items set checked_at = null, checked_by = null where id = '44444444-0000-0000-0000-0000000d5e01';
select pg_temp.check((select checked_by is null from grocery_items where id = '44444444-0000-0000-0000-0000000d5e01'),
  'unticking clears it');
select pg_temp.act_as(null);
insert into grocery_items (household_id, name, added_by) values (:'hid', 'du serveur', '00000000-0000-0000-0000-0000000d5e01');
select pg_temp.check(exists (select 1 from grocery_items where name = 'du serveur' and added_by = '00000000-0000-0000-0000-0000000d5e01'),
  'the server writes any name');

-- ---------------------------------------------------------------------------
-- A household's market is its region's
-- ---------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-0000000d5e01');
select pg_temp.check((select market = 'fr' and region = 'eu' from households where id = :'hid'), 'Paris: the French market');
select pg_temp.refused(format($$update households set market = 'us' where id = %L$$, :'hid'), 'market_not_in_region',
  'a European household cannot take the US market');
update households set region = 'us' where id = :'hid';
select pg_temp.check((select market is null from households where id = :'hid'), 'moved to the US region in Paris: no market');
update households set region = 'eu' where id = :'hid';
select pg_temp.check((select market = 'fr' from households where id = :'hid'), 'back in Europe: the French market again');
update households set timezone = 'America/Chicago', region = 'us' where id = :'hid';
select pg_temp.check((select market = 'us' from households where id = :'hid'), 'to Chicago: the US market');
update households set market = null where id = :'hid';
select pg_temp.check((select market is null from households where id = :'hid'), 'a market can be left out');
update households set timezone = 'Europe/Paris', region = 'eu', market = 'fr' where id = :'hid';

-- ---------------------------------------------------------------------------
-- Addresses in recipes
-- ---------------------------------------------------------------------------
insert into recipes (household_id, title, source_type, source_url, image_path) values
  (:'hid', 'Linked', 'web', 'https://example.com/soup', 'https://cdn.example.com/soup.jpg'),
  (:'hid', 'Uploaded', 'typed', null, format('u/%s/0b5e0000-0000-0000-0000-000000000001.webp', :'hid')),
  (:'hid', 'Seeded', 'typed', null, 'seed/soup.0123456789.webp'),
  (:'hid', 'Old photo', 'typed', null, '/recipe-photos/soup.webp');
select pg_temp.check((select count(*) = 4 from recipes where household_id = :'hid'), 'web addresses, own uploads, seed keys and old paths');
select pg_temp.refused(format($$insert into recipes (household_id, title, source_type, source_url) values (%L, 'x', 'web', 'javascript:alert(1)')$$, :'hid'),
  'bad_source_url', 'a source that is not a web address is refused');
select pg_temp.refused(format($$insert into recipes (household_id, title, source_type, image_path) values (%L, 'x', 'typed', 'data:image/png;base64,AAAA')$$, :'hid'),
  'bad_image_path', 'a data: photo is refused');
select pg_temp.refused(format($$insert into recipes (household_id, title, source_type, image_path) values (%L, 'x', 'typed', 'u/%s/x.webp')$$,
                              :'hid', gen_random_uuid()),
  'bad_image_path', 'another household''s upload is refused');
select pg_temp.refused(format($$insert into recipes (household_id, title, source_type, image_path) values (%L, 'x', 'typed', 'u/%s/../x.webp')$$, :'hid', :'hid'),
  'bad_image_path', 'a path that climbs out is refused');
insert into recipes (household_id, title, source_type, image_path) values (:'hid', 'Dotted photo', 'web', 'https://example.com/img/photo..jpg?v=1');
select pg_temp.check((select count(*) = 1 from recipes where household_id = :'hid' and title = 'Dotted photo'),
  'a web photo whose address holds ".." is kept');
select pg_temp.refused(format($$update recipes set source_url = 'file:///etc/passwd' where household_id = %L and title = 'Linked'$$, :'hid'),
  'bad_source_url', 'and so is changing to one');
select pg_temp.act_as(null);
-- Rows from before are only checked when their address changes.
alter table recipes disable trigger recipes_addresses;
update recipes set image_path = 'blob:old' where household_id = :'hid' and title = 'Old photo';
alter table recipes enable trigger recipes_addresses;
update recipes set title = 'Old photo, renamed' where household_id = :'hid' and title = 'Old photo';
select pg_temp.check(exists (select 1 from recipes where title = 'Old photo, renamed'), 'an old row still takes other changes');

-- ---------------------------------------------------------------------------
-- A test account's reset leaves no trace in a real household
-- ---------------------------------------------------------------------------
insert into test_accounts (user_id) values ('00000000-0000-0000-0000-0000000d5e03');
select pg_temp.act_as('00000000-0000-0000-0000-0000000d5e01');
select code from create_invite() \gset
select pg_temp.act_as('00000000-0000-0000-0000-0000000d5e03');
select pg_temp.check(redeem_invite('ZZZZZZZZZZ') is null, 'the tester mistypes a code first');
select redeem_invite(:'code');
select claim_push_device('ExponentPushToken[tester-2]', 'ios');
select put_grocery_item('44444444-0000-0000-0000-0000000d5e03', format('{"product_id":"%s"}', :'product')::jsonb);
update grocery_items set checked_at = now(), checked_by = auth.uid() where id = '44444444-0000-0000-0000-0000000d5e02';
insert into household_recipes (recipe_id, stars) select id, 5 from recipes where household_id is null order by title limit 1;
select pg_temp.act_as(null);
select pg_temp.check((select rated_by = '00000000-0000-0000-0000-0000000d5e03' from household_recipes where household_id = :'hid'),
  'the tester rated a dish');
insert into auth.sessions (user_id) values ('00000000-0000-0000-0000-0000000d5e03');
select pg_temp.check(not exists (select 1 from household_members where user_id = '00000000-0000-0000-0000-0000000d5e03'), 'the tester left');
select pg_temp.check(not exists (select 1 from push_devices where user_id = '00000000-0000-0000-0000-0000000d5e03'), 'their phone is forgotten');
select pg_temp.check(not exists (select 1 from invite_attempts where user_id = '00000000-0000-0000-0000-0000000d5e03'), 'and their tries');
select pg_temp.check((select stars = 5 and rated_by is null from household_recipes where household_id = :'hid'),
  'the household keeps the rating, without the tester''s name');
select pg_temp.check((select added_by is null from grocery_items where id = '44444444-0000-0000-0000-0000000d5e03')
                     and (select checked_by is null and checked_at is not null from grocery_items where id = '44444444-0000-0000-0000-0000000d5e02'),
  'and the list lines, without the tester''s name');

delete from test_accounts where user_id = '00000000-0000-0000-0000-0000000d5e03';
delete from households where id = :'hid';
delete from push_outbox where user_id::text like '00000000-0000-0000-0000-0000000d5e0%';
delete from auth.users where id::text like '00000000-0000-0000-0000-0000000d5e0%';
