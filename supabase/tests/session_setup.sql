-- Run before each test file (run_local.sh). The tests define their helpers in
-- pg_temp as postgres and call them as authenticated, but functions made after
-- migrations/20270112000001_security_hardening.sql are executable by nobody
-- until granted. This session's temporary schema gets the old default back.
\set ON_ERROR_STOP on
create temp table session_setup ();
do $$
begin
  execute format('alter default privileges in schema %I grant execute on functions to public', pg_my_temp_schema()::regnamespace);
end;
$$;
drop table session_setup;
