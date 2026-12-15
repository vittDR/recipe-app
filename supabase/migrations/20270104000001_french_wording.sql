-- Calques in the French translations of the seed recipes, as in recipes.json
-- (seed_library.sql does the same). Households' own copies are left alone.
-- - "pour les 3 dernières minutes" ("for the last 3 minutes"): "pendant les 3 dernières minutes".
-- - "juste cuit / tendre" ("just cooked"): "tout juste cuit"; eggs "juste pris": "tout juste saisis".
-- - "juste jusqu'à ce que" ("just until"): "jusqu'à ce que".
-- - "oignon vert" ("green onion"): "oignon nouveau", as in the rest of the library.
-- - basil that "flétrit" ("wilts") now "tombe".
create function pg_temp.french_fix(t text) returns text language sql immutable as $$
  select regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(t, 'pour (la dernière|les (?:[0-9]+(?: à [0-9]+| min [0-9]+)? )?dernières)', 'pendant \1', 'g'), 'juste jusqu''à ce qu', 'jusqu''à ce qu', 'g'), 'qu''ils soient (?:tout )?juste pris', 'qu''ils soient tout juste saisis', 'g'), '(?:tout )?juste prise', 'tout juste saisie', 'g'), '(?:tout )?juste pris(?![a-z])', 'tout juste saisi', 'g'), '(?<!tout )juste (cuite?s?|tendres?|tombée?s?|rosée?s?|nacrée?s?|épaissie|souple|roses|opaques|fermes?|dorées|attendri)', 'tout juste \1', 'g'), 'oignons verts', 'oignons nouveaux', 'g'), 'oignon vert', 'oignon nouveau', 'g'), 'qu''il flétrisse', 'qu''il tombe', 'g'), 'qu''elles flétrissent', 'qu''elles tombent', 'g')
$$;

update public.recipes
set translations = jsonb_set(jsonb_set(translations,
      '{fr,title}', to_jsonb(pg_temp.french_fix(translations->'fr'->>'title'))),
      '{fr,steps}', pg_temp.french_fix((translations->'fr'->'steps')::text)::jsonb)
where household_id is null
  and translations->'fr'->'steps' is not null
  and pg_temp.french_fix((translations->'fr')::text) <> (translations->'fr')::text;
