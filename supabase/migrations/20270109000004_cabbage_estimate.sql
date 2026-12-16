-- Prices: cabbage gets an estimate (follows 20270109000003_price_estimates.sql).
--
-- Open Prices has only three per-kg cabbage prices in France, one of them far
-- off, so the import writes none, and cabbage (in about a hundred recipes)
-- hid their cost. Its prices agree on about €2/kg.

create or replace function public.apply_price_estimates()
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_count int;
begin
  with v (ingredient, unit, median, pack_size) as (values
    ('cabbage', 'kg', 2, null),
    ('parsley', 'kg', 24, 0.05),
    ('fresh coriander', 'kg', 30, 0.03),
    ('fresh mint', 'kg', 30, 0.03),
    ('dill', 'kg', 30, 0.03),
    ('fresh basil', 'kg', 40, 0.03),
    ('chives', 'kg', 40, 0.03),
    ('tarragon', 'kg', 40, 0.03),
    ('thai basil', 'kg', 40, 0.03),
    ('spring onion', 'kg', 10, 0.15),
    ('lemongrass', 'kg', 12, null),
    ('celery', 'kg', 3.5, null),
    ('fennel', 'kg', 3.5, null),
    ('bean sprouts', 'kg', 6, 0.2),
    ('bok choy', 'kg', 4, null),
    ('kale', 'kg', 6, 0.2),
    ('snow peas', 'kg', 12, 0.2),
    ('broad beans', 'kg', 6, null),
    ('hake', 'kg', 16, null),
    ('sea bass', 'kg', 18, null),
    ('sea bream', 'kg', 18, null),
    ('tuna steak', 'kg', 30, null),
    ('ground turkey', 'kg', 13, 0.35),
    ('ground chicken', 'kg', 13, 0.35),
    ('ground pork', 'kg', 10, 0.5),
    ('paneer', 'kg', 20, 0.2),
    ('soba noodles', 'kg', 12, 0.25),
    ('panko', 'kg', 10, 0.2),
    ('sherry', 'l', 12, 0.75),
    ('chilli oil', 'l', 25, 0.2)
  )
  insert into public.product_prices
    (product_id, market, unit, median, pack_size, sample_size, observed_from, observed_to, source)
  select p.id, 'fr', v.unit, v.median, v.pack_size, 1, current_date, current_date, 'estimate'
  from v join public.products p on p.household_id is null and p.ingredient = v.ingredient
  on conflict (product_id, market) do update set
    unit = excluded.unit, median = excluded.median, pack_size = excluded.pack_size,
    observed_from = excluded.observed_from, observed_to = excluded.observed_to, computed_at = now()
  where public.product_prices.source = 'estimate';
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke execute on function public.apply_price_estimates() from public, anon, authenticated;
select public.apply_price_estimates();
