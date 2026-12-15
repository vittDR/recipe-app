-- public.product_key() folds names as foldKey() in logic/text.ts does
-- (migrations/20270106000001_product_key_fold.sql): every case of
-- tests/fixtures/fold_keys.json (logic/tests/text.test.ts checks the same file).
\set ON_ERROR_STOP on
\set fixtures `cat tests/fixtures/fold_keys.json`
select set_config('test.fixtures', :'fixtures', false);

do $$
declare c jsonb;
begin
  for c in select * from jsonb_array_elements(current_setting('test.fixtures')::jsonb) loop
    if public.product_key(c ->> 'text') is distinct from c ->> 'key' then
      raise exception 'FAILED: product_key(%) = %, foldKey gives %', c ->> 'text', public.product_key(c ->> 'text'), c ->> 'key';
    end if;
  end loop;
  raise notice 'ok - product_key agrees with foldKey on every fixture';
end $$;
