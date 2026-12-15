-- Seed recipe steps said "Faire bouillir la bouilloire" (French) and "Far bollire /
-- Portare a bollore il bollitore" (Italian): word for word "boil the kettle", which
-- reads as boiling the kettle itself. They now boil the water in the kettle:
-- "Faire bouillir de l'eau à la bouilloire", "Far bollire l'acqua nel bollitore".
-- As in recipes.json; seed_library.sql does the same. Households' own copies are left alone.
create function pg_temp.kettle_fix(t text) returns text language sql immutable as $$
  select regexp_replace(regexp_replace(regexp_replace(regexp_replace(t,
    '([Ff])aire bouillir une bouilloire pleine', '\1aire bouillir une pleine bouilloire d''eau', 'g'),
    '([Ff])aire bouillir (?:la|une) bouilloire', '\1aire bouillir de l''eau à la bouilloire', 'g'),
    '([Ff]ar bollire|[Mm]ettere a bollire|[Pp]ortare a bollore|[Pp]ortare a ebollizione) un bollitore pieno', '\1 un bollitore pieno d''acqua', 'g'),
    '([Ff]ar bollire|[Mm]ettere a bollire|[Pp]ortare a bollore|[Pp]ortare a ebollizione) (?:il|un) bollitore(?! pieno)', '\1 l''acqua nel bollitore', 'g')
$$;

update public.recipes
set steps = pg_temp.kettle_fix(steps::text)::jsonb,
    translations = pg_temp.kettle_fix(translations::text)::jsonb
where household_id is null
  and (steps::text ~* 'bouillir (la|une) bouilloire|(bollire|bollore|ebollizione) (il|un) bollitore'
       or translations::text ~* 'bouillir (la|une) bouilloire|(bollire|bollore|ebollizione) (il|un) bollitore');
