// Ce soir (the native app's features/tonight/TonightScreen.tsx is the
// reference): one evening at a time, tonight by default, another from the week
// strip or the calendar (?date=). The logic is shared (lib/tonight.ts); this
// screen draws it.
import { useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { AddToListSheet } from '../components/AddToListSheet.tsx';
import { DeckSettingsBar, DeckSettingsSheet } from '../components/DeckSettings.tsx';
import { DateSheet, DayCell, StatPills, useWeekdayNames } from '../components/Choice.tsx';
import { Icon } from '../components/Icon.tsx';
import { PickRecipeSheet } from '../components/PickRecipeSheet.tsx';
import { RateSheet, Stars } from '../components/Rating.tsx';
import { WeekSheet, WeekStrip } from '../components/WeekStrip.tsx';
import {
  Avatar, AvatarPair, Button, confirmSheet, ListRow, ProgressBar, RecipeThumb, Screen, Section, Spinner, Tag, TabHeader, imageStyle, recipeEmoji, thumbUrl,
} from '../components/ui.tsx';
import { useI18n } from '../i18n/index.tsx';
import { pickDeckArt } from '../lib/deckArt.ts';
import { fanPoses, freshlyDealt, useDealCopy, useDealPace, type FanPose } from '../lib/dealLoader.ts';
import { eveningPath } from '../lib/plan.ts';
import { recipeTitle } from '../lib/recipeText.ts';
import { useSession } from '../lib/session.tsx';
import { useTonight } from '../lib/tonight.ts';
import { preloadPhoto, useReducedMotion } from '../lib/dealWeb.ts';
import { DealLoader } from './deck/DealLoader.tsx';

export function TonightScreen() {
  const { t, tn, locale } = useI18n();
  const { userId, partners, members, memberName, memberColor } = useSession();
  const navigate = useNavigate();
  const shared = partners.length > 0;
  const weekdayNames = useWeekdayNames();
  // Deal the deck: a deck shuffles while deal-deck works, then turns into the first Swipe card.
  const pace = useDealPace(preloadPhoto, useReducedMotion());

  // Any evening, from the strip or the calendar (/?date=; links from before read /?day=).
  const [params, setParams] = useSearchParams();
  const {
    coming, weekday, today, selected, week, isToday, isPast, titleOf, eveningName, selectDay, moveWeek, backToTonight, longDate, dayLabel, forEvening,
    diet, data, loading, dayLoading, deck, open, dayMeal, upcoming, myProgress, iSwipe, total, deckSummary, progressOf, markOf, plateOf,
    stripDay, weekDays, weekLoading, turnSheetWeek, sheetThisWeek, calendarFrom, groceriesLine, showGroceries, canAddGroceries, groceries,
    table, settings, pick, settingsOpen, setSettingsOpen, settingsView, openSettings, dealing, error, deal,
    listOpen, setListOpen, weekOpen, setWeekOpen, rateOpen, setRateOpen, pickOpen, setPickOpen, moveOpen, setMoveOpen, moving, moveMeals,
    moveAction, moveNote, toggleDay, logMeal, changeMeal, removeMeal, moveMeal, nudge, nudged, resetDeck, cook,
  } = useTonight(params.get('date') ?? params.get('day'), {
    // A deck just dealt opens without the screen transition: the loader's reveal carries on into it.
    navigate: (path) => navigate(path, freshlyDealt(/^\/deck\/([^/?]+)/.exec(path)?.[1]) ? { viewTransition: false } : undefined),
    dealt: pace.settle,
    // No screen transition: only the day and its card change (a short fade, .tonight__day).
    setDate: (date) => setParams(date ? { date } : {}, { replace: true, viewTransition: false }),
    confirm: confirmSheet,
    thumbUrl,
    debug: import.meta.env.DEV,
  });

  const header = (
    <TabHeader overline={longDate(selected)} title={titleOf(selected)}
      right={(
        <span className="tab-header__actions">
          {/* The calendar button; on another evening than tonight it extends into "Today". */}
          <span className={`day-switch${isToday ? '' : ' day-switch--away'}`}>
            <button type="button" className="day-switch__cal" aria-label={t('week.open')} onClick={() => setWeekOpen(true)}>
              <Icon name="calendar" size={20} />
            </button>
            <span className="day-switch__more" aria-hidden={isToday}>
              <span className="day-switch__inner">
                <span className="day-switch__rule" />
                <button type="button" className="day-switch__today" tabIndex={isToday ? -1 : undefined} onClick={backToTonight}>
                  <Icon name="undo" size={16} strokeWidth={2.4} /> {t('calendar.today')}
                </button>
              </span>
            </span>
          </span>
        </span>
      )} />
  );

  const dealLines = useDealCopy({ tonight: isToday, tomorrow: selected === coming[1], weekday: weekday(selected) },
    settings.members.length + settings.eaters.length + settings.guests);
  // The loader opens over Ce soir; the deal card's fan, measured at the tap, gathers into its deck.
  const art = useRef<HTMLDivElement>(null);
  const [dealFrom, setDealFrom] = useState<FanPose[] | null>(null);
  const dealFromCard = () => {
    const r = art.current?.getBoundingClientRect();
    setDealFrom(r ? fanPoses({ x: r.left, y: r.top, width: r.width, height: r.height }) : null);
    void deal();
  };
  // Up while dealing (and handing over to the deck); when the deal fails, it fades out over Ce soir.
  const loaderUp = dealing || pace.holding;
  const [loaderShown, setLoaderShown] = useState(false);
  if (loaderUp && !loaderShown) setLoaderShown(true);
  const dealPeople = [userId!, ...partners.map((p) => p.user_id)].filter((id) => settings.members.includes(id))
    .map((id) => ({ id, name: memberName(id), color: memberColor(id) }));
  const loader = loaderShown && (
    <DealLoader title={titleOf(selected)} people={dealPeople} lines={dealLines} onBegin={pace.begin} from={dealFrom} stopAt={pace.stopAt}
      // Never dealt a deck yet (lastDeck: their own last one): their first.
      firstDeck={!data?.lastDeck}
      leaving={!loaderUp} onLeft={() => {
        setLoaderShown(false);
        setDealFrom(null);
      }} />
  );
  if ((loading && !data) || !diet) return <Screen>{header}<Spinner /></Screen>;

  const strip = <WeekStrip today={today} selected={selected} onSelect={selectDay} onWeek={moveWeek} days={week.map(stripDay)} />;


  const upcomingSection = upcoming.length > 0 && (
    <Section label={t('tonight.upcoming')}>
      <div className="stack stack--sm">
        {upcoming.map((m) => (
          <Link key={m.id} to={`/recipes/${m.recipe_id}`} className="card meal-row">
            <DayCell date={m.for_date} meal={m.recipe} size={44} />
            <span className="grow">
              <span className="t-label muted d-block">{dayLabel(m.for_date, weekdayNames)}</span>
              <span className="headline d-block">{recipeTitle(m.recipe!, locale)}</span>
            </span>
            <span className="chevron"><Icon name="chevron" size={18} /></span>
          </Link>
        ))}
      </div>
    </Section>
  );

  const groceriesCard = showGroceries && (
    <section className="card card--sage groceries-card">
      <span className="icon-tile icon-tile--sage icon-tile--white"><Icon name="basket" size={20} /></span>
      <span className="grow">
        <span className="card__title d-block">{t('tonight.groceries')}</span>
        <span className="t-callout text-sage d-block">{groceriesLine()}</span>
      </span>
      {canAddGroceries && (
        <Button small variant="sage" onClick={() => setListOpen(true)}>{t('tonight.groceriesAdd')}</Button>
      )}
    </section>
  );

  let main: React.ReactNode;
  if (dayLoading) {
    main = <Spinner />;
  } else if (dayMeal && !open && (isPast || dayMeal.status === 'cooked')) {
    // Eaten (a past evening, or tonight once cooked): what we ate, who ate, and the household's
    // rating, with Rate right in the card. The picture opens the recipe.
    const r = dayMeal.recipe!;
    const mark = markOf(r.id);
    const ate = dayMeal.deck?.who_eating ?? members.map((m) => m.user_id);
    const portions = ate.length + (dayMeal.deck?.extra_eaters?.length ?? 0) + (dayMeal.deck?.guests ?? 0);
    const facts = [r.total_min && t('swipe.minutes', { n: r.total_min }), portions > 0 && tn('calendar.portions', portions)]
      .filter(Boolean).join(' · ');
    const eaters = ate.map((id) => ({ id, name: memberName(id), color: memberColor(id) }));
    const openRate = () => setRateOpen({ meal: { id: dayMeal.id, recipe_id: r.id, for_date: dayMeal.for_date, recipe: r } });
    main = (
      <>
      <article className="card past-day">
        <Link to={`/recipes/${r.id}`} className="past-day__photo" style={imageStyle(r.image_path)} aria-label={recipeTitle(r, locale)}>
          {!imageStyle(r.image_path) && <span aria-hidden>{recipeEmoji(r.title, r.tags)}</span>}
          {isToday && <span className="glass-badge"><Icon name="check" size={16} strokeWidth={2.4} />{t('tonight.cookedBadge')}</span>}
        </Link>
        <div className="past-day__body">
          <h2 className="t-title-s m-0">{recipeTitle(r, locale)}</h2>
          <span className="past-day__facts muted">
            {eaters.length > 0 && <AvatarPair people={eaters} />}
            {facts}
          </span>
          {mark?.stars ? (
            <span className="past-day__rating">
              <Stars value={mark.stars} size={20} />
              {mark.favorite && <Tag tone="accent"><Icon name="heart" filled size={12} /> {t('rating.favorite')}</Tag>}
            </span>
          ) : (
            <button type="button" className="past-day__rating past-day__rating--empty" aria-label={t('rating.rate')} onClick={openRate}>
              <Stars value={null} size={20} />
            </button>
          )}
          {mark?.stars
            ? <Button block variant="secondary" onClick={openRate}>{t('rating.edit')}</Button>
            : <Button block onClick={openRate}><Icon name="star" size={20} /> {t('rating.rate')}</Button>}
        </div>
      </article>
      {!isPast && upcomingSection}
      {!isPast && groceriesCard}
      </>
    );
  } else if (isPast) {
    // Nothing logged that evening (not designed yet): a way to add what we ate.
    main = (
      <section className="card past-day past-day--empty">
        <span className="icon-tile"><Icon name="utensils" size={20} /></span>
        <h2 className="t-title-s m-0">{t('calendar.nothing')}</h2>
        <p className="muted m-0">{t('calendar.nothingHint')}</p>
        <Button block variant="secondary" onClick={() => setPickOpen(true)}><Icon name="plus" size={20} /> {t('calendar.add')}</Button>
      </section>
    );
  } else if (dayMeal && !open) {
    // Decided: this evening first, then what's coming, then one groceries card for all.
    const r = dayMeal.recipe!;
    const cooked = dayMeal.status === 'cooked';
    main = (
      <>
        <article className="card card--flush decided">
          <Link to={`/recipes/${r.id}`} className="decided__photo" style={imageStyle(r.image_path)}>
            {!imageStyle(r.image_path) && <span aria-hidden>{recipeEmoji(r.title, r.tags)}</span>}
            <span className="glass-badge"><Icon name="check" size={16} strokeWidth={2.4} />
              {cooked ? t('tonight.cookedBadge')
                : isToday ? t('tonight.decidedBadge') : t('tonight.decidedOn', { day: eveningName(selected, today) })}</span>
          </Link>
          <div className="decided__body">
            <h2 className="t-title-s m-0">{recipeTitle(r, locale)}</h2>
            {(() => {
              const plate = plateOf(r);
              return <StatPills minutes={r.total_min} difficulty={r.difficulty} kcal={plate?.kcal ?? r.kcal_per_serving} protein={plate?.protein_g ?? r.protein_g_per_serving} />;
            })()}
            {/* Tonight, the dinner is to cook now; another evening, it is to read. */}
            {isToday && !cooked
              ? <Button block onClick={() => void cook(dayMeal)}><Icon name="pot" /> {t('tonight.startCooking')}</Button>
              : <Button block onClick={() => navigate(`/recipes/${r.id}`)}>{t('match.viewRecipe')}</Button>}
            {!cooked && (
              // Change, move or remove: a quiet row under the one big action.
              <div className="decided__actions">
                <button type="button" className="decided__action" onClick={() => void changeMeal(dayMeal)}>
                  <Icon name="swap" size={18} /> {t('tonight.change')}
                </button>
                <button type="button" className="decided__action" onClick={() => setMoveOpen(true)}>
                  <Icon name="calendar" size={18} /> {t('tonight.move')}
                </button>
                <button type="button" className="decided__action" onClick={() => void removeMeal(dayMeal)}>
                  <Icon name="x" size={18} /> {t('tonight.remove')}
                </button>
              </div>
            )}
          </div>
        </article>
        {upcomingSection}
        {groceriesCard}
      </>
    );
  } else if (deck && open && iSwipe) {
    // A deck is running and I still have cards: only "start swiping".
    const starter = deck.started_by !== userId && !myProgress?.swiped_count;
    const others = deck.who_eating.filter((u) => u !== userId);
    // Same cards as this deck's no-match screen, should it come to that.
    const [front, back] = pickDeckArt(deck.id, 2, deck.mood, diet ?? undefined);
    main = (
      <article className="card card--flush join-card">
        <div className={`join-card__art${starter ? ' join-card__art--iris' : ''}`} aria-hidden>
          <img className="fan fan--left fan--art" src={back} alt="" />
          <img className="fan fan--mid fan--art" src={front} alt="" />
        </div>
        <div className="join-card__body">
          <div className="row">
            {starter
              ? <Avatar name={memberName(deck.started_by)} color={memberColor(deck.started_by)} size="lg" />
              : <span className="icon-tile"><Icon name="heart" filled size={18} /></span>}
            <span className="grow">
              <span className="card__title d-block">{starter ? t('tonight.partnerLaunched', { name: memberName(deck.started_by) }) : t('tonight.yourDeck')}</span>
              <span className="muted d-block">{deckSummary}</span>
            </span>
          </div>
          {others.map((u) => {
            const n = progressOf(u)?.swiped_count ?? 0;
            return (
              <div key={u} className="person-progress">
                <span className="t-label text-iris">{memberName(u)}</span>
                <ProgressBar value={n} max={total} />
                <span className="t-callout tabular">{n} / {total}</span>
              </div>
            );
          })}
          <Button block onClick={() => navigate(`/deck/${deck.id}`)}>
            <Icon name="heart" filled size={20} /> {myProgress?.swiped_count ? t('tonight.continueDeck') : t('tonight.startSwiping')}
          </Button>
        </div>
      </article>
    );
  } else if (deck && open) {
    // I'm done (or not eating): waiting for the others.
    const waitingFor = deck.who_eating.filter((u) => u !== userId && !progressOf(u)?.finished_at);
    const names = waitingFor.map(memberName).join(', ');
    main = (
      <>
        {waitingFor.map((u) => {
          const n = progressOf(u)?.swiped_count ?? 0;
          return (
            <section key={u} className="card card--iris waiting-card">
              <div className="row">
                <Avatar name={memberName(u)} color={memberColor(u)} size="lg" />
                <span className="grow">
                  <span className="card__title d-block">{n ? t('tonight.swiping', { name: memberName(u) }) : t('tonight.notStarted', { name: memberName(u) })}</span>
                  <span className="text-iris d-block">{t('tonight.justThem', { name: memberName(u) })}</span>
                </span>
              </div>
              {n > 0 && (
                <div className="person-progress">
                  <ProgressBar value={n} max={total} />
                  <span className="t-callout tabular text-iris">{n} / {total}</span>
                </div>
              )}
            </section>
          );
        })}
        {waitingFor.length > 0 && (
          <Button block variant="iris" disabled={nudged} onClick={() => void nudge(deck.id)}>
            <Icon name="bell" /> {nudged ? t('waiting.nudged') : t('waiting.nudge', { name: names })}
          </Button>
        )}
        {(data?.yeses.length ?? 0) > 0 && (
          <Section label={t('tonight.yourYes', { n: data!.yeses.length })}>
            <div className="list">
              {data!.yeses.map((s) => (
                <ListRow key={s.recipe_id} to={`/recipes/${s.recipe_id}`} chevron={false}
                  icon={s.recipe && <span className="row-thumb"><RecipeThumb recipe={s.recipe} /></span>}
                  title={s.recipe ? recipeTitle(s.recipe, locale) : ''}
                  trailing={s.verdict === 'must' && <Tag tone="warning"><Icon name="star" filled size={12} /> {t('swipe.must')}</Tag>} />
              ))}
            </div>
          </Section>
        )}
        <Button block variant="text" onClick={() => void resetDeck(deck.id)}>
          <Icon name="reset" size={18} /> {t('waiting.reset')}
        </Button>
      </>
    );
  } else {
    // No deck yet: dealing the deck is the only big action. New cards each
    // evening, to the mood about to be dealt; the best fit in front. The art
    // takes what height is left, so the button sits above the tab bar.
    const [mid, left, right] = pickDeckArt(selected, 3, settings.mood, diet ?? undefined);
    const ask = forEvening(t('tonight.ask'), t('tonight.askTomorrow'), (d) => t('tonight.askOn', { day: d }));
    main = (
      <>
        <section className="card deal-card">
          <div ref={art} className="deal-hero" aria-hidden>
            <div className="deal-hero__art">
              <img className="fan fan--left fan--art" src={left} alt="" />
              <img className="fan fan--right fan--art" src={right} alt="" />
              <img className="fan fan--mid fan--art" src={mid} alt="" />
            </div>
          </div>
          {(() => {
            const question = deck?.status === 'no_match' ? t('noMatch.again') : ask;
            return <h2 className="deal-hero__title" style={{ '--title-len': question.length } as React.CSSProperties}>{question}</h2>;
          })()}
          <DeckSettingsBar settings={settings} table={table} onOpen={openSettings} />
          <Button block className="deal-hero__btn" disabled={dealing} onClick={dealFromCard}>
            {dealing ? t('tonight.dealing') : t('tonight.deal')}
          </Button>
        </section>
        {error && !settingsOpen && <p className="notice">{error}</p>}
        {!shared && (
          <div className="list">
            <ListRow to="/us/invite" tile="accent" icon={<Icon name="people" size={18} />} title={t('tonight.noPartner')} />
          </div>
        )}
        {upcomingSection}
        {groceriesCard}
      </>
    );
  }

  return (
    <Screen>
      <div className={`tonight${isToday ? '' : ' tonight--away'}${loaderShown ? ' tonight--dealing' : ''}`}>
        {header}
        {strip}
        <div key={selected} className="tonight__day">{main}</div>
      </div>
      <DeckSettingsSheet open={settingsOpen} onClose={() => setSettingsOpen(false)} startOn={settingsView}
        title={forEvening(t('tonight.settingsTitle'), t('tonight.settingsTitleTomorrow'), (d) => t('tonight.settingsTitleOn', { day: d }))}
        settings={settings} onApply={pick} table={table} diet={diet} error={error} />
      <WeekSheet open={weekOpen} onClose={() => setWeekOpen(false)} days={weekDays} loading={weekLoading} today={today} selected={calendarFrom}
        onToggle={(d, c) => void toggleDay(d, c)} onWeek={turnSheetWeek} onThisWeek={sheetThisWeek} back={eveningPath(selected, today)} />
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
      {loader}
    </Screen>
  );
}
