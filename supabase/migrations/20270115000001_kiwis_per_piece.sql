-- Kiwis: priced per piece, in the category Open Prices uses.
-- 20270109000001_prices mapped them to en:kiwifruits per kg: that category has
-- no prices at all (they're under en:kiwis), so kiwis never got a reference,
-- and French shops mostly price them per piece (35 of the 49 French loose
-- prices of 2026). The weekly import (scripts/prices/open_prices.py) fills the
-- reference on its next run. A household's own kiwi price keeps the unit it
-- was set in.
update public.products
   set price_category = 'en:kiwis', price_unit = 'piece'
 where household_id is null and price_category = 'en:kiwifruits';
