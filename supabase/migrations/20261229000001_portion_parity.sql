-- Portion maths: SQL agrees with logic/portions.ts again (docs/AUDIT-2026-12.md §1 #16).
-- Both are now held to the same cases: supabase/tests/fixtures/portions.json,
-- read by logic/tests/portionParity.test.ts and tests/portion_parity_test.sql.
--
-- * Carbs, fat and fibre: from the recipe's classification (nutrition), else
--   summed over the plate's parts (portions.ts macrosOf, partsSum). They were
--   only read from nutrition, so a recipe without it was never held to a
--   carbs, fat or fibre goal even when its parts said how much it had.
--   plate_eval() returns them too (portions.ts Plate carbsG, fatG, fibreG).
-- * my_portion(): the table is the eaters given (a deck's who_eating), as in
--   the app and deal-deck; the caller is no longer added to the pot when
--   they aren't eating (their own plate still comes back). With p_eaters
--   null, as before, everyone in the household.
-- * plate_factors(): a plate exactly on a target no longer tips over it on the last digit.
-- * The pot's fat and the pot itself are pure functions now, so the shared
--   fixtures can call them: table_fat() (portions.ts splitPot, TABLE_FAT) and
--   table_pot() (portions.ts tablePot; guests clamped to 0..20, MAX_GUESTS).

-- One eater's part factors (portions.ts planPlate), as before but for one thing: over or under a target
-- means by more than a millionth. Exactly on target, numeric's last digit (1500.00000000000000000080)
-- would otherwise trim the protein where portions.ts's floating point doesn't (KNIFE_EDGE there).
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
  -- The protein up to 2 servings, or 400 g as bought where that's more.
  p_grams numeric := coalesce((p_parts -> 'protein' ->> 'grams')::numeric, 0);
  v_pmax numeric := case when p_grams > 0 then greatest(2 * s, 400 / p_grams) else 2 * s end;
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

-- A serving's total of one macro over its parts; null when no part has calories (portions.ts partsSum).
create or replace function public.parts_sum(p_parts jsonb, p_key text)
returns real
language sql immutable set search_path = ''
as $$
  select case when jsonb_typeof(p_parts) = 'object'
      and exists (select 1 from unnest(array['protein', 'starch', 'veg', 'fat', 'rest']) k
                  where coalesce((p_parts -> k ->> 'kcal')::real, 0) <> 0)
    then (select sum(coalesce((p_parts -> k ->> p_key)::real, 0))
          from unnest(array['protein', 'starch', 'veg', 'fat', 'rest']) k)::real
  end;
$$;

-- One more output (carbs, fat, fibre) needs the function dropped; my_portion() below is its only caller.
drop function if exists public.plate_eval(public.recipes, jsonb, public.member_goals, real);

-- One eater's plate at a given share of the fat: factors, macros, fit and score (portions.ts plateFor, plateScore).
create or replace function public.plate_eval(p_recipe public.recipes, p_parts jsonb, p_goal public.member_goals, p_fat real)
returns table (factors jsonb, servings real, kcal real, protein_g real, fits boolean, score real,
               carbs_g real, fat_g real, fibre_g real)
language plpgsql stable set search_path = ''
as $$
declare
  v_nutrition jsonb := p_recipe.classification -> 'nutrition';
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
  -- Per serving from the classification, else the parts' sum; still unknown (null): not held to that goal.
  carbs_g := public.plate_value(coalesce((v_nutrition ->> 'carbs_g')::real, public.parts_sum(p_parts, 'carbs_g')),
                                p_parts, factors, servings, 'carbs_g');
  fat_g := public.plate_value(coalesce((v_nutrition ->> 'fat_g')::real, public.parts_sum(p_parts, 'fat_g')),
                              p_parts, factors, servings, 'fat_g');
  fibre_g := public.plate_value(coalesce((v_nutrition ->> 'fiber_g')::real, public.parts_sum(p_parts, 'fiber_g')),
                                p_parts, factors, servings, 'fiber_g');

  g_kcal := case when coalesce(p_goal.dinner_kcal, 0) > 0 then (kcal - p_goal.dinner_kcal) / p_goal.dinner_kcal else 0 end;
  g_protein := case when coalesce(p_goal.dinner_protein_g, 0) > 0 then (protein_g - p_goal.dinner_protein_g) / p_goal.dinner_protein_g else 0 end;
  if coalesce(p_goal.dinner_carbs_g, 0) > 0 and carbs_g is not null then g_carbs := (carbs_g - p_goal.dinner_carbs_g) / p_goal.dinner_carbs_g; end if;
  if coalesce(p_goal.dinner_fat_g, 0) > 0 and fat_g is not null then g_fat := (fat_g - p_goal.dinner_fat_g) / p_goal.dinner_fat_g; end if;
  if coalesce(p_goal.dinner_fibre_g, 0) > 0 and fibre_g is not null then g_fibre := (fibre_g - p_goal.dinner_fibre_g) / p_goal.dinner_fibre_g; end if;

  fits := abs(g_kcal) <= 0.2 and -g_protein <= 0.15 and g_carbs <= 0.1 and g_fat <= 0.1 and -g_fibre <= 0.1;
  score := least(
    public.within_tolerance(abs(g_kcal), 0.2),
    public.within_tolerance(greatest(0, -g_protein), 0.15),
    public.within_tolerance(greatest(0, g_carbs), 0.1),
    public.within_tolerance(greatest(0, g_fat), 0.1),
    public.within_tolerance(greatest(0, -g_fibre), 0.1));
  return next;
end;
$$;

-- The share of the recipe's fat the pot keeps: cut (0.75, then 0.5) only when that raises the
-- members' mean score by more than 0.02 (portions.ts splitPot, TABLE_FAT, TABLE_FAT_GAIN).
-- p_goals: one per member at the table (null for a member without goals).
create or replace function public.table_fat(p_recipe public.recipes, p_parts jsonb, p_goals public.member_goals[])
returns real
language plpgsql stable set search_path = ''
as $$
declare
  v_fat real := 1;
  v_best real;
  v_score real;
  v_try real;
begin
  if p_parts is null or coalesce((p_parts -> 'fat' ->> 'kcal')::real, 0) <= 0 or coalesce(cardinality(p_goals), 0) = 0 then
    return 1;
  end if;
  foreach v_try in array array[1, 0.75, 0.5]::real[] loop
    select avg(e.score) into v_score
    from unnest(p_goals) as g
    cross join lateral public.plate_eval(p_recipe, p_parts, g, v_try) e;
    if v_best is null then
      v_best := v_score;
    elsif v_score > v_best + 0.02 then
      v_best := v_score;
      v_fat := v_try;
    end if;
  end loop;
  return v_fat;
end;
$$;

-- The pot: each member's plate part by part, plus the extra eaters' portions (p_extra, summed) and
-- the guests' (a plain portion each, 0..20) on every part, the fat as cut (portions.ts tablePot).
create or replace function public.table_pot(p_parts jsonb, p_goals public.member_goals[], p_extra real, p_guests int, p_fat real)
returns table (pot_servings real, pot_factors jsonb)
language sql immutable set search_path = ''
as $$
  with others as (
    select (coalesce(p_extra, 0) + greatest(0, least(coalesce(p_guests, 0), 20)))::real as n
  ), plates as (
    select public.plate_servings(g) as s, public.plate_factors(p_parts, public.plate_servings(g), g, p_fat) as f
    from unnest(coalesce(p_goals, '{}')) as g
  )
  select (coalesce(sum(x.s), 0) + o.n)::real,
    jsonb_build_object(
      'protein', (coalesce(sum((x.f ->> 'protein')::real), 0) + o.n)::real,
      'starch', (coalesce(sum((x.f ->> 'starch')::real), 0) + o.n)::real,
      'veg', (coalesce(sum((x.f ->> 'veg')::real), 0) + o.n)::real,
      'fat', (coalesce(sum((x.f ->> 'fat')::real), 0) + o.n * coalesce(p_fat, 1))::real,
      'rest', (coalesce(sum((x.f ->> 'rest')::real), 0) + o.n)::real)
  from others o left join plates x on true
  group by o.n;
$$;

create or replace function public.my_portion(
  p_recipe uuid, p_eaters uuid[] default null, p_extra uuid[] default null, p_parts jsonb default null,
  p_guests int default 0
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
  v_goals public.member_goals[];
  v_goal public.member_goals;
  v_extra real;
  v_fat real;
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

  -- The members at the table (everyone in the household when not said), only this household's;
  -- each with their goals (null without any).
  select coalesce(array_agg(g), '{}') into v_goals
  from public.household_members m
  left join public.member_goals g on g.user_id = m.user_id
  where m.household_id = v_household and (p_eaters is null or m.user_id = any (p_eaters));

  -- The extra eaters at the table: all of them when not said.
  v_extra := coalesce((
    select sum(x.portion) from public.household_eaters x
    where x.household_id = v_household and (p_extra is null or x.id = any (p_extra))), 0);

  v_fat := public.table_fat(v_recipe, v_parts, v_goals);
  select t.pot_servings, t.pot_factors into pot_servings, pot_factors
  from public.table_pot(v_parts, v_goals, v_extra, p_guests, v_fat) t;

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
