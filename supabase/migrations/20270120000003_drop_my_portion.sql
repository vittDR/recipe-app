-- ---------------------------------------------------------------------------
-- Drop the SQL plate sizing. Plates have been sized in the app only
-- (shared/lib/portion.ts tableFor(), logic/portions.ts) since #196; my_portion()
-- was kept for app builds released before that, and none of those builds has
-- been opened for over a week.
--
-- Its helpers go with it: nothing else calls plate_factors, plate_eval,
-- table_fat, table_pot, plate_servings or parts_sum.
-- ---------------------------------------------------------------------------

drop function if exists public.my_portion(uuid, uuid[], uuid[], jsonb, integer);
drop function if exists public.table_pot(jsonb, public.member_goals[], real, integer, real);
drop function if exists public.table_fat(public.recipes, jsonb, public.member_goals[]);
drop function if exists public.plate_eval(public.recipes, jsonb, public.member_goals, real);
drop function if exists public.plate_factors(jsonb, real, public.member_goals, real);
drop function if exists public.plate_servings(public.member_goals);
drop function if exists public.parts_sum(jsonb, text);
