-- Each part of a plate scaled on its own (logic/portions.ts planPlate).
--
-- A recipe's classification now carries its macros per serving by part of the
-- plate (protein, starch, veg, rest: logic/classify.ts plateParts). For each
-- eater with goals, the protein goes up to their protein target, the starch
-- base follows their calories (and stays under their carbs), the vegetables
-- never go under a full serving and go up to their fibre; the rest follows
-- their servings. Without parts or without targets, a plate is the recipe's
-- servings, as before.
--
-- * plate_factors(): one eater's factors, mirroring planPlate().
-- * my_portion(): the caller's plate from their factors, their factors, and
--   the pot's factors (everyone's summed, extra eaters at their portion), so
--   ingredient quantities scale part by part. p_parts lets the app pass the
--   parts it has just worked out when the stored classification is stale.

create or replace function public.plate_factors(p_parts jsonb, p_servings real, p_goal public.member_goals)
returns jsonb
language plpgsql immutable set search_path = ''
as $$
declare
  s numeric := coalesce(nullif(p_servings, 0), 1);
  keys text[] := array['protein', 'starch', 'veg', 'rest'];
  f jsonb;
  -- Everything but one part, at the factors so far.
  v_without numeric;
  v_need numeric;
  v_lo numeric;
  v_hi numeric;
  p text;
begin
  f := jsonb_build_object('protein', s, 'starch', s, 'veg', greatest(s, 1), 'rest', s);
  if p_parts is null then
    return jsonb_build_object('protein', s, 'starch', s, 'veg', s, 'rest', s);
  end if;

  if coalesce(p_goal.dinner_protein_g, 0) > 0 and (p_parts -> 'protein' ->> 'protein_g')::numeric > 0 then
    select coalesce(sum((p_parts -> k ->> 'protein_g')::numeric * (f ->> k)::numeric), 0) into v_without
    from unnest(keys) as k where k <> 'protein';
    v_need := (p_goal.dinner_protein_g - v_without) / (p_parts -> 'protein' ->> 'protein_g')::numeric;
    f := f || jsonb_build_object('protein', least(1.5 * s, greatest(s, v_need)));
  end if;

  if coalesce(p_goal.dinner_fibre_g, 0) > 0 and (p_parts -> 'veg' ->> 'fiber_g')::numeric > 0 then
    select coalesce(sum((p_parts -> k ->> 'fiber_g')::numeric * (f ->> k)::numeric), 0) into v_without
    from unnest(keys) as k where k <> 'veg';
    v_need := (p_goal.dinner_fibre_g - v_without) / (p_parts -> 'veg' ->> 'fiber_g')::numeric;
    f := f || jsonb_build_object('veg', least(1.5 * greatest(s, 1), greatest(greatest(s, 1), v_need)));
  end if;

  if (p_parts -> 'starch' ->> 'kcal')::numeric > 0 then
    v_lo := 0.5 * s;
    v_hi := 1.5 * s;
    if coalesce(p_goal.dinner_kcal, 0) > 0 then
      select coalesce(sum((p_parts -> k ->> 'kcal')::numeric * (f ->> k)::numeric), 0) into v_without
      from unnest(keys) as k where k <> 'starch';
      v_need := (p_goal.dinner_kcal - v_without) / (p_parts -> 'starch' ->> 'kcal')::numeric;
      f := f || jsonb_build_object('starch', least(v_hi, greatest(v_lo, v_need)));
    end if;
    if coalesce(p_goal.dinner_carbs_g, 0) > 0 and (p_parts -> 'starch' ->> 'carbs_g')::numeric > 0 then
      select coalesce(sum((p_parts -> k ->> 'carbs_g')::numeric * (f ->> k)::numeric), 0) into v_without
      from unnest(keys) as k where k <> 'starch';
      if v_without + (p_parts -> 'starch' ->> 'carbs_g')::numeric * (f ->> 'starch')::numeric > p_goal.dinner_carbs_g then
        v_need := (p_goal.dinner_carbs_g - v_without) / (p_parts -> 'starch' ->> 'carbs_g')::numeric;
        f := f || jsonb_build_object('starch', least(v_hi, greatest(v_lo, least((f ->> 'starch')::numeric, v_need))));
      end if;
    end if;
  end if;

  foreach p in array keys loop
    f := f || jsonb_build_object(p, round(round((f ->> p)::numeric / 0.05) * 0.05, 2));
  end loop;
  return f;
end;
$$;

-- A plate's value of one macro: the per-serving value times servings, moved by each part's own factor.
create or replace function public.plate_value(p_per real, p_parts jsonb, p_factors jsonb, p_servings real, p_key text)
returns real
language sql immutable set search_path = ''
as $$
  select (p_per * p_servings + coalesce((
    select sum((p_parts -> k ->> p_key)::real * ((p_factors ->> k)::real - p_servings))
    from unnest(array['protein', 'starch', 'veg', 'rest']) as k
    where p_parts is not null), 0))::real;
$$;

drop function if exists public.my_portion(uuid, uuid[], uuid[]);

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
  v_carbs real;
  v_fat real;
  v_fibre real;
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

  -- Members eat their servings; the household's extra eaters at the table, their portion.
  select coalesce(sum(coalesce(g.servings, 1)), 0) into pot_servings
  from unnest(v_eaters) as e(uid)
  left join public.member_goals g on g.user_id = e.uid;
  v_extra := coalesce((
    select sum(x.portion) from public.household_eaters x
    where x.household_id = v_household and (p_extra is null or x.id = any (p_extra))), 0);
  pot_servings := pot_servings + v_extra;

  -- Each member's plate, part by part; the extra eaters' portions on every part.
  select jsonb_build_object(
    'protein', coalesce(sum((f ->> 'protein')::real), 0) + v_extra,
    'starch', coalesce(sum((f ->> 'starch')::real), 0) + v_extra,
    'veg', coalesce(sum((f ->> 'veg')::real), 0) + v_extra,
    'rest', coalesce(sum((f ->> 'rest')::real), 0) + v_extra)
  into pot_factors
  from (
    select public.plate_factors(v_parts, coalesce(g.servings, 1), g) as f
    from unnest(v_eaters) as e(uid)
    left join public.member_goals g on g.user_id = e.uid
  ) x;

  select * into v_goal from public.member_goals where user_id = v_uid;
  servings := coalesce(v_goal.servings, 1);
  factors := public.plate_factors(v_parts, servings, v_goal);
  kcal := public.plate_value(v_recipe.kcal_per_serving, v_parts, factors, servings, 'kcal');
  protein_g := public.plate_value(coalesce(v_recipe.protein_g_per_serving, 0), v_parts, factors, servings, 'protein_g');
  v_carbs := public.plate_value((v_recipe.classification -> 'nutrition' ->> 'carbs_g')::real, v_parts, factors, servings, 'carbs_g');
  v_fat := public.plate_value((v_recipe.classification -> 'nutrition' ->> 'fat_g')::real, v_parts, factors, servings, 'fat_g');
  v_fibre := public.plate_value((v_recipe.classification -> 'nutrition' ->> 'fiber_g')::real, v_parts, factors, servings, 'fiber_g');

  fits := (v_goal.dinner_kcal is null or v_goal.dinner_kcal = 0
           or abs(kcal - v_goal.dinner_kcal) / v_goal.dinner_kcal <= 0.2)
      and (v_goal.dinner_protein_g is null or v_goal.dinner_protein_g = 0
           or protein_g >= 0.85 * v_goal.dinner_protein_g)
      and (v_goal.dinner_carbs_g is null or v_goal.dinner_carbs_g = 0 or v_carbs is null
           or v_carbs <= 1.2 * v_goal.dinner_carbs_g)
      and (v_goal.dinner_fat_g is null or v_goal.dinner_fat_g = 0 or v_fat is null
           or v_fat <= 1.2 * v_goal.dinner_fat_g)
      and (v_goal.dinner_fibre_g is null or v_goal.dinner_fibre_g = 0 or v_fibre is null
           or v_fibre >= 0.85 * v_goal.dinner_fibre_g);
  return next;
end;
$$;
