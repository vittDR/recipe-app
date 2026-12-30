-- ---------------------------------------------------------------------------
-- A shared deck's other matches (design: "Suggest another match").
--
-- 1. The default dinner is the match that suits everyone best: deck_cards gets
--    match_score (each eater's taste and goals, the least suited counting
--    most; logic/deck.ts). `score` also holds mood, pantry, season and chance,
--    and for some cards mostly one person's taste, so it only decides decks
--    dealt before this.
-- 2. One eater can suggest another match for the evening (suggest_dinner).
--    Dinner changes once every other eater says yes (answer_dinner); one no
--    keeps it. The answer can also be another suggestion, which replaces the
--    first: a deck has one open suggestion at most.
--
-- A suggestion ends with the dinner it is about: cooked, moved, removed or
-- replaced, it is cancelled. Unanswered, it means nothing once its evening is
-- over (answer_dinner refuses it, the app doesn't show it).
-- The grocery list isn't touched by a switch.
-- ---------------------------------------------------------------------------

-- 1. The best match for everyone -------------------------------------------

alter table public.deck_cards add column match_score real;
comment on column public.deck_cards.match_score is
  'How well the dish suits everyone eating: taste and goals only, the least suited eater counting most. Null on decks dealt before it existed.';

-- Everyone's yes, the best match first. Otherwise as in 20261226000001.
create or replace function public.deck_mutual_yes(p_deck uuid)
returns table (recipe_id uuid, card_position int)
language sql stable security definer set search_path = ''
as $$
  select c.recipe_id, c.position
  from public.deck_cards c
  join public.decks d on d.id = c.deck_id
  join public.swipes s on s.deck_id = c.deck_id and s.recipe_id = c.recipe_id
  where c.deck_id = p_deck
    and s.user_id = any (d.who_eating)
    and s.verdict in ('yes', 'must')
  group by c.recipe_id, c.position, c.score, c.match_score, d.who_eating
  having count(distinct s.user_id) = cardinality(d.who_eating)
  order by coalesce(c.match_score, c.score) desc, c.score desc, c.position;
$$;

create or replace function public.deck_matches(p_deck uuid)
returns table (recipe_id uuid, card_position int)
language sql stable security definer set search_path = ''
as $$
  select y.recipe_id, y.card_position
  from public.deck_mutual_yes(p_deck) y
  join public.decks d on d.id = p_deck
  join public.deck_cards c on c.deck_id = p_deck and c.recipe_id = y.recipe_id
  where public.is_member(d.household_id)
    and d.status in ('matched', 'closed')
  order by coalesce(c.match_score, c.score) desc, c.score desc, c.position;
$$;

-- As in 20261221000001, on the match score.
create or replace function public.resolve_deck(p_deck uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_deck public.decks;
  v_unfinished int;
  v_best uuid;
begin
  select * into v_deck from public.decks where id = p_deck for update;
  if v_deck.status <> 'open' then
    return;
  end if;

  select count(*) into v_unfinished
  from unnest(v_deck.who_eating) as e(uid)
  left join public.deck_members dm on dm.deck_id = p_deck and dm.user_id = e.uid
  where dm.finished_at is null;

  if v_unfinished > 0 then
    return;
  end if;

  -- The mutual yes that suits everyone best; the deck's score, then its order, break a tie.
  select y.recipe_id into v_best
  from public.deck_mutual_yes(p_deck) y
  join public.deck_cards c on c.deck_id = p_deck and c.recipe_id = y.recipe_id
  order by coalesce(c.match_score, c.score) desc, c.score desc, c.position
  limit 1;

  if v_best is not null then
    perform public.record_match(p_deck, v_best);
  else
    update public.decks set status = 'no_match', resolved_at = now() where id = p_deck;
    perform public.enqueue_push(v_deck.who_eating, 'no_match', jsonb_build_object('deck_id', p_deck));
  end if;
end;
$$;

-- 2. Suggestions ------------------------------------------------------------

create table public.dinner_suggestions (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  deck_id uuid not null references public.decks (id) on delete cascade,
  recipe_id uuid not null references public.recipes (id) on update cascade on delete cascade,
  suggested_by uuid not null references public.profiles (id) on delete cascade,
  -- replaced: answered with another suggestion. cancelled: taken back, or its dinner changed.
  status text not null default 'open' check (status in ('open', 'accepted', 'declined', 'replaced', 'cancelled')),
  -- Who said yes so far (everyone else eating has to).
  agreed uuid[] not null default '{}',
  -- Who said no: they alone can still suggest that dish for this evening.
  declined_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create unique index dinner_suggestions_one_open on public.dinner_suggestions (deck_id) where status = 'open';
create index dinner_suggestions_deck on public.dinner_suggestions (deck_id);
create index dinner_suggestions_household on public.dinner_suggestions (household_id);
create index dinner_suggestions_recipe on public.dinner_suggestions (recipe_id);
create index dinner_suggestions_suggested_by on public.dinner_suggestions (suggested_by);
create index dinner_suggestions_declined_by on public.dinner_suggestions (declined_by);

-- Read by the household; written only by the functions below.
alter table public.dinner_suggestions enable row level security;
create policy dinner_suggestions_select on public.dinner_suggestions for select to authenticated
  using (household_id = (select public.my_household_id()));
revoke all on public.dinner_suggestions from anon, authenticated;
grant select on public.dinner_suggestions to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.dinner_suggestions;
  end if;
end;
$$;

-- Who has to agree to a suggestion: everyone eating still in the household, except whoever made it.
create or replace function public.suggestion_voters(p_deck public.decks, p_by uuid)
returns uuid[]
language sql stable security definer set search_path = ''
as $$
  select coalesce(array_agg(m.user_id), '{}') from public.household_members m
  where m.household_id = p_deck.household_id and m.user_id = any (p_deck.who_eating) and m.user_id <> p_by;
$$;
revoke execute on function public.suggestion_voters(public.decks, uuid) from public, anon, authenticated;

-- A push about a suggestion: the dish, the one it is (or was) instead of, and the evening.
create or replace function public.notify_suggestion(p_users uuid[], p_kind text, p_deck public.decks, p_recipe uuid, p_instead uuid default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_recipe public.recipes;
  v_instead public.recipes;
begin
  select * into v_recipe from public.recipes where id = p_recipe;
  select * into v_instead from public.recipes where id = p_instead;
  perform public.enqueue_push(p_users, p_kind, jsonb_strip_nulls(jsonb_build_object(
    'recipe_en', public.recipe_title(v_recipe, 'en'),
    'recipe_fr', public.recipe_title(v_recipe, 'fr'),
    'instead_en', case when v_instead.id is not null then public.recipe_title(v_instead, 'en') end,
    'instead_fr', case when v_instead.id is not null then public.recipe_title(v_instead, 'fr') end,
    'date', p_deck.for_date,
    'today', public.household_today(p_deck.household_id))), auth.uid(), p_deck.household_id);
end;
$$;
revoke execute on function public.notify_suggestion(uuid[], text, public.decks, uuid, uuid) from public, anon, authenticated;

-- The deck and its dinner, locked, while the dinner can still change: a shared
-- match of the caller's, not cooked, moved or replaced, its evening not over.
create or replace function public.lock_switchable_deck(p_deck uuid)
returns public.decks
language plpgsql security definer set search_path = ''
as $$
declare
  v_deck public.decks := public.lock_my_deck(p_deck);
begin
  if cardinality(v_deck.who_eating) < 2 or not auth.uid() = any (v_deck.who_eating) then
    raise exception 'not_allowed';
  end if;
  perform 1 from public.meals m
  where m.household_id = v_deck.household_id and m.for_date = v_deck.for_date and m.deck_id = v_deck.id
    and m.status = 'planned' and m.recipe_id = v_deck.matched_recipe_id
  for update;
  if not found or v_deck.status <> 'matched' or v_deck.for_date < public.household_today(v_deck.household_id) then
    raise exception 'dinner_settled';
  end if;
  return v_deck;
end;
$$;
revoke execute on function public.lock_switchable_deck(uuid) from public, anon, authenticated;

-- Everyone said yes, or one no. The dinner is locked by the caller.
create or replace function public.settle_suggestion(p_deck public.decks, p_suggestion uuid, p_yes boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_s public.dinner_suggestions;
begin
  if not p_yes then
    update public.dinner_suggestions
    set status = 'declined', declined_by = auth.uid(), resolved_at = now()
    where id = p_suggestion returning * into v_s;
    perform public.notify_suggestion(array[v_s.suggested_by], 'dinner_kept', p_deck, p_deck.matched_recipe_id);
    return;
  end if;
  update public.dinner_suggestions set agreed = array_append(array_remove(agreed, auth.uid()), auth.uid())
  where id = p_suggestion returning * into v_s;
  if not public.suggestion_voters(p_deck, v_s.suggested_by) <@ v_s.agreed then
    return; -- Someone else still has to answer.
  end if;
  -- Settled first: changing the meal cancels the suggestions still open.
  update public.dinner_suggestions set status = 'accepted', resolved_at = now() where id = p_suggestion;
  update public.decks set matched_recipe_id = v_s.recipe_id where id = p_deck.id;
  update public.meals set recipe_id = v_s.recipe_id
  where household_id = p_deck.household_id and for_date = p_deck.for_date and deck_id = p_deck.id;
  perform public.notify_suggestion(array_remove(p_deck.who_eating, auth.uid()), 'dinner_switched', p_deck, v_s.recipe_id);
end;
$$;
revoke execute on function public.settle_suggestion(public.decks, uuid, boolean) from public, anon, authenticated;

-- Suggest another match for a decided evening. p_replaces: the suggestion this
-- one answers (someone else's). A suggestion the caller hasn't seen is never
-- replaced silently: suggestion_open.
create or replace function public.suggest_dinner(p_deck uuid, p_recipe uuid, p_replaces uuid default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_deck public.decks := public.lock_switchable_deck(p_deck);
  v_open public.dinner_suggestions;
  v_voters uuid[] := public.suggestion_voters(v_deck, auth.uid());
  v_id uuid;
begin
  if cardinality(v_voters) = 0 then
    raise exception 'not_allowed';
  end if;
  if p_recipe = v_deck.matched_recipe_id
     or not exists (select 1 from public.deck_mutual_yes(p_deck) y where y.recipe_id = p_recipe) then
    raise exception 'not_a_match';
  end if;
  select * into v_open from public.dinner_suggestions where deck_id = p_deck and status = 'open' for update;
  if found then
    if v_open.recipe_id = p_recipe then
      -- Mine already (a retry), or both had the same idea at once: that's a yes.
      if v_open.suggested_by <> auth.uid() then
        perform public.settle_suggestion(v_deck, v_open.id, true);
      end if;
      return v_open.id;
    end if;
    if v_open.suggested_by = auth.uid() or v_open.id is distinct from p_replaces then
      raise exception 'suggestion_open';
    end if;
  end if;
  if exists (select 1 from public.dinner_suggestions s
             where s.deck_id = p_deck and s.recipe_id = p_recipe and s.status = 'declined'
               and s.declined_by is distinct from auth.uid()) then
    raise exception 'already_declined';
  end if;
  if v_open.id is not null then
    update public.dinner_suggestions set status = 'replaced', resolved_at = now() where id = v_open.id;
  end if;
  insert into public.dinner_suggestions (household_id, deck_id, recipe_id, suggested_by)
  values (v_deck.household_id, p_deck, p_recipe, auth.uid())
  returning id into v_id;
  perform public.notify_suggestion(v_voters, case when v_open.id is null then 'dinner_suggested' else 'dinner_countered' end,
    v_deck, p_recipe, v_deck.matched_recipe_id);
  return v_id;
end;
$$;

-- Yes or no to someone else's suggestion. The last yes changes the dinner; a no keeps it.
create or replace function public.answer_dinner(p_suggestion uuid, p_yes boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_deck public.decks;
  v_s public.dinner_suggestions;
begin
  v_deck := public.lock_switchable_deck((select deck_id from public.dinner_suggestions where id = p_suggestion));
  select * into v_s from public.dinner_suggestions where id = p_suggestion for update;
  if v_s.suggested_by = auth.uid() or p_yes is null then
    raise exception 'not_allowed';
  end if;
  -- Sent twice (a retry): already done.
  if (p_yes and v_s.status = 'accepted' and auth.uid() = any (v_s.agreed))
     or (not p_yes and v_s.status = 'declined' and v_s.declined_by = auth.uid()) then
    return;
  end if;
  if v_s.status <> 'open' then
    raise exception 'suggestion_closed';
  end if;
  perform public.settle_suggestion(v_deck, p_suggestion, p_yes);
end;
$$;

-- Takes back one's own suggestion. Nobody is told: the card goes.
create or replace function public.cancel_suggestion(p_suggestion uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_s public.dinner_suggestions;
begin
  select * into v_s from public.dinner_suggestions where id = p_suggestion for update;
  if not found or v_s.suggested_by <> auth.uid() or not public.is_member(v_s.household_id) then
    raise exception 'not_allowed';
  end if;
  if v_s.status in ('accepted', 'declined') then
    raise exception 'suggestion_closed';
  end if;
  update public.dinner_suggestions set status = 'cancelled', resolved_at = now()
  where id = p_suggestion and status = 'open';
end;
$$;

revoke execute on function public.suggest_dinner(uuid, uuid, uuid) from public, anon;
revoke execute on function public.answer_dinner(uuid, boolean) from public, anon;
revoke execute on function public.cancel_suggestion(uuid) from public, anon;
grant execute on function public.suggest_dinner(uuid, uuid, uuid) to authenticated;
grant execute on function public.answer_dinner(uuid, boolean) to authenticated;
grant execute on function public.cancel_suggestion(uuid) to authenticated;

-- The dinner is being cooked, or isn't this deck's any more: nothing left to answer.
create or replace function public.meals_cancel_suggestion()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'DELETE' or (new.recipe_id, new.status, new.for_date, new.deck_id)
       is distinct from (old.recipe_id, old.status, old.for_date, old.deck_id) then
    update public.dinner_suggestions set status = 'cancelled', resolved_at = now()
    where deck_id = old.deck_id and status = 'open';
  end if;
  return null;
end;
$$;
revoke execute on function public.meals_cancel_suggestion() from public, anon, authenticated;
create trigger meals_cancel_suggestion after update or delete on public.meals
  for each row when (old.deck_id is not null) execute function public.meals_cancel_suggestion();

comment on column public.push_outbox.kind is
  'prompt | reminder | deck_dealt | partner_finished | nudge | match | no_match | partner_joined | groceries_added | meal_planned | meal_moved | meal_removed | dinner_suggested | dinner_countered | dinner_switched | dinner_kept';
