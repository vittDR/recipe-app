-- Plates that keep the dish: neither part is pushed past what the dish still
-- is (logic/portions.ts PART_LIMITS, LEAN_PROTEIN_SHARE).
--
-- * The starch base goes down to 0.75 of a serving at least (was 0.25): a
--   carbonara keeps its pasta. A plate it can't bring near the calories
--   doesn't fit, and isn't proposed.
-- * The protein is raised toward the protein target only when at least 20% of
--   its calories come from protein: more guanciale, sausage or yolks adds far
--   more fat than protein, and the starch was cut to make room for it. Such a
--   plate falls short of protein and doesn't fit instead.
--
-- plate_factors() as in 20261218000001_portion_fit.sql otherwise.

create or replace function public.plate_factors(p_parts jsonb, p_servings real, p_goal public.member_goals, p_fat real default 1)
returns jsonb
language plpgsql immutable set search_path = ''
as $$
declare
  s numeric := coalesce(nullif(p_servings, 0), 1);
  vs numeric := greatest(s, 1);
  keys text[] := array['protein', 'starch', 'veg', 'fat', 'rest'];
  f jsonb;
  v_kcal numeric := coalesce(nullif(p_goal.dinner_kcal, 0), 750 * s);
  v_protein numeric := coalesce(nullif(p_goal.dinner_protein_g, 0), 45 * v_kcal / 750);
  v_carbs numeric := nullif(p_goal.dinner_carbs_g, 0);
  v_fibre numeric := nullif(p_goal.dinner_fibre_g, 0);
  p_kcal numeric := coalesce((p_parts -> 'protein' ->> 'kcal')::numeric, 0);
  p_prot numeric := coalesce((p_parts -> 'protein' ->> 'protein_g')::numeric, 0);
  s_kcal numeric := coalesce((p_parts -> 'starch' ->> 'kcal')::numeric, 0);
  s_carbs numeric := coalesce((p_parts -> 'starch' ->> 'carbs_g')::numeric, 0);
  v_veg_kcal numeric := coalesce((p_parts -> 'veg' ->> 'kcal')::numeric, 0);
  v_veg_fibre numeric := coalesce((p_parts -> 'veg' ->> 'fiber_g')::numeric, 0);
  x numeric;
  v_floor numeric;
  p text;
begin
  if p_parts is null then
    return jsonb_build_object('protein', s, 'starch', s, 'veg', s, 'fat', s * coalesce(p_fat, 1), 'rest', s);
  end if;
  f := jsonb_build_object('protein', s, 'starch', s, 'veg', vs, 'fat', s * coalesce(p_fat, 1), 'rest', s);

  -- 1. Protein up to its target, if it's lean; vegetables to the fibre target.
  if p_kcal > 0 and 4 * p_prot / p_kcal >= 0.2 then
    x := (f ->> 'protein')::numeric + (v_protein - public.parts_total(p_parts, f, 'protein_g')) / p_prot;
    f := f || jsonb_build_object('protein', least(2 * s, greatest(0.6 * s, greatest(s, x))));
  end if;
  if v_fibre is not null and v_veg_fibre > 0 then
    x := (f ->> 'veg')::numeric + (v_fibre - public.parts_total(p_parts, f, 'fiber_g')) / v_veg_fibre;
    f := f || jsonb_build_object('veg', least(2.5 * vs, greatest(vs, x)));
  end if;

  -- 2. The starch base to the calories, under the carbs.
  if s_kcal > 0 then
    x := (f ->> 'starch')::numeric + (v_kcal - public.parts_total(p_parts, f, 'kcal')) / s_kcal;
    f := f || jsonb_build_object('starch', least(2 * s, greatest(0.75 * s, x)));
    if v_carbs is not null and s_carbs > 0 and public.parts_total(p_parts, f, 'carbs_g') > v_carbs then
      x := (f ->> 'starch')::numeric + (v_carbs - public.parts_total(p_parts, f, 'carbs_g')) / s_carbs;
      f := f || jsonb_build_object('starch', least(2 * s, greatest(0.75 * s, least((f ->> 'starch')::numeric, x))));
    end if;
  end if;

  -- 3. Vegetables make up the starch taken off; then the starch again.
  if v_veg_kcal > 0 and (f ->> 'starch')::numeric < s then
    f := f || jsonb_build_object('veg', least(2.5 * vs, greatest(vs,
      greatest((f ->> 'veg')::numeric, vs + (s - (f ->> 'starch')::numeric)))));
    if s_kcal > 0 then
      x := (f ->> 'starch')::numeric + (v_kcal - public.parts_total(p_parts, f, 'kcal')) / s_kcal;
      f := f || jsonb_build_object('starch', least(2 * s, greatest(0.75 * s, x)));
      if v_carbs is not null and s_carbs > 0 and public.parts_total(p_parts, f, 'carbs_g') > v_carbs then
        x := (f ->> 'starch')::numeric + (v_carbs - public.parts_total(p_parts, f, 'carbs_g')) / s_carbs;
        f := f || jsonb_build_object('starch', least(2 * s, greatest(0.75 * s, least((f ->> 'starch')::numeric, x))));
      end if;
    end if;
  end if;

  -- 4. Still over: protein trimmed, never under its target (rounded up to a step).
  if p_kcal > 0 and public.parts_total(p_parts, f, 'kcal') > v_kcal then
    v_floor := greatest(0.6 * s, case when p_prot > 0
      then (f ->> 'protein')::numeric + (v_protein - public.parts_total(p_parts, f, 'protein_g')) / p_prot else 0 end);
    v_floor := round(ceil(v_floor / 0.05 - 0.000000001) * 0.05, 2);
    if v_floor < (f ->> 'protein')::numeric then
      x := (f ->> 'protein')::numeric + (v_kcal - public.parts_total(p_parts, f, 'kcal')) / p_kcal;
      x := least((f ->> 'protein')::numeric, greatest(v_floor, x));
      f := f || jsonb_build_object('protein', round(ceil(x / 0.05 - 0.000000001) * 0.05, 2));
    end if;
  end if;

  -- 5. Still short: more protein, then more vegetables.
  if public.parts_total(p_parts, f, 'kcal') < v_kcal then
    if p_kcal > 0 then
      x := (f ->> 'protein')::numeric + (v_kcal - public.parts_total(p_parts, f, 'kcal')) / p_kcal;
      f := f || jsonb_build_object('protein', least(2 * s, greatest(0.6 * s, greatest((f ->> 'protein')::numeric, x))));
    end if;
    if v_veg_kcal > 0 and public.parts_total(p_parts, f, 'kcal') < v_kcal then
      x := (f ->> 'veg')::numeric + (v_kcal - public.parts_total(p_parts, f, 'kcal')) / v_veg_kcal;
      f := f || jsonb_build_object('veg', least(2.5 * vs, greatest(vs, greatest((f ->> 'veg')::numeric, x))));
    end if;
  end if;

  foreach p in array keys loop
    f := f || jsonb_build_object(p, round(round((f ->> p)::numeric / 0.05) * 0.05, 2));
  end loop;
  return f;
end;
$$;
