-- The database's amount_in() reads amounts as the apps' amountIn() does
-- (logic/measures.ts): every case of tests/fixtures/amounts.json, in both
-- systems, against what measures.ts gives (logic/tests/amountsParity.test.ts
-- checks the same file). scripts/check-amounts.ts compares every recipe line.
\set ON_ERROR_STOP on
\set fixtures `cat tests/fixtures/amounts.json`

select set_config('test.fixtures', :'fixtures', false);

do $$
declare
  c jsonb;
  v_system text;
  v_got record;
  v_want jsonb;
  v_failed int := 0;
  v_cases int := 0;
begin
  for c in select jsonb_array_elements(current_setting('test.fixtures')::jsonb -> 'cases') loop
    v_cases := v_cases + 1;
    foreach v_system in array array['metric', 'us'] loop
      select * into v_got from public.amount_in((c ->> 'q')::double precision, c ->> 'u', c ->> 'n', v_system);
      v_want := c -> 'expected' -> v_system;
      if v_want is null then
        raise exception 'FAILED: no expected amounts for % % % (UPDATE_AMOUNT_FIXTURES=1)', c ->> 'q', c ->> 'u', c ->> 'n';
      end if;
      if v_got.unit is distinct from v_want ->> 'unit'
         or (v_got.quantity is null) <> (jsonb_typeof(v_want -> 'quantity') = 'null')
         or abs(round(v_got.quantity::numeric, 6) - (v_want ->> 'quantity')::numeric) > 1e-6 then
        v_failed := v_failed + 1;
        raise notice 'differs - %: % % %: database % %, apps % %', v_system, c ->> 'q', c ->> 'u', c ->> 'n',
          v_got.quantity, v_got.unit, v_want ->> 'quantity', v_want ->> 'unit';
      end if;
    end loop;
  end loop;
  if v_failed > 0 then
    raise exception 'FAILED: amount_in() and amountIn() differ on % of % readings', v_failed, 2 * v_cases;
  end if;
  raise notice 'ok - amount_in() reads the % cases of amounts.json as amountIn() does, in both systems', v_cases;
end $$;
