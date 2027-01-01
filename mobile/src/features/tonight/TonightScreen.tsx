// Ce soir: one evening at a time, tonight by
// default, another from the week strip or the calendar (?date=). No deck: deal
// one, with its settings a bar away. A deck running: start
// or continue swiping. Done swiping: who's still swiping, my yeses, the
// nudge (my own deck: my picks, to choose from). Decided: the dish, with Move and Remove; what's coming up,
// and one groceries card for the planned meals not yet sent to the list. A
// past evening: what was eaten and its rating, or a way to log it. The logic is
// shared (@shared/lib/tonight.ts); this screen draws it. The title and the week
// are there at once; only the evening's card waits for its data (EveningLoading),
// and says so when it can't be loaded (EveningTrouble).
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useLive } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { addDays } from '@shared/lib/dates.ts';
import { type DeckData, loadDeck } from '@shared/lib/deckData.ts';
import { isMyDeck, PICKS_KEPT_DAYS, useOtherPicks } from '@shared/lib/picks.ts';
import { pickAction } from '@shared/lib/picksLogic.ts';
import { recipeTitle } from '@shared/lib/recipeText.ts';
import { fanPoses, useDealCopy, useDealPace, type FanPose } from '@shared/lib/dealLoader.ts';
import { useSuggestions } from '@shared/lib/suggestions.ts';
import { type MealRecipe, useTonight } from '@shared/lib/tonight.ts';
import { listFormat } from '@shared/lib/text.ts';
import type { Mood } from '@shared/lib/types.ts';
import { useTimeouts } from '@shared/lib/useTimeouts.ts';
import { DateSheet, DayCell, StatPills, useWeekdayNames } from '@/components/Choice.tsx';
import {
  Avatar, AvatarPair, Button, Card, confirmSheet, Icon, IconTile, Items, List, ListRow, Press, RecipePhoto, Screen, Section, Shimmer, T, TabHeader, Tag, thumbUrl,
} from '@/components/ui.tsx';
import { AddToListSheet } from '@/features/groceries/AddToListSheet.tsx';
import { RateSheet, Stars } from '@/features/recipes/Rating.tsx';
import { radius, space, type, useTheme } from '@/theme/index.tsx';
import { DealLoader, preloadPhoto } from './DealLoader.tsx';
import { DealArt, JoinArt, joinFront } from './DeckArt.tsx';
import { coverBar, DeckOpening, openFromCard, slideNext, ZOOM, type ZoomCard } from './DeckZoom.tsx';
import { DeckSettingsBar, DeckSettingsSheet, Notice } from './DeckSettings.tsx';
import { GlassBadge, PersonProgress, PillDivider, PillGroup, UndoLink } from './parts.tsx';
import { PickRecipeSheet, RowThumb } from './PickRecipeSheet.tsx';
import { PlanPicksSheet } from './Picks.tsx';
import { SuggestionCard } from './Suggestion.tsx';
import { WeekSheet, WeekStrip } from './WeekStrip.tsx';
import { useServerDown } from '@/components/ServerBanner.tsx';
import { useStill } from '@/lib/motion.ts';

/** The evening's card on its way: a picture, a title, a line and a button, as most evenings have. */
function EveningLoading() {
  const { t } = useI18n();
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={t('app.loading')}>
      <Card flush>
        <Shimmer style={{ height: 200, borderRadius: 0 }} />
        <View style={{ gap: space(4), padding: space(6) }}>
          <Shimmer style={{ height: 22, width: '75%' }} />
          <Shimmer style={{ height: 16, width: '45%' }} />
          <Shimmer style={{ height: 48, marginTop: space(3), borderRadius: 999 }} />
        </View>
      </Card>
    </View>
  );
}

/** The evening couldn't be loaded, or is taking long: why, as far as we know, and a way to try again. */
function EveningTrouble({ kind, onRetry }: { kind: 'failed' | 'slow'; onRetry: () => void }) {
  const { t } = useI18n();
  const serverDown = useServerDown();
  return (
    <View accessibilityLiveRegion="polite">
      <Card style={{ alignItems: 'center', gap: space(4), padding: space(7) }}>
        <IconTile name="alert" />
        <T v="title-s" center>{t(kind === 'slow' ? 'tonight.loadSlow' : 'tonight.loadFailed')}</T>
        <T color="muted" center>{t(serverDown ? 'app.serverDownStart' : kind === 'slow' ? 'tonight.loadSlowHint' : 'tonight.loadFailedHint')}</T>
        <Button block variant="inCard" icon="reset" onPress={onRetry}>{t('app.retry')}</Button>
      </Card>
    </View>
  );
}

export function TonightScreen() {
  const { t, tn, locale } = useI18n();
  const { c, scheme } = useTheme();
  const { userId, members, memberName, memberColor, memberPerson } = useSession();
  const router = useRouter();
  const weekdayNames = useWeekdayNames();
  // Deal the deck: a deck shuffles while deal-deck works, then turns into the first Swipe card.
  const pace = useDealPace(preloadPhoto, useStill());

  // Any evening, from the strip, the calendar or a link (/?date=; links from before read /?day=).
  const params = useLocalSearchParams<{ date?: string; day?: string }>();
  const day = typeof params.date === 'string' ? params.date : typeof params.day === 'string' ? params.day : null;
  const {
    coming, weekday, today, selected, week, isToday, isPast, titleOf, eveningName, selectDay, moveWeek, backToTonight, longDate, dayLabel, forEvening,
    diet: loadedDiet, data, waiting, trouble, retry, deck, open, dayMeal, upcoming, myProgress, iSwipe, total, deckSummary, progressOf, markOf, plateOf,
    stripDay, weekDays, weekLoading, turnSheetWeek, sheetThisWeek, calendarFrom, groceries, groceriesLine, showGroceries, canAddGroceries,
    table, settings, pick, settingsOpen, setSettingsOpen, settingsView, openSettings, dealing, error, deal,
    listOpen, setListOpen, weekOpen, setWeekOpen, rateOpen, setRateOpen, pickOpen, setPickOpen, moveOpen, setMoveOpen, moving, moveMeals,
    moveAction, moveNote, toggleDay, logMeal, removeMeal, moveMeal, nudge, nudged, resetDeck, cook, openRecipe, reload,
  } = useTonight(day, {
    navigate: (path) => router.push(path as never),
    setDate: (date) => router.setParams({ date: date ?? undefined, day: undefined }),
    confirm: confirmSheet,
    thumbUrl,
    debug: __DEV__,
    dealt: pace.settle,
  });

  // Whatever draws a deck's art waits for the diet (`waiting`), so the fallback is never seen.
  const diet = loadedDiet ?? 'everything';

  // Back from a deck: how far I got in it isn't in what Ce soir listens to (decks, meals), so it's read again.
  const shownBefore = useRef(false);
  useFocusEffect(useCallback(() => {
    if (shownBefore.current) void reload();
    shownBefore.current = true;
  }, [reload]));

  const header = (
    <TabHeader overline={longDate(selected)} title={titleOf(selected)}
      right={(
        // The calendar button; on another evening than tonight it extends into "Today".
        // It grows and shrinks round "Today" (LinearTransition) instead of jumping; Reduce Motion skips it.
        <PillGroup layout={LinearTransition.duration(260)}>
          <Press onPress={() => setWeekOpen(true)} accessibilityLabel={t('week.open')}
            style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="calendar" size={20} color={c['ink-2']} />
          </Press>
          {!isToday && (
            <Animated.View entering={FadeIn.duration(200).delay(80)} exiting={FadeOut.duration(120)} style={{ flexDirection: 'row', alignItems: 'center' }}>
              <PillDivider />
              <UndoLink label={t('calendar.today')} onPress={backToTonight} style={{ height: 40, paddingLeft: space(3), paddingRight: space(4) }} />
            </Animated.View>
          )}
        </PillGroup>
      )} />
  );

  const dealLines = useDealCopy({ tonight: isToday, tomorrow: selected === coming[1], weekday: weekday(selected) },
    settings.members.length + settings.eaters.length + settings.guests);
  // The loader opens over Ce soir; the deal card's fan, measured at the tap, gathers into its deck.
  const art = useRef<ComponentRef<typeof View>>(null);
  const [dealFrom, setDealFrom] = useState<FanPose[] | null>(null);
  const dealFromCard = () => {
    if (!art.current) {
      void deal();
      return;
    }
    art.current.measureInWindow((x, y, width, height) => {
      setDealFrom(fanPoses({ x, y, width, height }));
      void deal();
    });
  };
  // A running deck opens out of its card: Ce soir fades to paper around the card's picture, then the deck grows it (DeckZoom.tsx).
  const joinArt = useRef<ComponentRef<typeof View>>(null);
  const [opening, setOpening] = useState<ZoomCard | null>(null);
  const still = useStill();
  const later = useTimeouts();
  const openDeck = (id: string, mood: Mood | null) => {
    const go = () => router.push(`/deck/${id}`);
    if (still || !joinArt.current) return go();
    joinArt.current.measureInWindow((x, y, width, height) => {
      const card = { ...joinFront(id, mood, diet, { x, y, width, height }) };
      setOpening(card);
      later(() => {
        openFromCard(id, card);
        go();
        // The deck covers Ce soir by now: put it back as it was, for coming back.
        later(() => setOpening(null), 120);
      }, ZOOM.fade);
    });
  };
  const loaderUp = dealing || pace.holding;
  // Both open in front of the tab bar, as the deck they lead to does.
  const covering = loaderUp || !!opening;
  useEffect(() => {
    coverBar(covering);
    return () => coverBar(false);
  }, [covering]);
  // Not carried over to a deal from elsewhere (changing a dinner): that deck rises in.
  const [wasUp, setWasUp] = useState(false);
  if (loaderUp !== wasUp) {
    setWasUp(loaderUp);
    if (!loaderUp) setDealFrom(null);
  }
  // A deal that fails fades the loader out (its exiting animation), back to Ce soir underneath.
  const loader = loaderUp && <DealLoader title={titleOf(selected)} lines={dealLines} onBegin={pace.begin} from={dealFrom} stopAt={pace.stopAt}
    firstDeck={!data?.lastDeck} />;
  // Decided: what else was liked in the deck can be planned, up to a week after its evening. A shared deck's
  // other matches can also be suggested for the evening itself, until it's cooked or over; the others answer here.
  const decided = deck?.status === 'matched' && selected >= addDays(today, -PICKS_KEPT_DAYS) && dayMeal?.deck_id === deck.id && deck.who_eating.includes(userId!) ? deck : null;
  const others = useOtherPicks(decided);
  const suggestions = useSuggestions(decided);
  const alone = !!decided && isMyDeck(decided, userId);
  const [planning, setPlanning] = useState(false);
  // My own deck, all swiped: its picks are read ahead, to slide in whole rather than behind a spinner.
  // So is a decided deck whose dinner can still change, for its other matches.
  const picksDeck = deck && ((open && !iSwipe && isMyDeck(deck, userId)) || (decided && suggestions.switchable && others.picks.length > 0)) ? deck.id : null;
  useLive<DeckData>(picksDeck ? `deck:${picksDeck}` : null, () => loadDeck(picksDeck!, userId!));

  const gap = { gap: space(5) };
  const upcomingSection = upcoming.length > 0 && (
    <Section label={t('tonight.upcoming')} style={{ marginTop: -space(3) }}>
      <View style={{ gap: space(3) }}>
        {upcoming.map((m) => (
          <Card key={m.id} style={{ padding: 0 }}>
            <Press onPress={() => openRecipe(m.recipe_id)} accessibilityRole="link"
              style={{ flexDirection: 'row', alignItems: 'center', gap: space(4), padding: space(4) }}>
              <DayCell date={m.for_date} meal={m.recipe} size={44} />
              <View style={{ flex: 1 }}>
                <T v="label" color="muted">{dayLabel(m.for_date, weekdayNames)}</T>
                <T v="headline" numberOfLines={2}>{recipeTitle(m.recipe!, locale)}</T>
              </View>
              <Icon name="chevron" size={18} color={c.faint} />
            </Press>
          </Card>
        ))}
      </View>
    </Section>
  );

  // Dark: a plain card (green is for icons there, never a fill), its line muted.
  const groceriesCard = showGroceries && (
    <Card tone={scheme === 'dark' ? undefined : 'sage'} style={{ flexDirection: 'row', alignItems: 'center', gap: space(4), paddingVertical: space(6), paddingHorizontal: space(5) }}>
      <IconTile name="basket" tone="sage" solid />
      <View style={{ flex: 1 }}>
        <T v="headline">{t('tonight.groceries')}</T>
        <T v="callout" color={scheme === 'dark' ? 'muted' : 'sage-strong'}>{groceriesLine() ?? ''}</T>
      </View>
      {canAddGroceries && (
        <Button small variant="sage" onPress={() => setListOpen(true)}>{t('tonight.groceriesAdd')}</Button>
      )}
    </Card>
  );

  // Pushed sideways, both ways: my picks, or a shared deck's matches.
  const openPicks = (path: string) => {
    slideNext(still);
    router.push(path as never);
  };
  const openMatches = () => openPicks(`/deck/${decided!.id}?matches=tonight`);
  const suggested = suggestions.open;
  // One suggestion at a time: the row is back once it is answered.
  const othersCard = others.picks.length > 0 && suggestions.ready && !suggested && (
    <List>
      <ListRow onPress={suggestions.switchable ? openMatches : () => setPlanning(true)} chevron tile="accent" icon="heart"
        title={tn(alone ? 'picks.others' : 'matches.others', others.picks.length)}
        meta={t(!suggestions.switchable ? 'picks.othersHint' : isToday ? 'matches.othersHint' : 'matches.othersHintOther')} />
    </List>
  );

  /** A dish's big photo, opening its recipe; the badge over it. */
  const bigPhoto = (r: MealRecipe, badge: React.ReactNode, height = 250) => (
    <Pressable accessibilityRole="link" accessibilityLabel={recipeTitle(r, locale)} onPress={() => openRecipe(r.id)}
      style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}>
      <RecipePhoto recipe={r} emojiSize={64} style={{ height }} />
      {badge}
    </Pressable>
  );

  let main: React.ReactNode;
  if (trouble) {
    main = <EveningTrouble kind={trouble} onRetry={() => void retry()} />;
  } else if (waiting) {
    main = <EveningLoading />;
  } else if (dayMeal && !open && (isPast || dayMeal.status === 'cooked')) {
    // Eaten (a past evening, or tonight once cooked): what we ate, who ate, and the household's
    // rating, with Rate right in the card. The picture opens the recipe.
    const r = dayMeal.recipe!;
    const mark = markOf(r.id);
    const ate = dayMeal.deck?.who_eating ?? members.map((m) => m.user_id);
    const portions = ate.length + (dayMeal.deck?.extra_eaters?.length ?? 0) + (dayMeal.deck?.guests ?? 0);
    const facts = [r.total_min && t('swipe.minutes', { n: r.total_min }), portions > 0 && tn('calendar.portions', portions)]
      .filter(Boolean).join(' · ');
    const people = ate.map(memberPerson);
    const openRate = (stars?: number) => setRateOpen({ meal: { id: dayMeal.id, recipe_id: r.id, for_date: dayMeal.for_date, recipe: r }, stars });
    main = (
      <View style={gap}>
        <Card flush>
          {bigPhoto(r, isToday && <GlassBadge icon="check">{t('tonight.cookedBadge')}</GlassBadge>, 220)}
          <View style={{ gap: space(4), padding: space(6) }}>
            <T v="title-s">{recipeTitle(r, locale)}</T>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3) }}>
              {people.length > 0 && <AvatarPair people={people} size="sm" />}
              <T v="callout" color="muted">{facts}</T>
            </View>
            {mark?.stars ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3) }}>
                <Stars value={mark.stars} size={20} />
                {mark.favorite && <Tag tone="accent" icon="heart">{t('rating.favorite')}</Tag>}
              </View>
            ) : (
              <Press onPress={() => openRate()} accessibilityLabel={t('rating.rate')} style={{ alignSelf: 'flex-start' }}>
                <Stars value={null} size={20} />
              </Press>
            )}
            {mark?.stars
              ? <Button block variant="inCard" onPress={() => openRate()}>{t('rating.edit')}</Button>
              : <Button block icon="star" onPress={() => openRate()}>{t('rating.rate')}</Button>}
          </View>
        </Card>
        {othersCard}
        {!isPast && upcomingSection}
        {!isPast && groceriesCard}
      </View>
    );
  } else if (isPast) {
    // Nothing logged that evening: a way to add what we ate.
    main = (
      <Card style={{ alignItems: 'center', gap: space(4), padding: space(7) }}>
        <IconTile name="utensils" />
        <T v="title-s" center>{t('calendar.nothing')}</T>
        <T color="muted" center>{t('calendar.nothingHint')}</T>
        <Button block variant="inCard" icon="plus" onPress={() => setPickOpen(true)}>{t('calendar.add')}</Button>
      </Card>
    );
  } else if (dayMeal && !open) {
    // Decided: this evening first, then what's coming, then one groceries card for all.
    const r = dayMeal.recipe!;
    const cooked = dayMeal.status === 'cooked';
    const somethingElse = others.picks.some((x) => pickAction(x.recipe_id, { dinner: r.id, open: suggested, refused: suggestions.refused }) === 'suggest');
    main = (
      <View style={gap}>
        {/* A suggestion comes and goes as an item does; a new dish takes the old one's place. */}
        <Items>
        {[
        suggested && (
          <SuggestionCard key={`suggestion-${suggested.suggestion.id}`} suggestions={{ ...suggestions, open: suggested }}
            onOpenRecipe={openRecipe} onOther={somethingElse ? openMatches : undefined} />
        ),
        <Card key={`dish-${r.id}`} flush>
          {bigPhoto(r, (
            <GlassBadge icon="check">
              {cooked ? t('tonight.cookedBadge') : isToday ? t('tonight.decidedBadge') : t('tonight.decidedOn', { day: eveningName(selected, today) })}
            </GlassBadge>
          ))}
          <View style={{ gap: space(3), padding: space(6) }}>
            <T v="title-s">{recipeTitle(r, locale)}</T>
            {(() => {
              const plate = plateOf(r);
              return <StatPills minutes={r.total_min} difficulty={r.difficulty} kcal={plate?.kcal ?? r.kcal_per_serving} protein={plate?.protein_g ?? r.protein_g_per_serving} />;
            })()}
            <View style={{ marginTop: space(3) }}>
              {/* Tonight, the dinner is to cook now; another evening, it is to read. */}
              {isToday && !cooked
                ? <Button block icon="pot" onPress={() => void cook(dayMeal)}>{t('tonight.startCooking')}</Button>
                : <Button block onPress={() => openRecipe(r.id)}>{t('match.viewRecipe')}</Button>}
            </View>
            {!cooked && (
              // Move or remove (then deal again): a quiet row under the one big action, a hairline above, no containers.
              <View style={{ flexDirection: 'row', marginTop: space(2), paddingTop: space(2), borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line }}>
                {([['calendar', t('tonight.move'), () => setMoveOpen(true)],
                  ['x', t('tonight.remove'), () => void removeMeal(dayMeal)]] as const).map(([icon, label, onPress]) => (
                  <Press key={icon} onPress={onPress} accessibilityRole="button"
                    style={{ flex: 1, height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space(2), borderRadius: radius.md }}>
                    <Icon name={icon} size={18} color={c['ink-2']} />
                    <Text style={{ fontSize: 15, fontWeight: '600', color: c['ink-2'] }}>{label}</Text>
                  </Press>
                ))}
              </View>
            )}
          </View>
        </Card>,
        othersCard && <View key="others">{othersCard}</View>,
        upcomingSection && <View key="upcoming">{upcomingSection}</View>,
        groceriesCard && <View key="groceries">{groceriesCard}</View>,
        ]}
        </Items>
      </View>
    );
  } else if (deck && open && iSwipe) {
    // A deck is running and I still have cards: only "start swiping".
    const starter = deck.started_by !== userId && !myProgress?.swiped_count;
    const others = deck.who_eating.filter((u) => u !== userId);
    main = (
      <Card flush>
        {/* Same cards as this deck's no-match screen, should it come to that. */}
        <JoinArt deckId={deck.id} mood={deck.mood} diet={diet} iris={starter} artRef={joinArt} />
        <View style={{ gap: space(5), padding: space(6) }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(4) }}>
            {starter
              ? <Avatar name={memberName(deck.started_by)} color={memberColor(deck.started_by)} size="lg" />
              : <IconTile name="heart" filled />}
            <View style={{ flex: 1 }}>
              <T v="headline">{starter ? t('tonight.partnerLaunched', { name: memberName(deck.started_by) }) : t('tonight.yourDeck')}</T>
              <T color="muted">{deckSummary ?? ''}</T>
            </View>
          </View>
          {others.map((u) => (
            <PersonProgress key={u} name={memberName(u)} n={progressOf(u)?.swiped_count ?? 0} total={total} />
          ))}
          <Button block disabled={!!opening} onPress={() => openDeck(deck.id, deck.mood)}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3) }}>
              <Icon name="heart" filled size={20} color={c['on-accent']} />
              <Text style={[type.body, { color: c['on-accent'], fontWeight: '600' }]}>
                {myProgress?.swiped_count ? t('tonight.continueDeck') : t('tonight.startSwiping')}
              </Text>
            </View>
          </Button>
        </View>
      </Card>
    );
  } else if (deck && open && isMyDeck(deck, userId)) {
    // My own deck, every card swiped: dinner is to choose among my picks.
    main = (
      <View style={gap}>
        <Card flush>
          <JoinArt deckId={deck.id} mood={deck.mood} diet={diet} artRef={joinArt} />
          <View style={{ gap: space(5), padding: space(6) }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(4) }}>
              <IconTile name="heart" filled />
              <View style={{ flex: 1 }}>
                <T v="headline">{t('picks.ready')}</T>
                <T color="muted">{deckSummary ?? ''}</T>
              </View>
            </View>
            <Button block onPress={() => openPicks(`/deck/${deck.id}`)}>{t('picks.see')}</Button>
          </View>
        </Card>
        <Button block variant="text" icon="reset" onPress={() => void resetDeck(deck.id)}>{t('waiting.reset')}</Button>
      </View>
    );
  } else if (deck && open) {
    // I'm done (or not eating): waiting for the others.
    // Someone's own deck, every card swiped: they are choosing among their picks.
    const choosing = deck.who_eating.length === 1 && !!progressOf(deck.who_eating[0])?.finished_at;
    const waitingFor = deck.who_eating.filter((u) => u !== userId && (choosing || !progressOf(u)?.finished_at));
    const names = listFormat(waitingFor.map(memberName), locale);
    main = (
      <View style={gap}>
        {waitingFor.map((u) => {
          const n = progressOf(u)?.swiped_count ?? 0;
          return (
            <Card key={u} tone="iris" style={{ gap: space(4), padding: space(6) }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(4) }}>
                <Avatar name={memberName(u)} color={memberColor(u)} size="lg" />
                <View style={{ flex: 1 }}>
                  <T v="headline">{choosing ? t('tonight.choosing', { name: memberName(u) }) : n ? t('tonight.swiping', { name: memberName(u) }) : t('tonight.notStarted', { name: memberName(u) })}</T>
                  {/* Not eating with them: nothing of mine is done. */}
                  <T color="iris-strong">{deck.who_eating.includes(userId!) ? t('tonight.justThem', { name: memberName(u) }) : deckSummary ?? ''}</T>
                </View>
              </View>
              {n > 0 && !choosing && <PersonProgress n={n} total={total} />}
            </Card>
          );
        })}
        {waitingFor.length > 0 && !choosing && (
          <Button block variant="iris" icon="bell" disabled={nudged} onPress={() => void nudge(deck.id)}>
            {nudged ? t('waiting.nudged') : t('waiting.nudge', { name: names })}
          </Button>
        )}
        {(data?.yeses.length ?? 0) > 0 && (
          <Section label={t('tonight.yourYes', { n: data!.yeses.length })} style={{ marginTop: -space(3) }}>
            <List>
              {data!.yeses.map((s) => (
                <ListRow key={s.recipe_id} onPress={() => openRecipe(s.recipe_id)}
                  icon={s.recipe ? <RowThumb recipe={s.recipe} /> : undefined}
                  title={s.recipe ? recipeTitle(s.recipe, locale) : ''}
                  trailing={s.verdict === 'must' ? <Tag tone="warning" icon="star">{t('swipe.must')}</Tag> : undefined} />
              ))}
            </List>
          </Section>
        )}
        <Button block variant="text" icon="reset" onPress={() => void resetDeck(deck.id)}>{t('waiting.reset')}</Button>
      </View>
    );
  } else {
    // No deck yet: dealing the deck is the only big action. New cards each
    // evening, to the mood about to be dealt; the best fit in front.
    const ask = forEvening(t('tonight.ask'), t('tonight.askTomorrow'), (d) => t('tonight.askOn', { day: d }));
    const question = deck?.status === 'no_match' ? t(isMyDeck(deck, userId) ? 'noMatch.soloAgain' : 'noMatch.again') : ask;
    main = (
      <View style={gap}>
        <Card style={{ gap: space(5), padding: space(5), borderRadius: radius['2xl'] }}>
          {/* The art panel is capped at 150px: the settings and the button carry the card. */}
          <DealArt seed={selected} mood={settings.mood} diet={diet} height={150} artRef={art} />
          {/* One line: smaller for a long question ("…on Wednesday?"). */}
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} accessibilityRole="header"
            style={{ marginHorizontal: space(2), marginTop: space(2), marginBottom: space(3) - space(5), color: c.ink, fontSize: 20, lineHeight: 24, fontWeight: '700', letterSpacing: -0.4 }}>
            {question}
          </Text>
          <DeckSettingsBar settings={settings} table={table} onOpen={openSettings} inCard />
          <Button block disabled={dealing} onPress={dealFromCard}>{dealing ? t('tonight.dealing') : t('tonight.deal')}</Button>
        </Card>
        {error && !settingsOpen && <Notice>{error}</Notice>}
        {upcomingSection}
        {groceriesCard}
      </View>
    );
  }

  return (
    <>
      <Screen tabs>
        {header}
        <View style={{ marginBottom: space(5) }}>
          <WeekStrip today={today} selected={selected} onSelect={selectDay} onWeek={moveWeek} week={week} dayOf={stripDay} />
        </View>
        <View key={selected}>{main}</View>
      </Screen>
      <DeckSettingsSheet open={settingsOpen} onClose={() => setSettingsOpen(false)} startOn={settingsView}
        title={forEvening(t('tonight.settingsTitle'), t('tonight.settingsTitleTomorrow'), (d) => t('tonight.settingsTitleOn', { day: d }))}
        settings={settings} onApply={pick} table={table} diet={diet} error={error} />
      <WeekSheet open={weekOpen} onClose={() => setWeekOpen(false)} days={weekDays} loading={weekLoading} today={today}
        onToggle={(d, on) => void toggleDay(d, on)} onWeek={turnSheetWeek} onThisWeek={sheetThisWeek}
        onUsual={() => {
          setWeekOpen(false);
          router.push('/us/plan');
        }}
        onCalendar={() => {
          setWeekOpen(false);
          router.push(`/calendar?from=${calendarFrom}`);
        }} />
      {rateOpen?.meal.recipe && (
        <RateSheet open onClose={() => setRateOpen(null)} recipe={rateOpen.meal.recipe} initialStars={rateOpen.stars}
          dateLabel={longDate(rateOpen.meal.for_date)} rating={markOf(rateOpen.meal.recipe_id)} />
      )}
      <PickRecipeSheet open={pickOpen} onClose={() => setPickOpen(false)} onPick={(id) => void logMeal(id)} />
      {dayMeal?.recipe && (
        <DateSheet open={moveOpen} onClose={() => setMoveOpen(false)} title={t('tonight.moveTitle')} subtitle={recipeTitle(dayMeal.recipe, locale)}
          today={today} meals={moveMeals ?? new Map()} busy={moving || !moveMeals}
          action={moveAction} note={moveNote}
          onPick={(d) => void moveMeal(dayMeal, d)} />
      )}
      {groceries && (
        <AddToListSheet open={listOpen} onClose={() => setListOpen(false)} meals={groceries.meals} />
      )}
      <PlanPicksSheet open={planning} onClose={() => setPlanning(false)} picks={others.picks} onPlanned={others.reload}
        title={alone ? undefined : tn('matches.planOthers', others.picks.length)} />
      {loader}
      {opening && <DeckOpening card={opening} />}
    </>
  );
}
