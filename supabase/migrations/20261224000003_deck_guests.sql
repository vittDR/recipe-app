-- Guests: people who eat here exceptionally (the deck sheet's "Others eating
-- with you"). Unlike household_eaters they have no name, no exclusions and no
-- goals: each is one plain portion of everything, like an adult extra eater.
--
-- * decks.guests: how many of them eat with this deck's table (0 by default;
--   not remembered between decks).
-- * my_portion(): one more parameter, p_guests, added to the pot (the fat as
--   cut for the table, like the extra eaters). The old four-argument version
--   goes, or calls would be ambiguous.

alter table public.decks add column if not exists guests int not null default 0
  check (guests between 0 and 20);

drop function if exists public.my_portion(uuid, uuid[], uuid[], jsonb);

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
  -- Guests: one plain portion each, no goals.
  v_extra := v_extra + greatest(0, least(coalesce(p_guests, 0), 20));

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

  -- Each member's plate, part by part; the extra eaters' and guests' portions on every part (the fat as cut).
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
