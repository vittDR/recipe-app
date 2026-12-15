-- Calques and slips in the French translations of the seed recipes, as in recipes.json
-- (seed_library.sql does the same). Households' own copies are left alone.
-- - "au / le / du air fryer": "air" starts with a vowel, so "à l'air fryer", "l'air fryer", "de l'air fryer".
-- - "pour les 3 dernières minutes" ("for the last 3 minutes"): "pendant les 3 dernières minutes".
-- - "juste cuit / tendre / pris" ("just cooked"): "tout juste cuit"; "juste jusqu'à ce que": "juste le temps que".
-- - "oignon vert" ("green onion"): "oignon nouveau", as in the rest of the library.
-- - basil that "flétrit" ("wilts") now "tombe"; "la huiler": "l'huiler".
create function pg_temp.french_fix(t text) returns text language sql immutable as $$
  select regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(t, 'Au air fryer', 'À l''air fryer', 'g'), 'au air fryer', 'à l''air fryer', 'g'), 'Le air fryer', 'L''air fryer', 'g'), 'le air fryer', 'l''air fryer', 'g'), 'du air fryer', 'de l''air fryer', 'g'), 'à la friteuse à air', 'à l''air fryer', 'g'), 'pour (la dernière|les (?:[0-9]+(?: à [0-9]+| min [0-9]+)? )?dernières)', 'pendant \1', 'g'), 'juste jusqu''à ce qu', 'juste le temps qu', 'g'), '(?<!tout )juste (cuite?s?|tendres?|prise?s?|tombée?s?|rosée?s?|nacrée?s?|épaissie|souple|roses|opaques|fermes?|dorées|attendri)', 'tout juste \1', 'g'), 'oignons verts', 'oignons nouveaux', 'g'), 'oignon vert', 'oignon nouveau', 'g'), 'qu''il flétrisse', 'qu''il tombe', 'g'), 'qu''elles flétrissent', 'qu''elles tombent', 'g'), 'la huiler', 'l''huiler', 'g')
$$;

update public.recipes
set translations = jsonb_set(jsonb_set(translations,
      '{fr,title}', to_jsonb(pg_temp.french_fix(translations->'fr'->>'title'))),
      '{fr,steps}', pg_temp.french_fix((translations->'fr'->'steps')::text)::jsonb)
where household_id is null
  and translations->'fr'->'steps' is not null
  and pg_temp.french_fix((translations->'fr')::text) <> (translations->'fr')::text;
