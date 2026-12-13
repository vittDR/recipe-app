-- A protein part with dairy in it keeps its 2 servings (logic/portions.ts PART_LIMITS, PROTEIN_MAX_G).
-- The 400 g allowance was meant for a light serving of chicken or fish. It also
-- grew grated cheese, which is light only because it's a topping: in pasta with
-- butter and parmesan, 25 g of parmesan became 120 g on a plate aiming for 55 g
-- of protein. Parts now say how much of the protein is dairy (classify.ts
-- plateParts, protein.dairy_g); a part with any stays at 2 servings at most.
-- Parts stored before the field (no dairy_g) are as before until deal-deck
-- classifies them again (CLASSIFICATION_VERSION 14).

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
  -- Served alongside (rice with a curry), the starch goes down to a quarter; as the dish (pasta), three quarters.
  v_smin numeric := case when p_parts ->> 'starch_is_dish' = 'false' then 0.25 else 0.75 end * s;
  -- The protein up to 2 servings, or 400 g as bought where that's more, unless the part holds dairy.
  p_grams numeric := coalesce((p_parts -> 'protein' ->> 'grams')::numeric, 0);
  p_dairy numeric := coalesce((p_parts -> 'protein' ->> 'dairy_g')::numeric, 0);
  v_pmax numeric := case when p_grams > 0 and p_dairy <= 0 then greatest(2 * s, 400 / p_grams) else 2 * s end;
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
    f := f || jsonb_build_object('protein', least(v_pmax, greatest(0.6 * s, greatest(s, x))));
  end if;
  if v_fibre is not null and v_veg_fibre > 0 then
    x := (f ->> 'veg')::numeric + (v_fibre - public.parts_total(p_parts, f, 'fiber_g')) / v_veg_fibre;
    f := f || jsonb_build_object('veg', least(2.5 * vs, greatest(vs, x)));
  end if;

  -- 2. The starch base to the calories, under the carbs.
  if s_kcal > 0 then
    x := (f ->> 'starch')::numeric + (v_kcal - public.parts_total(p_parts, f, 'kcal')) / s_kcal;
    f := f || jsonb_build_object('starch', least(2 * s, greatest(v_smin, x)));
    if v_carbs is not null and s_carbs > 0 and public.parts_total(p_parts, f, 'carbs_g') > v_carbs + 0.000001 then
      x := (f ->> 'starch')::numeric + (v_carbs - public.parts_total(p_parts, f, 'carbs_g')) / s_carbs;
      f := f || jsonb_build_object('starch', least(2 * s, greatest(v_smin, least((f ->> 'starch')::numeric, x))));
    end if;
  end if;

  -- 3. Vegetables make up the starch taken off; then the starch again.
  if v_veg_kcal > 0 and (f ->> 'starch')::numeric < s then
    f := f || jsonb_build_object('veg', least(2.5 * vs, greatest(vs,
      greatest((f ->> 'veg')::numeric, vs + (s - (f ->> 'starch')::numeric)))));
    if s_kcal > 0 then
      x := (f ->> 'starch')::numeric + (v_kcal - public.parts_total(p_parts, f, 'kcal')) / s_kcal;
      f := f || jsonb_build_object('starch', least(2 * s, greatest(v_smin, x)));
      if v_carbs is not null and s_carbs > 0 and public.parts_total(p_parts, f, 'carbs_g') > v_carbs + 0.000001 then
        x := (f ->> 'starch')::numeric + (v_carbs - public.parts_total(p_parts, f, 'carbs_g')) / s_carbs;
        f := f || jsonb_build_object('starch', least(2 * s, greatest(v_smin, least((f ->> 'starch')::numeric, x))));
      end if;
    end if;
  end if;

  -- 4. Still over: protein trimmed, never under its target (rounded up to a step).
  if p_kcal > 0 and public.parts_total(p_parts, f, 'kcal') > v_kcal + 0.000001 then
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
  if public.parts_total(p_parts, f, 'kcal') < v_kcal - 0.000001 then
    if p_kcal > 0 then
      x := (f ->> 'protein')::numeric + (v_kcal - public.parts_total(p_parts, f, 'kcal')) / p_kcal;
      f := f || jsonb_build_object('protein', least(v_pmax, greatest(0.6 * s, greatest((f ->> 'protein')::numeric, x))));
    end if;
    if v_veg_kcal > 0 and public.parts_total(p_parts, f, 'kcal') < v_kcal - 0.000001 then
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
