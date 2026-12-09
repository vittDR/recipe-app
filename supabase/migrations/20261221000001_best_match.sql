-- Several dishes with everyone's yes: the one the deck scored best is dinner,
-- not the first in deck order. "See other matches" lists the rest, best
-- first, and any of them can be chosen (choose_match).

create or replace function public.deck_mutual_yes(p_deck uuid)
returns table (recipe_id uuid, card_position int, musts int)
language sql stable security definer set search_path = ''
as $$
  select c.recipe_id, c.position,
         count(*) filter (where s.verdict = 'must')::int
  from public.deck_cards c
  join public.decks d on d.id = c.deck_id
  join public.swipes s on s.deck_id = c.deck_id and s.recipe_id = c.recipe_id
  where c.deck_id = p_deck
    and s.user_id = any (d.who_eating)
    and s.verdict in ('yes', 'must')
  group by c.recipe_id, c.position, c.score, d.who_eating
  having count(distinct s.user_id) = cardinality(d.who_eating)
  order by c.score desc, c.position;
$$;
revoke execute on function public.deck_mutual_yes(uuid) from public, anon, authenticated;

-- Recipes everyone said yes to, best deck score first, for "See other matches".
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
  order by c.score desc, c.position;
$$;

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

  -- The best-scored mutual yes; deck order only breaks an equal score.
  select y.recipe_id into v_best
  from public.deck_mutual_yes(p_deck) y
  join public.deck_cards c on c.deck_id = p_deck and c.recipe_id = y.recipe_id
  order by c.score desc, c.position
  limit 1;

  if v_best is not null then
    perform public.record_match(p_deck, v_best);
  else
    update public.decks set status = 'no_match', resolved_at = now() where id = p_deck;
    perform public.enqueue_push(v_deck.who_eating, 'no_match', jsonb_build_object('deck_id', p_deck));
  end if;
end;
$$;
revoke execute on function public.resolve_deck(uuid) from public, anon, authenticated;
