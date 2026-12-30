-- A shared deck's other matches: the default is the one that suits everyone
-- best, another can be suggested, and dinner only changes once the others agree.
\set ON_ERROR_STOP on

create or replace function pg_temp.act_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_user::text, ''), false);
  if p_user is null then execute 'reset role'; else execute 'set role authenticated'; end if;
end $$;
create or replace function pg_temp.check(p_ok boolean, p_msg text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAILED: %', p_msg; end if;
  raise notice 'ok - %', p_msg;
end $$;
create or replace function pg_temp.refused(p_sql text, p_error text, p_msg text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlerrm not like p_error || '%' then raise exception 'FAILED: % (got: %)', p_msg, sqlerrm; end if;
    raise notice 'ok - % (%)', p_msg, sqlerrm;
    return;
  end;
  raise exception 'FAILED: %', p_msg;
end $$;

\set ann '00000000-0000-0000-0000-0000000d5001'
\set bob '00000000-0000-0000-0000-0000000d5002'
\set cat '00000000-0000-0000-0000-0000000d5003'
\set out '00000000-0000-0000-0000-0000000d5004'
insert into auth.users (id, email, raw_user_meta_data) values
  (:'ann', 'ann@example.com', '{"first_name":"Ann"}'), (:'bob', 'bob@example.com', '{"first_name":"Bob"}'),
  (:'cat', 'cat@example.com', '{"first_name":"Cat"}'), (:'out', 'out@example.com', '{"first_name":"Out"}');
select id as r1 from recipes where household_id is null order by title limit 1 \gset
select id as r2 from recipes where household_id is null order by title limit 1 offset 1 \gset
select id as r3 from recipes where household_id is null order by title limit 1 offset 2 \gset
select id as r4 from recipes where household_id is null order by title limit 1 offset 3 \gset
select (now() at time zone 'Europe/Paris')::date as today \gset

select pg_temp.act_as(:'ann');
select create_household('Chez Ann', 'Europe/Paris') as h \gset
select pg_temp.act_as(null);
insert into household_members (household_id, user_id) values (:'h', :'bob'), (:'h', :'cat');

-- A deck of four cards: everyone likes the first three. `score` prefers r1, match_score r2, then r3, then r1.
create or replace function pg_temp.deal(p_deck uuid, p_household uuid, p_date date, p_who uuid[], p_recipes uuid[], p_scored boolean) returns void language plpgsql as $$
begin
  insert into decks (id, household_id, for_date, started_by, who_eating) values (p_deck, p_household, p_date, p_who[1], p_who);
  insert into deck_cards (deck_id, recipe_id, position, score, match_score)
  select p_deck, p_recipes[i], i, (array[9, 5, 4, 8])[i], case when p_scored then (array[1, 3, 2, 9])[i] end from generate_series(1, 4) i;
  insert into deck_members (deck_id, user_id) select p_deck, unnest(p_who);
  insert into swipes (deck_id, recipe_id, user_id, verdict)
  select p_deck, p_recipes[i], u, (case when i = 4 and u = p_who[1] then 'pass' else 'yes' end)::verdict
  from unnest(p_who) u, generate_series(1, 4) i;
end $$;
select array[:'r1', :'r2', :'r3', :'r4']::uuid[] as rs \gset
\set d1 '50000000-0000-0000-0000-000000000001'
\set d2 '50000000-0000-0000-0000-000000000002'
\set d3 '50000000-0000-0000-0000-000000000003'
select pg_temp.deal(:'d1', :'h', :'today', array[:'ann', :'bob']::uuid[], :'rs', true);

select pg_temp.check((select status = 'matched' and matched_recipe_id = :'r2' from decks where id = :'d1'),
                     'dinner is the match that suits everyone best, not the best deck score');
select pg_temp.act_as(:'ann');
select pg_temp.check((select array_agg(m.recipe_id order by m.n) = array[:'r2', :'r3', :'r1']::uuid[]
                      from deck_matches(:'d1') with ordinality m(recipe_id, card_position, n)), 'the matches come best for everyone first');
select pg_temp.act_as(null);
delete from push_outbox;

-- Who can suggest what.
select pg_temp.act_as(:'cat');
select pg_temp.refused(format('select suggest_dinner(%L, %L)', :'d1', :'r3'), 'not_allowed', 'someone not eating can''t suggest');
select pg_temp.act_as(:'out');
select pg_temp.refused(format('select suggest_dinner(%L, %L)', :'d1', :'r3'), 'not_allowed', 'nor someone outside the household');
select pg_temp.act_as(:'ann');
select pg_temp.refused(format('select suggest_dinner(%L, %L)', :'d1', :'r2'), 'not_a_match', 'tonight''s dish is not a suggestion');
select pg_temp.refused(format('select suggest_dinner(%L, %L)', :'d1', :'r4'), 'not_a_match', 'nor a dish one of them passed on');
select pg_temp.refused(format('insert into dinner_suggestions (household_id, deck_id, recipe_id, suggested_by) values (%L, %L, %L, %L)', :'h', :'d1', :'r3', :'ann'),
                       'permission denied', 'suggestions are written by the functions only');

-- Ann suggests; nothing changes yet.
select suggest_dinner(:'d1', :'r3') as s1 \gset
select pg_temp.check(suggest_dinner(:'d1', :'r3') = :'s1', 'sent twice, one suggestion');
select pg_temp.refused(format('select suggest_dinner(%L, %L, %L)', :'d1', :'r1', :'s1'), 'suggestion_open', 'one open suggestion at a time');
select pg_temp.refused(format('select answer_dinner(%L, true)', :'s1'), 'not_allowed', 'nobody answers their own suggestion');
select pg_temp.check((select recipe_id = :'r2' from meals where deck_id = :'d1'), 'dinner stays until the answer');
select pg_temp.act_as(:'out');
select pg_temp.check((select count(*) = 0 from dinner_suggestions), 'an outsider sees no suggestion');
select pg_temp.refused(format('select answer_dinner(%L, true)', :'s1'), 'not_allowed', 'and can''t answer one');
select pg_temp.act_as(null);
select pg_temp.check((select count(*) = 1 and bool_and(user_id = :'bob' and kind = 'dinner_suggested' and payload ->> 'name' = 'Ann'
                        and payload ? 'recipe_en' and payload ? 'instead_fr' and payload ->> 'date' = :'today') from push_outbox),
                     'Bob is told once, with both dishes');
delete from push_outbox;

-- Bob declines: dinner stays, Ann hears it, and that dish is settled for tonight.
select pg_temp.act_as(:'bob');
select answer_dinner(:'s1', false);
select answer_dinner(:'s1', false);
select pg_temp.refused(format('select answer_dinner(%L, true)', :'s1'), 'suggestion_closed', 'a no stands');
select pg_temp.act_as(null);
select pg_temp.check((select recipe_id = :'r2' from meals where deck_id = :'d1'), 'a no keeps dinner');
select pg_temp.check((select count(*) = 1 and bool_and(user_id = :'ann' and kind = 'dinner_kept') from push_outbox), 'Ann is told once');
delete from push_outbox;
select pg_temp.act_as(:'ann');
select pg_temp.refused(format('select suggest_dinner(%L, %L)', :'d1', :'r3'), 'already_declined', 'a declined dish isn''t asked again');

-- Ann suggests another; Bob answers with his own idea, the one he declined: his to bring back.
select suggest_dinner(:'d1', :'r1') as s2 \gset
select pg_temp.act_as(:'bob');
select pg_temp.refused(format('select suggest_dinner(%L, %L)', :'d1', :'r3'), 'suggestion_open', 'an unseen suggestion isn''t replaced silently');
select suggest_dinner(:'d1', :'r3', :'s2') as s3 \gset
select pg_temp.check((select status = 'replaced' from dinner_suggestions where id = :'s2')
                     and (select count(*) = 1 from dinner_suggestions where status = 'open'), 'the counter-suggestion replaces the first');
select pg_temp.refused(format('select cancel_suggestion(%L)', :'s2'), 'not_allowed', 'only whoever suggested can take it back');
select pg_temp.act_as(null);
select pg_temp.check((select count(*) = 1 from push_outbox where kind = 'dinner_countered' and user_id = :'ann'), 'Ann gets his idea');
delete from push_outbox;
update meals set listed_at = now() where deck_id = :'d1';
select count(*) as items from grocery_items \gset

-- Ann says yes: dinner changes for both.
select pg_temp.act_as(:'ann');
select answer_dinner(:'s3', true);
select answer_dinner(:'s3', true);
select pg_temp.check((select recipe_id = :'r3' and status = 'planned' and deck_id = :'d1' from meals where for_date = :'today')
                     and (select matched_recipe_id = :'r3' from decks where id = :'d1'), 'a yes changes dinner, on the meal and the deck');
select pg_temp.act_as(null);
select pg_temp.check((select status = 'accepted' from dinner_suggestions where id = :'s3'), 'the suggestion is accepted, not cancelled by its own change');
select pg_temp.check((select count(*) = 1 and bool_and(user_id = :'bob' and kind = 'dinner_switched') from push_outbox), 'Bob is told once');
select pg_temp.check((select count(*) = :items from grocery_items), 'the grocery list is left alone');
delete from push_outbox;

-- Taken back; and cooking ends an open suggestion.
select pg_temp.act_as(:'ann');
select suggest_dinner(:'d1', :'r2') as s4 \gset
select cancel_suggestion(:'s4');
select pg_temp.check((select status = 'cancelled' from dinner_suggestions where id = :'s4'), 'one''s own suggestion can be taken back');
select suggest_dinner(:'d1', :'r2') as s5 \gset
select pg_temp.act_as(:'bob');
update meals set status = 'cooked' where deck_id = :'d1';
select pg_temp.check((select status = 'cancelled' from dinner_suggestions where id = :'s5'), 'starting to cook ends it');
select pg_temp.refused(format('select answer_dinner(%L, true)', :'s5'), 'dinner_settled', 'too late to switch');
select pg_temp.refused(format('select suggest_dinner(%L, %L)', :'d1', :'r2'), 'dinner_settled', 'or to suggest');
select pg_temp.act_as(null);

-- Three eating, on a deck dealt before match_score: everyone else has to agree.
select pg_temp.deal(:'d2', :'h', :'today'::date + 1, array[:'ann', :'bob', :'cat']::uuid[], :'rs', false);
select pg_temp.check((select matched_recipe_id = :'r1' from decks where id = :'d2'), 'an older deck still goes by its score');
delete from push_outbox;
select pg_temp.act_as(:'ann');
select suggest_dinner(:'d2', :'r2') as s6 \gset
select pg_temp.act_as(:'bob');
select answer_dinner(:'s6', true);
select pg_temp.check((select status = 'open' from dinner_suggestions where id = :'s6')
                     and (select recipe_id = :'r1' from meals where deck_id = :'d2'), 'one yes of two: still waiting');
select pg_temp.act_as(:'cat');
-- The same idea at the same time counts as a yes.
select pg_temp.check(suggest_dinner(:'d2', :'r2') = :'s6' and true, 'the same dish suggested back is a yes');
select pg_temp.check((select recipe_id = :'r2' from meals where deck_id = :'d2'), 'the last yes changes dinner');
select suggest_dinner(:'d2', :'r3') as s7 \gset
-- Moving the dinner ends the suggestion about its evening.
select move_meal((select id from meals where deck_id = :'d2'), :'today'::date + 5);
select pg_temp.check((select status = 'cancelled' from dinner_suggestions where id = :'s7'), 'moving the dinner ends it');
select pg_temp.act_as(null);

-- An evening gone by.
select pg_temp.deal(:'d3', :'h', :'today'::date - 1, array[:'ann', :'bob']::uuid[], :'rs', true);
insert into dinner_suggestions (household_id, deck_id, recipe_id, suggested_by) values (:'h', :'d3', :'r3', :'ann') returning id as s8 \gset
select pg_temp.act_as(:'bob');
select pg_temp.refused(format('select answer_dinner(%L, true)', :'s8'), 'dinner_settled', 'an unanswered suggestion ends with its evening');
select pg_temp.act_as(null);

-- Leave nothing behind: later tests count households and pushes.
delete from households where id = :'h';
delete from auth.users where id in (:'ann', :'bob', :'cat', :'out');
delete from push_outbox;
