-- The 109 seed recipes taken from recipe sites (the 'web' collection), hidden
-- since 20261127000001_hide_site_recipes.sql, are deleted: the seed library is
-- only our own recipes now. Households' own copies of them stay (copied_from
-- is cleared); the decks, swipes, meals and ratings that point at them go with them.
delete from public.recipes where household_id is null and collection = 'web';
