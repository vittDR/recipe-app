-- Allergies on an ingredient group ("Cow's milk and dairy", "Cheese (all)"):
-- like a never rule on a group, it stands for every catalogue item linked to it.
-- An allergy now names exactly one of: an allergen, a catalogue ingredient, a group.

alter table public.member_allergies
  add column if not exists group_key text references public.ingredient_groups (key) on delete cascade;

alter table public.member_allergies drop constraint if exists member_allergies_check;
alter table public.member_allergies drop constraint if exists member_allergies_one_item;
alter table public.member_allergies add constraint member_allergies_one_item check (
  (allergen is not null)::int + (ingredient is not null)::int + (group_key is not null)::int = 1
);

create unique index if not exists member_allergies_one_per_group on public.member_allergies (user_id, group_key)
  where group_key is not null;

-- The same for the household's extra eaters: groups they are allergic to.
alter table public.household_eaters
  add column if not exists allergy_groups text[] not null default '{}';
