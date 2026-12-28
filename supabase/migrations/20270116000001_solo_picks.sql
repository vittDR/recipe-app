-- A deck for one person ("just me", or a household of one) no longer stops at
-- the first yes: they go through the cards, then choose among what they liked.
-- * on_swipe(): after the last card, one like is dinner, none is a no-match
--   (deal again), several leave the deck open until pick_dinner().
-- * pick_dinner(): dinner from the liked cards, also before the last card.
-- * record_match(), as in 20261027000002, tells nobody about a deck for one:
--   the person who chose is looking at it.

create or replace function public.record_match(p_deck uuid, p_recipe uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_deck public.decks;
begin
  update public.decks
  set status = 'matched', matched_recipe_id = p_recipe, resolved_at = now()
  where id = p_deck
  returning * into v_deck;

  insert into public.meals (household_id, for_date, recipe_id, deck_id, status)
  values (v_deck.household_id, v_deck.for_date, p_recipe, p_deck, 'planned')
  on conflict (household_id, for_date)
  do update set recipe_id = excluded.recipe_id, deck_id = excluded.deck_id, status = 'planned';

  if cardinality(v_deck.who_eating) > 1 then
    perform public.enqueue_push(v_deck.who_eating, 'match',
      jsonb_build_object('deck_id', p_deck, 'recipe_id', p_recipe));
  end if;
end;
$$;
revoke execute on function public.record_match(uuid, uuid) from public, anon, authenticated;

-- As in 20270106000002, except for the deck for one.
create or replace function public.on_swipe()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_deck public.decks;
  v_cards int;
  v_done int;
  v_likes uuid[];
begin
  select * into v_deck from public.decks where id = new.deck_id for update;
  select count(*) into v_cards from public.deck_cards where deck_id = new.deck_id;
  select count(*) into v_done from public.swipes where deck_id = new.deck_id and user_id = new.user_id;

  insert into public.deck_members (deck_id, user_id, swiped_count, finished_at)
  values (new.deck_id, new.user_id, v_done, case when v_done >= v_cards then now() end)
  on conflict (deck_id, user_id) do update
  set swiped_count = excluded.swiped_count,
      finished_at = coalesce(public.deck_members.finished_at, excluded.finished_at);

  if v_done < v_cards then
    return new;
  end if;

  -- A deck for one has nobody to match with: several likes wait for pick_dinner().
  if cardinality(v_deck.who_eating) = 1 then
    select array_agg(s.recipe_id) into v_likes from public.swipes s
    where s.deck_id = new.deck_id and s.user_id = new.user_id and s.verdict in ('yes', 'must');
    if v_likes is null then
      update public.decks set status = 'no_match', resolved_at = now() where id = new.deck_id;
    elsif cardinality(v_likes) = 1 then
      perform public.record_match(new.deck_id, v_likes[1]);
    end if;
    return new;
  end if;

  perform public.enqueue_push(
    array(select u from unnest(v_deck.who_eating) as u
          where u <> new.user_id
            and not exists (select 1 from public.deck_members dm
                            where dm.deck_id = new.deck_id and dm.user_id = u
                              and dm.finished_at is not null)),
    'partner_finished', jsonb_build_object('deck_id', new.deck_id), new.user_id);
  perform public.resolve_deck(new.deck_id);
  return new;
end;
$$;

-- Dinner, chosen among the cards liked in one's own deck.
create or replace function public.pick_dinner(p_deck uuid, p_recipe uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_deck public.decks := public.lock_my_deck(p_deck);
begin
  if v_deck.who_eating <> array[auth.uid()] then
    raise exception 'not_allowed';
  end if;
  -- Sent twice (a retry): already done.
  if v_deck.status = 'matched' and v_deck.matched_recipe_id = p_recipe then
    return;
  end if;
  if v_deck.status <> 'open' then
    raise exception 'not_allowed';
  end if;
  if not exists (select 1 from public.swipes s
                 where s.deck_id = p_deck and s.user_id = auth.uid()
                   and s.recipe_id = p_recipe and s.verdict in ('yes', 'must')) then
    raise exception 'not_a_pick';
  end if;
  perform public.record_match(p_deck, p_recipe);
end;
$$;
revoke execute on function public.pick_dinner(uuid, uuid) from public, anon;
grant execute on function public.pick_dinner(uuid, uuid) to authenticated;
