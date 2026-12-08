-- Native push devices (migrations/20261219000001_native_push.sql).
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
  ('00000000-0000-0000-0000-00000000cc01', 'ana@example.com', '{"first_name":"Ana"}'),
  ('00000000-0000-0000-0000-00000000cc02', 'ben@example.com', '{"first_name":"Ben"}');

-- Ana registers her phone.
select pg_temp.act_as('00000000-0000-0000-0000-00000000cc01');
select claim_push_device('ExponentPushToken[phone-1]', 'ios');
select pg_temp.check((select count(*) from push_devices) = 1, 'a person sees their own device');

-- Ben can't see it, and can't take it over by writing the row himself.
select pg_temp.act_as('00000000-0000-0000-0000-00000000cc02');
select pg_temp.check((select count(*) from push_devices) = 0, 'devices are private to their owner');
do $$ begin
  begin
    update push_devices set user_id = auth.uid() where token = 'ExponentPushToken[phone-1]';
    insert into push_devices (token, user_id, platform) values ('ExponentPushToken[phone-1]', auth.uid(), 'ios');
    raise exception 'FAILED: wrote someone else''s device';
  exception when unique_violation or insufficient_privilege then
    raise notice 'ok - another person cannot overwrite a device row';
  end;
end $$;

-- Ben signs in on Ana's phone: the token moves to him.
select claim_push_device('ExponentPushToken[phone-1]', 'ios');
select pg_temp.check((select count(*) from push_devices) = 1, 'signing in on a phone claims its token');
select pg_temp.act_as('00000000-0000-0000-0000-00000000cc01');
select pg_temp.check((select count(*) from push_devices) = 0, 'the previous owner no longer gets its pushes');

-- Bad platform and signed-out calls are refused.
select pg_temp.act_as('00000000-0000-0000-0000-00000000cc02');
do $$ begin
  begin
    perform claim_push_device('ExponentPushToken[phone-2]', 'web');
    raise exception 'FAILED: accepted a web platform';
  exception when check_violation then
    raise notice 'ok - platform is ios or android';
  end;
end $$;
select pg_temp.act_as(null);
reset role;
do $$ begin
  begin
    set local role anon;
    perform claim_push_device('ExponentPushToken[phone-3]', 'android');
    raise exception 'FAILED: anon claimed a device';
  exception when insufficient_privilege then
    raise notice 'ok - signed-out callers cannot claim a device';
  end;
end $$;
reset role;

-- Deleting the account removes its devices.
delete from auth.users where id = '00000000-0000-0000-0000-00000000cc02';
select pg_temp.check((select count(*) from push_devices) = 0, 'devices go with the account');
