-- "Your price" in the unit the list is written in: a shampoo bought by the
-- bottle is priced per bottle, not per piece. The shop's containers join kg,
-- litre and piece (logic/prices.ts, OwnPriceUnit). Reference prices and price
-- checks keep to the three.
alter table public.household_prices drop constraint if exists household_prices_unit_check;
alter table public.household_prices add constraint household_prices_unit_check
  check (unit in ('kg', 'l', 'piece', 'pack', 'jar', 'bottle', 'can', 'bunch', 'bag', 'stalk'));
