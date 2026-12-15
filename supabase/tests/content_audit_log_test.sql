-- Who changed the shared content (migrations/20270108000001_content_audit_log.sql).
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
  ('00000000-0000-0000-0000-0000000a0d01', 'editor@example.com', '{"first_name":"Editor"}');
insert into public.app_admins (user_id) values ('00000000-0000-0000-0000-0000000a0d01');
select count(*) as before from audit.content_changes \gset
select default_qty as milk_qty from products where household_id is null and search_key = 'lait' \gset

-- Without a signed-in person (migrations, seeds, service role): nothing.
update products set aliases = aliases || '{audit-test}' where household_id is null and search_key = 'lait';
select pg_temp.check((select count(*) = :before from audit.content_changes), 'migrations and seeds are not logged');

-- An editor's change: the changed columns only.
select pg_temp.act_as('00000000-0000-0000-0000-0000000a0d01');
select create_household('Edit', 'Europe/Paris');
update products set default_qty = 3.5 where household_id is null and search_key = 'lait';
select pg_temp.act_as(null);
select pg_temp.check((select count(*) = 1 from audit.content_changes where id > 0 and changed_by = '00000000-0000-0000-0000-0000000a0d01'
                      and table_name = 'products' and op = 'UPDATE'), 'an editor''s change is logged');
select pg_temp.check((select new = '{"default_qty": 3.5}'::jsonb from audit.content_changes
                      where changed_by = '00000000-0000-0000-0000-0000000a0d01' and table_name = 'products'),
                     'with only what changed');

-- A household's own item: not logged.
select pg_temp.act_as('00000000-0000-0000-0000-0000000a0d01');
select create_household_product(gen_random_uuid(), 'audit own thing', 'other');
select pg_temp.act_as(null);
select pg_temp.check((select count(*) = 1 from audit.content_changes where changed_by = '00000000-0000-0000-0000-0000000a0d01'),
                     'a household''s own rows are not logged');

-- Regional rows have a two-part key.
select pg_temp.act_as('00000000-0000-0000-0000-0000000a0d01');
update product_regions set listed = false where region = 'us'
  and product_id = (select id from products where household_id is null and search_key = 'lait');
select pg_temp.act_as(null);
select pg_temp.check((select row_key like '%/us' from audit.content_changes where table_name = 'product_regions'
                      and changed_by = '00000000-0000-0000-0000-0000000a0d01'), 'keyed by product and region');

-- Nobody reads it through the API.
select pg_temp.check(not has_schema_privilege('authenticated', 'audit', 'usage'), 'the audit schema is not exposed');

update product_regions set listed = true where region = 'us'
  and product_id = (select id from products where household_id is null and search_key = 'lait');
update products set default_qty = :'milk_qty', aliases = array_remove(aliases, 'audit-test') where household_id is null and search_key = 'lait';
delete from households where name = 'Edit';
delete from public.app_admins where user_id = '00000000-0000-0000-0000-0000000a0d01';
delete from auth.users where id = '00000000-0000-0000-0000-0000000a0d01';
delete from audit.content_changes where changed_by = '00000000-0000-0000-0000-0000000a0d01';

-- Ingredient names are keys (migrations/20270108000002_ingredient_key.sql).
do $$ begin
  update ingredient_catalog set name = 'avocado pear' where name = 'avocado';
  raise exception 'FAILED: an ingredient key was renamed';
exception when check_violation then raise notice 'ok - an ingredient key is not renamed by accident';
end $$;
do $$ begin
  insert into ingredient_catalog (name, name_fr) values ('Big  Tomato', 'grosse tomate');
  raise exception 'FAILED: a key with capitals was saved';
exception when check_violation then raise notice 'ok - keys are lowercase and trimmed';
end $$;
begin;
set local app.rename_ingredient = 'on';
update ingredient_catalog set name = 'avocado pear' where name = 'avocado';
select pg_temp.check(exists (select 1 from allergen_ingredients where ingredient = 'avocado pear')
                     or not exists (select 1 from allergen_ingredients where ingredient = 'avocado'), 'a migration can rename one on purpose');
rollback;
