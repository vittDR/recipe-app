-- End-to-end checks of household lifecycle, privacy and the Tonight rules.
-- Runs as the API roles with a fake JWT subject, like PostgREST does.
\set ON_ERROR_STOP on

create or replace function pg_temp.act_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_user::text, ''), false);
  if p_user is null then
    execute 'reset role';
  else
    execute 'set role authenticated';
  end if;
end $$;

create or replace function pg_temp.check(p_ok boolean, p_msg text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAILED: %', p_msg; end if;
  raise notice 'ok - %', p_msg;
end $$;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.com', '{"first_name":"Vittorio","locale":"fr-FR"}'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.com', '{"full_name":"Camille Martin"}'),
  ('00000000-0000-0000-0000-00000000000c', 'c@example.com', '{}');

select pg_temp.check((select first_name = 'Vittorio' and locale = 'fr' from profiles
                      where id = '00000000-0000-0000-0000-00000000000a'), 'profile created from metadata');
select pg_temp.check((select first_name = 'Camille' from profiles
                      where id = '00000000-0000-0000-0000-00000000000b'), 'first name taken from full name');

-- A creates a household and an invite.
select pg_temp.act_as('00000000-0000-0000-0000-00000000000a');
select create_household('Chez nous', 'Europe/Paris') as hid \gset
select pg_temp.check((select count(*) = 7 from plan_days), 'plan days created');
select code from create_invite() \gset
select pg_temp.check(:'code' ~ '^[A-HJKMNP-Z2-9]{10}$', 'invite code: ten characters of the unambiguous alphabet');
insert into member_goals (user_id, goal, dinner_kcal, dinner_protein_g)
values (auth.uid(), 'build', 800, 50);

-- B joins (typed in lower case, with the dash it's shown with).
select pg_temp.act_as('00000000-0000-0000-0000-00000000000b');
select pg_temp.check(redeem_invite(lower(substr(:'code', 1, 5) || '-' || substr(:'code', 6))) = :'hid'::uuid, 'B joins with the code');
insert into member_goals (user_id, goal, dinner_kcal, dinner_protein_g)
values (auth.uid(), 'lean', 500, 30);

-- Goals are shared within the household.
select pg_temp.check((select count(*) = 2 from member_goals), 'B sees both members'' goals');
select pg_temp.check((select dinner_kcal from member_goals where user_id = '00000000-0000-0000-0000-00000000000a') is not null,
                     'B reads A''s goals');
select pg_temp.check((select count(*) = 2 from profiles), 'B sees both profiles');

-- C: outsider sees nothing, cannot reuse the code.
select pg_temp.act_as('00000000-0000-0000-0000-00000000000c');
select pg_temp.check((select count(*) = 0 from households), 'outsider sees no household');
select pg_temp.check((select count(*) = 0 from member_goals), 'outsider sees no goals');
select pg_temp.check(redeem_invite(:'code') is null, 'a used code joins nothing');
select pg_temp.check((select count(*) = 1 from profiles), 'outsider sees only self');
select pg_temp.check((select count(*) = (select count(*) from recipes where household_id is null and collection <> 'web') from library_recipes),
                     'outsider sees the seed library, without the recipes taken from sites');

-- Members edit settings but cannot take ownership.
select pg_temp.act_as('00000000-0000-0000-0000-00000000000b');
update households set name = 'Chez nous deux' where id = :'hid';
do $$ begin
  update households set owner_id = auth.uid();
  raise exception 'should have failed';
exception when insufficient_privilege then null;
end $$;
select pg_temp.check((select name = 'Chez nous deux' and owner_id = '00000000-0000-0000-0000-00000000000a'
                      from households), 'members edit settings, not ownership');

-- List lines by name (as A). Merging lines is the app's job (AddToListSheet).
select pg_temp.act_as('00000000-0000-0000-0000-00000000000a');
select put_grocery_item(gen_random_uuid(), '{"name":"Spinach","quantity":100,"unit":"g"}');
select put_grocery_item(gen_random_uuid(), '{"name":"eggs","quantity":6}');
select pg_temp.check((select quantity = 100 and aisle = 'produce' from grocery_items where name = 'épinards'),
                     'a name lands on its catalogue product, French name and aisle');
select pg_temp.check((select count(*) = 2 from grocery_items), 'two distinct items');

-- Portions: A eats 1.5 servings, B the default 1; the pot is both plates.
-- (A one-part recipe: each plate is servings times a serving.)
select id as rid, kcal_per_serving as rkcal, protein_g_per_serving as rprot
from recipes where title = 'Air-fryer Cajun cod tacos with lime slaw' and household_id is null \gset
update member_goals set servings = 1.5 where user_id = auth.uid();
-- A's calorie goal sizes the plate: their servings don't count while it's on.
select pg_temp.check((select abs(kcal - :rkcal) < 0.01 and servings = 1 and pot_servings = 2
                      from my_portion(:'rid')), 'with a calorie goal, a plate starts from one serving');
-- A's target is 800 kcal / 50 g: fits needs 640-960 kcal and at least 42.5 g protein.
select pg_temp.check((select fits = (abs(:rkcal - 800) <= 160 and :rprot >= 42.5)
                      from my_portion(:'rid')), 'fits: calories within 20%, enough protein');
update member_goals set dinner_kcal = null where user_id = auth.uid();
select pg_temp.check((select abs(kcal - 1.5 * :rkcal) < 0.01 and abs(protein_g - 1.5 * :rprot) < 0.01
                             and servings = 1.5 and pot_servings = 2.5
                      from my_portion(:'rid')), 'without one, plate is own servings, pot is everyone''s');
update member_goals set servings = 1, dinner_kcal = 800 where user_id = auth.uid();

-- Deal a deck the way the deal-deck function does (service role).
reset role;
insert into decks (id, household_id, for_date, started_by, who_eating)
values ('10000000-0000-0000-0000-000000000001', :'hid', current_date,
        '00000000-0000-0000-0000-00000000000a',
        array['00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000000000b']::uuid[]);
insert into deck_cards (deck_id, recipe_id, position, score, fit_score)
select '10000000-0000-0000-0000-000000000001', id, row_number() over (order by title), 1, 0.5
from (select id, title from recipes where household_id is null order by title limit 3) s;
select recipe_id as r1 from deck_cards where position = 1 \gset
select recipe_id as r2 from deck_cards where position = 2 \gset
select recipe_id as r3 from deck_cards where position = 3 \gset

-- Outsider cannot swipe.
select pg_temp.act_as('00000000-0000-0000-0000-00000000000c');
do $$ begin
  insert into swipes (deck_id, recipe_id, user_id, verdict)
  values ('10000000-0000-0000-0000-000000000001', (select recipe_id from deck_cards limit 1), auth.uid(), 'yes');
  raise exception 'should have failed';
exception when insufficient_privilege then null;
          when others then if sqlerrm = 'should have failed' then raise; end if;
end $$;

-- A swipes: pass, yes, must.
select pg_temp.act_as('00000000-0000-0000-0000-00000000000a');
insert into swipes (deck_id, recipe_id, user_id, verdict) values
  ('10000000-0000-0000-0000-000000000001', :'r1', auth.uid(), 'pass'),
  ('10000000-0000-0000-0000-000000000001', :'r2', auth.uid(), 'yes'),
  ('10000000-0000-0000-0000-000000000001', :'r3', auth.uid(), 'must');
select pg_temp.check((select finished_at is not null and swiped_count = 3 from deck_members
                      where user_id = auth.uid()), 'A finished');

-- A finished deck can't be undone.
select pg_temp.check(undo_swipe('10000000-0000-0000-0000-000000000001') is null, 'no undo once finished');

-- B mid-swipe cannot see A's verdicts; after finishing, can.
select pg_temp.act_as('00000000-0000-0000-0000-00000000000b');
insert into swipes (deck_id, recipe_id, user_id, verdict) values
  ('10000000-0000-0000-0000-000000000001', :'r1', auth.uid(), 'pass');
insert into taste_signals (recipe_id, kind, value, deck_id)
values (:'r1', 'reason', 'too_long', '10000000-0000-0000-0000-000000000001');
-- Undo takes back B's last choice and its reason; B chooses again.
select pg_temp.check(undo_swipe('10000000-0000-0000-0000-000000000001') = :'r1'::uuid, 'undo returns the card');
select pg_temp.check((select count(*) = 0 from swipes), 'undone swipe is gone');
select pg_temp.check((select count(*) = 0 from taste_signals where kind = 'reason'), 'its pass reason is gone');
select pg_temp.check((select swiped_count = 0 from deck_members where user_id = auth.uid()), 'progress goes back');
select pg_temp.check(undo_swipe('10000000-0000-0000-0000-000000000001') is null, 'nothing left to undo');
insert into swipes (deck_id, recipe_id, user_id, verdict) values
  ('10000000-0000-0000-0000-000000000001', :'r1', auth.uid(), 'yes');
select pg_temp.check((select count(*) = 1 from swipes), 'B mid-deck sees only own swipes');
select pg_temp.check((select array_agg(recipe_id) = array[:'r3'::uuid]
                      from partner_musts('10000000-0000-0000-0000-000000000001')),
                     'B mid-deck sees A''s must-have, and only that');
select pg_temp.act_as('00000000-0000-0000-0000-00000000000c');
select pg_temp.check((select count(*) = 0 from partner_musts('10000000-0000-0000-0000-000000000001')),
                     'outsider sees no must-haves');
select pg_temp.act_as('00000000-0000-0000-0000-00000000000b');
select pg_temp.check((select status = 'open' from decks), 'deck still open');
insert into swipes (deck_id, recipe_id, user_id, verdict) values
  ('10000000-0000-0000-0000-000000000001', :'r2', auth.uid(), 'pass'),
  ('10000000-0000-0000-0000-000000000001', :'r3', auth.uid(), 'pass');
select pg_temp.check((select count(*) = 6 from swipes), 'B sees all swipes after finishing');
select pg_temp.check((select status = 'no_match' and resolved_at is not null from decks), 'no mutual yes -> no match');
select pg_temp.check((select count(*) = 0 from meals where for_date = current_date), 'no meal without a match');

-- A no-match deck can't be closed or undone; a new deck can be dealt the same evening.
select close_deck('10000000-0000-0000-0000-000000000001');
select pg_temp.check((select status = 'no_match' from decks), 'no match stays no match');

-- Clients cannot read the push outbox (RLS with no policies); the server can.
select pg_temp.check((select count(*) = 0 from push_outbox), 'clients cannot read the outbox');
reset role;
select pg_temp.check((select count(*) filter (where kind = 'partner_joined') = 1
                         and count(*) filter (where kind = 'match') = 0
                         and count(*) filter (where kind = 'no_match') = 2
                      from push_outbox), 'outbox has join and no-match pushes');

-- Second deck: mutual yes on three cards -> the best deck score wins, not the
-- first card; the others are offered, best first.
insert into decks (id, household_id, for_date, started_by, who_eating)
values ('10000000-0000-0000-0000-000000000002', :'hid', current_date + 1,
        '00000000-0000-0000-0000-00000000000b',
        array['00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000000000b']::uuid[]);
insert into deck_cards (deck_id, recipe_id, position, score) values
  ('10000000-0000-0000-0000-000000000002', :'r1', 1, 1.0),
  ('10000000-0000-0000-0000-000000000002', :'r2', 2, 1.5),
  ('10000000-0000-0000-0000-000000000002', :'r3', 3, 2.0);
select pg_temp.act_as('00000000-0000-0000-0000-00000000000a');
insert into swipes (deck_id, recipe_id, user_id, verdict) values
  ('10000000-0000-0000-0000-000000000002', :'r1', auth.uid(), 'yes'),
  ('10000000-0000-0000-0000-000000000002', :'r2', auth.uid(), 'must'),
  ('10000000-0000-0000-0000-000000000002', :'r3', auth.uid(), 'yes');
select pg_temp.act_as('00000000-0000-0000-0000-00000000000b');
insert into swipes (deck_id, recipe_id, user_id, verdict) values
  ('10000000-0000-0000-0000-000000000002', :'r1', auth.uid(), 'yes'),
  ('10000000-0000-0000-0000-000000000002', :'r2', auth.uid(), 'yes'),
  ('10000000-0000-0000-0000-000000000002', :'r3', auth.uid(), 'yes');
select pg_temp.check((select matched_recipe_id = :'r3' from decks where id = '10000000-0000-0000-0000-000000000002'),
                     'best-scored mutual yes wins, not the first card');
select pg_temp.check((select array_agg(m.recipe_id order by m.n) = array[:'r3', :'r2', :'r1']::uuid[]
                      from deck_matches('10000000-0000-0000-0000-000000000002') with ordinality m(recipe_id, card_position, n)),
                     'other matches offered, best score first');
-- Ingredients sent to the list are remembered on the meal, until the dish changes.
update meals set listed_at = now() where deck_id = '10000000-0000-0000-0000-000000000002';
select pg_temp.check((select listed_at is not null from meals where deck_id = '10000000-0000-0000-0000-000000000002'),
                     'meal remembers its groceries were added');
update meals set recipe_id = :'r2' where deck_id = '10000000-0000-0000-0000-000000000002';
select pg_temp.check((select listed_at is null and recipe_id = :'r2' from meals where for_date = current_date + 1),
                     'a new dish for the evening needs its groceries again');

-- A deck for one: the likes wait for the person's choice.
reset role;
insert into decks (id, household_id, for_date, started_by, who_eating)
select ('10000000-0000-0000-0000-00000000000' || n)::uuid, :'hid', current_date + n,
       '00000000-0000-0000-0000-00000000000a', array['00000000-0000-0000-0000-00000000000a']::uuid[]
from generate_series(3, 6) n;
insert into deck_cards (deck_id, recipe_id, position)
select ('10000000-0000-0000-0000-00000000000' || n)::uuid, r.id, r.pos
from generate_series(3, 6) n, (values (:'r1'::uuid, 1), (:'r2'::uuid, 2), (:'r3'::uuid, 3)) r(id, pos);
create temp table pushes_before as select count(*) as n from push_outbox;
select pg_temp.act_as('00000000-0000-0000-0000-00000000000a');

-- Several likes: open until one is picked, and only a liked card can be.
insert into swipes (deck_id, recipe_id, user_id, verdict) values
  ('10000000-0000-0000-0000-000000000003', :'r1', auth.uid(), 'yes');
select pg_temp.check((select status = 'open' from decks where id = '10000000-0000-0000-0000-000000000003'),
                     'deck for one: a yes does not end it');
insert into swipes (deck_id, recipe_id, user_id, verdict) values
  ('10000000-0000-0000-0000-000000000003', :'r2', auth.uid(), 'must'),
  ('10000000-0000-0000-0000-000000000003', :'r3', auth.uid(), 'pass');
select pg_temp.check((select d.status = 'open' and m.finished_at is not null from decks d
                      join deck_members m on m.deck_id = d.id and m.user_id = auth.uid()
                      where d.id = '10000000-0000-0000-0000-000000000003'), 'deck for one: done, the choice is still to make');
select pg_temp.check((select count(*) = 0 from meals where deck_id = '10000000-0000-0000-0000-000000000003'), 'no dinner before the choice');
do $$ begin
  perform pick_dinner('10000000-0000-0000-0000-000000000003',
    (select recipe_id from swipes where deck_id = '10000000-0000-0000-0000-000000000003' and verdict = 'pass'));
  raise exception 'should have failed';
exception when others then if sqlerrm <> 'not_a_pick' then raise; end if;
end $$;
-- Nobody else picks for them.
select pg_temp.act_as('00000000-0000-0000-0000-00000000000b');
select set_config('test.r1', :'r1', false);
do $$ begin
  perform pick_dinner('10000000-0000-0000-0000-000000000003', current_setting('test.r1')::uuid);
  raise exception 'should have failed';
exception when others then if sqlerrm <> 'not_allowed' then raise; end if;
end $$;
select pg_temp.act_as('00000000-0000-0000-0000-00000000000a');
select pick_dinner('10000000-0000-0000-0000-000000000003', :'r1');
select pg_temp.check((select d.status = 'matched' and d.matched_recipe_id = :'r1' and m.recipe_id = :'r1' and m.for_date = d.for_date
                      from decks d join meals m on m.deck_id = d.id
                      where d.id = '10000000-0000-0000-0000-000000000003'), 'the pick is dinner');
select pick_dinner('10000000-0000-0000-0000-000000000003', :'r1');
do $$ begin
  perform pick_dinner('10000000-0000-0000-0000-000000000003',
    (select recipe_id from swipes where deck_id = '10000000-0000-0000-0000-000000000003' and verdict = 'must'));
  raise exception 'should have failed';
exception when others then if sqlerrm <> 'not_allowed' then raise; end if;
end $$;

-- One like after the last card is dinner; none is a no-match.
insert into swipes (deck_id, recipe_id, user_id, verdict) values
  ('10000000-0000-0000-0000-000000000004', :'r1', auth.uid(), 'pass'),
  ('10000000-0000-0000-0000-000000000004', :'r2', auth.uid(), 'yes'),
  ('10000000-0000-0000-0000-000000000004', :'r3', auth.uid(), 'pass'),
  ('10000000-0000-0000-0000-000000000005', :'r1', auth.uid(), 'pass'),
  ('10000000-0000-0000-0000-000000000005', :'r2', auth.uid(), 'pass'),
  ('10000000-0000-0000-0000-000000000005', :'r3', auth.uid(), 'pass');
select pg_temp.check((select status = 'matched' and matched_recipe_id = :'r2' from decks
                      where id = '10000000-0000-0000-0000-000000000004'), 'deck for one: a single like is dinner');
select pg_temp.check((select status = 'no_match' from decks where id = '10000000-0000-0000-0000-000000000005'),
                     'deck for one: no like, deal again');

-- Picked before the last card.
insert into swipes (deck_id, recipe_id, user_id, verdict) values
  ('10000000-0000-0000-0000-000000000006', :'r1', auth.uid(), 'yes');
select pick_dinner('10000000-0000-0000-0000-000000000006', :'r1');
select pg_temp.check((select status = 'matched' from decks where id = '10000000-0000-0000-0000-000000000006'),
                     'deck for one: a pick ends it early');
reset role;
select pg_temp.check((select count(*) from push_outbox) = (select n from pushes_before), 'deck for one: nobody is notified');
drop table pushes_before;

-- Partner sees A's numbers and fit booleans.
reset role;
insert into member_portions (deck_id, recipe_id, user_id, kcal, protein_g, fits) values
  ('10000000-0000-0000-0000-000000000001', :'r1', '00000000-0000-0000-0000-00000000000a', 800, 50, true);
select pg_temp.act_as('00000000-0000-0000-0000-00000000000b');
select pg_temp.check((select count(*) = 1 from member_portions), 'partner reads numbers');
select pg_temp.check((select fits from member_fits('10000000-0000-0000-0000-000000000001')
                      where user_id = '00000000-0000-0000-0000-00000000000a'), 'partner sees fit boolean');

-- Owner leaves: B becomes owner. Removing members is owner-only.
do $$ begin
  perform remove_member('00000000-0000-0000-0000-00000000000a');
  raise exception 'should have failed';
exception when others then if sqlerrm <> 'owner_only' then raise; end if;
end $$;
select pg_temp.act_as('00000000-0000-0000-0000-00000000000a');
select leave_household();
select pg_temp.act_as('00000000-0000-0000-0000-00000000000b');
select pg_temp.check((select owner_id = '00000000-0000-0000-0000-00000000000b' from households),
                     'ownership passes on when the owner leaves');

-- Scheduler: prompt queued once per local day on cook days. The clock is
-- pinned (Paris is UTC+1 in January) so the result never depends on when the
-- suite runs; dates are far from the decks created above.
reset role;
update households set prompt_time = '18:00', reminder_time = '21:00',
                      last_prompt_on = null, last_reminder_on = null;
select enqueue_due_prompts('2030-01-07 18:01+01') as n1 \gset
select enqueue_due_prompts('2030-01-07 18:01+01') as n2 \gset
select pg_temp.check(:n1 = 1 and :n2 = 0, 'prompt queued exactly once');
select pg_temp.check((select count(*) = 0 from households where last_reminder_on is not null),
                     'reminder waits for its time');

-- Windows that cross midnight still fire, once, for the evening they belong to.
update households set prompt_time = '23:30', reminder_time = '22:30',
                      last_prompt_on = null, last_reminder_on = null;
select enqueue_due_prompts('2030-01-08 23:45+01') as n1 \gset
select enqueue_due_prompts('2030-01-09 00:15+01') as n2 \gset
select pg_temp.check(:n1 = 2 and :n2 = 0, 'late prompt and reminder fire once across midnight');
select pg_temp.check((select bool_and(last_prompt_on = '2030-01-08' and last_reminder_on = '2030-01-08')
                      from households), 'late sends count for the evening they belong to');
select enqueue_due_prompts('2030-01-10 00:15+01') as n1 \gset
select pg_temp.check(:n1 = 2 and (select bool_and(last_prompt_on = '2030-01-09') from households),
                     'window opened before midnight is honoured after it');
select enqueue_due_prompts('2030-01-10 01:20+01') as n1 \gset
select enqueue_due_prompts('2030-01-10 23:31+01') as n2 \gset
select pg_temp.check(:n1 = 0 and :n2 = 2, 'next evening fires again, closed window does not');

-- This week: a date set off skips its prompts even on a usual cook day, a date
-- set on fires on a usual day off, and other dates follow the usual week.
-- 2030-01-14 is a Monday, 2030-01-19 a Saturday.
update households set prompt_time = '18:00', reminder_time = '21:00',
                      last_prompt_on = null, last_reminder_on = null;
update plan_days set cook_at_home = (weekday <> 6);
insert into plan_dates (household_id, for_date, cook_at_home)
select id, date '2030-01-14', false from households union all
select id, date '2030-01-19', true from households;
select pg_temp.check((select bool_and(not is_cook_day(id, '2030-01-14') and is_cook_day(id, '2030-01-15')
                                      and is_cook_day(id, '2030-01-19') and not is_cook_day(id, '2030-01-26'))
                      from households), 'dates set this week override the usual week');
select enqueue_due_prompts('2030-01-14 18:01+01') as n1 \gset
select enqueue_due_prompts('2030-01-15 18:01+01') as n2 \gset
select enqueue_due_prompts('2030-01-19 18:01+01') as n3 \gset
select enqueue_due_prompts('2030-01-26 18:01+01') as n4 \gset
select pg_temp.check(:n1 = 0 and :n2 = 1 and :n3 = 1 and :n4 = 0, 'prompts follow this week, then the usual week');
