-- Carbs, fat and fibre are held to their targets within 10% (was 20% over for
-- carbs and fat, 15% short for fibre). Calories (20% either way) and protein
-- (15% short) are unchanged. Mirrors logic/portions.ts CEILING_OVERSHOOT and
-- FIBRE_SHORTFALL. Stored fits are worked out again when the next deck is dealt.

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
