-- Goals and plates are shared within the household: the recipe page shows
-- how the pot splits between everyone at the table, with each person's
-- grams, kcal and protein. Members read each other's goals and deck
-- portions; each person still writes only their own.

drop policy if exists goals_household_select on public.member_goals;
create policy goals_household_select on public.member_goals for select to authenticated
  using (user_id in (select m.user_id from public.household_members m where m.household_id = public.my_household_id()));

drop policy if exists portions_household_select on public.member_portions;
create policy portions_household_select on public.member_portions for select to authenticated
  using (exists (select 1 from public.decks d where d.id = deck_id and public.is_member(d.household_id)));
