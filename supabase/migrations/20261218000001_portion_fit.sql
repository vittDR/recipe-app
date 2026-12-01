-- Plates fitted to each eater's goals, and the fat cut for the whole pot
-- (logic/portions.ts planPlate, splitPot; logic/classify.ts platePartOf).
--
-- A recipe's parts gain a fifth one, fat (oils, butter, ghee: 80 g of fat or
-- more per 100 g), worked out by the app (CLASSIFICATION_VERSION 11). Parts
-- stored before it have none: their oil is still in the rest.
--
-- * plate_factors(): one eater's factors, as planPlate():
--   1. protein up to their protein target (0.6–2 servings, never down here),
--      vegetables to their fibre (1–2.5 servings);
--   2. the starch base to their calories, under their carbs (0.25–2);
--   3. vegetables make up the starch taken off, then the starch is set again;
--   4. still over at the least starch: protein trimmed, never under its target;
--   5. still short at the most starch: more protein, then more vegetables.
--   The rest (sauce, condiment) is one serving each; the fat is p_fat of a
--   serving each, the same for everyone at the table.
-- * plate_eval(): one eater's plate at a given fat, with its fit and score.
-- * my_portion(): the pot keeps all its fat unless a cut (0.75, then 0.5)
--   raises the table's mean score by more than 0.02.

create or replace function public.parts_total(p_parts jsonb, p_f jsonb, p_key text)
returns numeric
language sql immutable set search_path = ''
as $$
  select coalesce(sum(coalesce((p_parts -> k ->> p_key)::numeric, 0) * (p_f ->> k)::numeric), 0)
  from unnest(array['protein', 'starch', 'veg', 'fat', 'rest']) as k;
$$;

create or replace function public.plate_value(p_per real, p_parts jsonb, p_factors jsonb, p_servings real, p_key text)
returns real
language sql immutable set search_path = ''
as $$
  -- Factors from before fat was its own part: it was in the rest.
  select (p_per * p_servings + coalesce((
    select sum(coalesce((p_parts -> k ->> p_key)::real, 0)
               * (coalesce((p_factors ->> k)::real, (p_factors ->> 'rest')::real) - p_servings))
    from unnest(array['protein', 'starch', 'veg', 'fat', 'rest']) as k
    where p_parts is not null), 0))::real;
$$;

drop function if exists public.plate_factors(jsonb, real, public.member_goals);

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

  -- 1. Protein up to its target; vegetables to the fibre target.
  if p_prot > 0 then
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
    f := f || jsonb_build_object('starch', least(2 * s, greatest(0.25 * s, x)));
    if v_carbs is not null and s_carbs > 0 and public.parts_total(p_parts, f, 'carbs_g') > v_carbs then
      x := (f ->> 'starch')::numeric + (v_carbs - public.parts_total(p_parts, f, 'carbs_g')) / s_carbs;
      f := f || jsonb_build_object('starch', least(2 * s, greatest(0.25 * s, least((f ->> 'starch')::numeric, x))));
    end if;
  end if;

  -- 3. Vegetables make up the starch taken off; then the starch again.
  if v_veg_kcal > 0 and (f ->> 'starch')::numeric < s then
    f := f || jsonb_build_object('veg', least(2.5 * vs, greatest(vs,
      greatest((f ->> 'veg')::numeric, vs + (s - (f ->> 'starch')::numeric)))));
    if s_kcal > 0 then
      x := (f ->> 'starch')::numeric + (v_kcal - public.parts_total(p_parts, f, 'kcal')) / s_kcal;
      f := f || jsonb_build_object('starch', least(2 * s, greatest(0.25 * s, x)));
      if v_carbs is not null and s_carbs > 0 and public.parts_total(p_parts, f, 'carbs_g') > v_carbs then
        x := (f ->> 'starch')::numeric + (v_carbs - public.parts_total(p_parts, f, 'carbs_g')) / s_carbs;
        f := f || jsonb_build_object('starch', least(2 * s, greatest(0.25 * s, least((f ->> 'starch')::numeric, x))));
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

-- Full marks inside the tolerance, falling to zero at three times it (portions.ts within).
create or replace function public.within_tolerance(p_miss real, p_tol real)
returns real
language sql immutable set search_path = ''
as $$
  select case when p_miss <= p_tol then 1::real else greatest(0, 1 - (p_miss - p_tol) / (2 * p_tol))::real end;
$$;

-- One eater's plate at a given share of the fat: factors, macros, fit and score (portions.ts plateFor, plateScore).
create or replace function public.plate_eval(p_recipe public.recipes, p_parts jsonb, p_goal public.member_goals, p_fat real)
returns table (factors jsonb, servings real, kcal real, protein_g real, fits boolean, score real)
language plpgsql stable set search_path = ''
as $$
declare
  v_carbs real;
  v_fat real;
  v_fibre real;
  g_kcal real;
  g_protein real;
  g_carbs real := 0;
  g_fat real := 0;
  g_fibre real := 0;
begin
  servings := public.plate_servings(p_goal);
  factors := public.plate_factors(p_parts, servings, p_goal, p_fat);
  kcal := public.plate_value(p_recipe.kcal_per_serving, p_parts, factors, servings, 'kcal');
  protein_g := public.plate_value(coalesce(p_recipe.protein_g_per_serving, 0), p_parts, factors, servings, 'protein_g');
  v_carbs := public.plate_value((p_recipe.classification -> 'nutrition' ->> 'carbs_g')::real, p_parts, factors, servings, 'carbs_g');
  v_fat := public.plate_value((p_recipe.classification -> 'nutrition' ->> 'fat_g')::real, p_parts, factors, servings, 'fat_g');
  v_fibre := public.plate_value((p_recipe.classification -> 'nutrition' ->> 'fiber_g')::real, p_parts, factors, servings, 'fiber_g');

  g_kcal := case when coalesce(p_goal.dinner_kcal, 0) > 0 then (kcal - p_goal.dinner_kcal) / p_goal.dinner_kcal else 0 end;
  g_protein := case when coalesce(p_goal.dinner_protein_g, 0) > 0 then (protein_g - p_goal.dinner_protein_g) / p_goal.dinner_protein_g else 0 end;
  if coalesce(p_goal.dinner_carbs_g, 0) > 0 and v_carbs is not null then g_carbs := (v_carbs - p_goal.dinner_carbs_g) / p_goal.dinner_carbs_g; end if;
  if coalesce(p_goal.dinner_fat_g, 0) > 0 and v_fat is not null then g_fat := (v_fat - p_goal.dinner_fat_g) / p_goal.dinner_fat_g; end if;
  if coalesce(p_goal.dinner_fibre_g, 0) > 0 and v_fibre is not null then g_fibre := (v_fibre - p_goal.dinner_fibre_g) / p_goal.dinner_fibre_g; end if;

  fits := abs(g_kcal) <= 0.2 and -g_protein <= 0.15 and g_carbs <= 0.2 and g_fat <= 0.2 and -g_fibre <= 0.15;
  score := least(
    public.within_tolerance(abs(g_kcal), 0.2),
    public.within_tolerance(greatest(0, -g_protein), 0.15),
    public.within_tolerance(greatest(0, g_carbs), 0.2),
    public.within_tolerance(greatest(0, g_fat), 0.2),
    public.within_tolerance(greatest(0, -g_fibre), 0.15));
  return next;
end;
$$;

create or replace function public.my_portion(
  p_recipe uuid, p_eaters uuid[] default null, p_extra uuid[] default null, p_parts jsonb default null
)
returns table (
  kcal real, protein_g real, servings real, pot_servings real, fits boolean,
  factors jsonb, pot_factors jsonb
)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_household uuid := public.my_household_id();
  v_recipe public.recipes;
  v_parts jsonb;
  v_eaters uuid[];
  v_goal public.member_goals;
  v_extra real;
  v_fat real := 1;
  v_best real;
  v_score real;
  v_try real;
  v_plate record;
begin
  select * into v_recipe from public.recipes where id = p_recipe;
  if not found or (v_recipe.household_id is not null and v_recipe.household_id is distinct from v_household) then
    return;
  end if;
  if v_recipe.kcal_per_serving is null or v_recipe.kcal_per_serving <= 0 then
    return;
  end if;
  v_parts := coalesce(p_parts, v_recipe.classification -> 'parts');
  if jsonb_typeof(v_parts) is distinct from 'object' then v_parts := null; end if;

  v_eaters := coalesce(p_eaters,
    (select array_agg(user_id) from public.household_members where household_id = v_household));
  -- Only household members count; always include the caller.
  select array_agg(distinct m.user_id) into v_eaters
  from public.household_members m
  where m.household_id = v_household and (m.user_id = any (v_eaters) or m.user_id = v_uid);

  v_extra := coalesce((
    select sum(x.portion) from public.household_eaters x
    where x.household_id = v_household and (p_extra is null or x.id = any (p_extra))), 0);

  -- The pot's fat: cut for everyone only when that makes the members' plates fit clearly better.
  if v_parts is not null and coalesce((v_parts -> 'fat' ->> 'kcal')::real, 0) > 0 then
    foreach v_try in array array[1, 0.75, 0.5]::real[] loop
      select avg(e.score) into v_score
      from unnest(v_eaters) as u(uid)
      left join public.member_goals g on g.user_id = u.uid
      cross join lateral public.plate_eval(v_recipe, v_parts, g, v_try) e;
      if v_best is null then
        v_best := v_score;
      elsif v_score > v_best + 0.02 then
        v_best := v_score;
        v_fat := v_try;
      end if;
    end loop;
  end if;

  -- Each member's plate, part by part; the extra eaters' portions on every part (the fat as cut).
  select coalesce(sum(x.s), 0) + v_extra,
    jsonb_build_object(
      'protein', coalesce(sum((x.f ->> 'protein')::real), 0) + v_extra,
      'starch', coalesce(sum((x.f ->> 'starch')::real), 0) + v_extra,
      'veg', coalesce(sum((x.f ->> 'veg')::real), 0) + v_extra,
      'fat', coalesce(sum((x.f ->> 'fat')::real), 0) + v_extra * v_fat,
      'rest', coalesce(sum((x.f ->> 'rest')::real), 0) + v_extra)
  into pot_servings, pot_factors
  from (
    select public.plate_servings(g) as s, public.plate_factors(v_parts, public.plate_servings(g), g, v_fat) as f
    from unnest(v_eaters) as e(uid)
    left join public.member_goals g on g.user_id = e.uid
  ) x;

  select * into v_goal from public.member_goals where user_id = v_uid;
  select * into v_plate from public.plate_eval(v_recipe, v_parts, v_goal, v_fat);
  servings := v_plate.servings;
  factors := v_plate.factors;
  kcal := v_plate.kcal;
  protein_g := v_plate.protein_g;
  fits := v_plate.fits;
  return next;
end;
$$;
