-- Pantry nights: dinners made mostly from what keeps (canned fish and pulses,
-- eggs, cheese, onions, potatoes, cabbage), for the night the fridge is nearly
-- empty (docs/recipe-batch-2027-01-20min.md, second 200).
insert into public.tag_catalog (name, kind, name_en, name_fr, aliases)
select v.name, 'tag', v.name_en, v.name_fr, v.aliases
from (values
  ('pantry', 'Pantry', 'Placard', array['store cupboard', 'storecupboard', 'pantry staples', 'placard', 'fond de placard', 'dispensa']::text[])
) as v(name, name_en, name_fr, aliases)
where not exists (select 1 from public.tag_catalog t where t.household_id is null and t.name = v.name);
