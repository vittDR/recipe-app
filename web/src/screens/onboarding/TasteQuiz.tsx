// Taste quiz (docs/taste-profiles.md §4): 26 dishes on the deck's cards and
// buttons (screens/deck/Swipe.tsx): no, yes, a favourite, and undo; the
// same swipes (right yes, left no, up a favourite). After each answer the model
// reads what it now believes (kinds of plate, common tastes), and the next
// dish is the one that best confirms or overturns the beliefs still in doubt
// (logic/style.ts nextQuizCard), starting from earlier answers when the quiz
// is retaken. After
// 20 answers people may stop ("Terminer"). What onboarding said (the usual
// weeknight's time, effort, mood and spice; the person's goal) steers which
// dishes come up (logic/quiz.ts). Tapping a card opens the full recipe page,
// with the buttons below it. In onboarding it ends on "Building your
// profile" (ProfileLoader), then Done; from the profile, back: the style it
// reads, by kind of plate, is shown and corrected on Us > Préférences.
// Answers are taste_signals of kind starter: pass, yes or must (earlier
// "sometimes" answers and pair answers still count).
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { useNavigate } from 'react-router';
import { QUIZ_CARDS, QUIZ_MIN } from '@logic/style.ts';
import { Icon } from '../../components/Icon.tsx';
import { QUIZ_FAN } from '../../lib/onboardingArt.ts';
import { RecipeFacts } from '../../components/RecipeBody.tsx';
import { RecipeView } from '../../components/RecipeView.tsx';
import { myPlate } from '../../lib/portion.ts';
import { Button, Screen, Spinner, imageStyle, recipeEmoji } from '../../components/ui.tsx';
import { useI18n } from '../../i18n/index.tsx';
import { type QuizDish, useTasteQuiz } from '../../lib/quizPool.ts';
import { recipeTitle } from '../../lib/recipeText.ts';
import { useSetup } from '../../lib/onboarding.ts';
import { useSession } from '../../lib/session.tsx';
import { stampOpacity, SWIPE_UP, SWIPE_X, verdictFor } from '../../lib/swipeQueue.ts';
import { Actions, offFor, TAP } from '../deck/Swipe.tsx';
import { ProfileLoader } from './ProfileLoader.tsx';
import { StepBar } from './Step.tsx';
import type { Recipe, Verdict } from '../../lib/types.ts';

const TOTAL = QUIZ_CARDS;

export function TasteQuizScreen({ editing }: { editing?: boolean }) {
  const { t, locale } = useI18n();
  const navigate = useNavigate();
  const setup = useSetup('quiz');
  // In onboarding, "Building your profile" comes before Done.
  const [building, setBuilding] = useState(false);
  const finish = () => (editing ? navigate(-1) : setBuilding(true));
  // The dishes, the next one, this visit's answers and their saves (lib/quizPool.ts, shared with the native app).
  const {
    pool, next, ended, step, started, setStarted, expanded, setExpanded, leaving, returning, landed, answer: send, undo, canUndo, saveAll,
  } = useTasteQuiz({
    onAnswer: () => navigator.vibrate?.(10),
    onUndo: () => navigator.vibrate?.(8),
  });
  const [drag, setDrag] = useState<{ dx: number; dy: number } | null>(null);
  // Where the leaving card goes, and where it was let go (a favourite lifts from there).
  const [leaveAt, setLeaveAt] = useState<{ x: number; y: number; r: number; from: { dx: number; dy: number } } | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);

  // The last card answered: on to the next step (or back to the profile).
  useEffect(() => {
    if (ended && editing) navigate(-1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ended]);

  if (building || (ended && !editing)) return <ProfileLoader save={saveAll} onDone={() => navigate('/onboarding/done')} />;

  if (!pool || ended) return <Screen back={editing}><Spinner /></Screen>;

  if (!next) {
    return (
      <Screen title={t('quiz.doneTitle')} subtitle={t('quiz.doneText')} plain>
        <Button block onClick={finish}>{editing ? t('app.done') : t('app.continue')}</Button>
      </Screen>
    );
  }

  // One line where the deck has its header: where it is in the test, and the way out.
  const header = (
    <div className="quiz-top">
      <span className="quiz-top__count">{t('quiz.progress', { n: Math.min(step + 1, TOTAL), total: TOTAL })}</span>
      <button type="button" className="ob__skip" onClick={finish}>{t(step >= QUIZ_MIN ? 'quiz.finish' : 'ob.skip')}</button>
    </div>
  );

  if (!started && step === 0) {
    return (
      <main className="screen screen--plain ob quiz-intro">
        <StepBar back={editing ? true : setup.back}
          right={!editing ? <button type="button" className="ob__skip" onClick={finish}>{t('ob.skip')}</button> : undefined} />
        <div className="spacer" />
        <div className="ob-fan ob-fan--open" aria-hidden>
          <img className="fan fan--left fan--art" src={QUIZ_FAN[0]} alt="" />
          <img className="fan fan--right fan--art" src={QUIZ_FAN[1]} alt="" />
          <img className="fan fan--mid fan--art" src={QUIZ_FAN[2]} alt="" />
        </div>
        <h1 className="ob__title quiz-intro__title ob-rise">{t('quiz.introTitle')}</h1>
        <p className="quiz-intro__text ob-rise ob-rise--late">{t('quiz.introText')}</p>
        <div className="spacer spacer--gap" />
        <Button block onClick={() => setStarted(true)}>{t('quiz.start')}</Button>
      </main>
    );
  }

  const card = next.dish;
  const answer = (verdict: Verdict) => {
    if (!send(verdict)) return;
    setLeaveAt({ ...offFor(verdict, drag), from: drag ?? { dx: 0, dy: 0 } });
    setDrag(null);
  };
  const onPointerUp = () => {
    if (!start.current) return;
    start.current = null;
    if (!drag || (Math.abs(drag.dx) < TAP && Math.abs(drag.dy) < TAP)) {
      setDrag(null);
      setExpanded(true);
      return;
    }
    const verdict = verdictFor(drag.dx, drag.dy);
    if (verdict) answer(verdict);
    else setDrag(null);
  };
  const gone = leaving?.id === card.id && leaveAt ? { ...leaving, ...leaveAt } : null;
  const back = returning?.id === card.id ? offFor(returning.verdict, null) : null;
  const classes = ['swipe-card'];
  if (drag) classes.push('swipe-card--dragging');
  if (gone) classes.push(gone.verdict === 'must' ? 'swipe-card--fav' : 'swipe-card--leaving');
  if (back) classes.push('swipe-card--return');
  const cardStyle: CSSProperties | undefined = gone
    ? (gone.verdict === 'must'
      ? { '--fx': `${gone.from.dx}px`, '--fy': `${gone.from.dy}px`, '--fr': `${gone.from.dx / 20}deg` } as CSSProperties
      : { transform: `translate(${gone.x}px, ${gone.y}px) rotate(${gone.r}deg)` })
    : drag ? { transform: `translate(${drag.dx}px, ${drag.dy}px) rotate(${drag.dx / 20}deg)` }
      : back ? { '--fx': `${back.x}px`, '--fy': `${back.y}px`, '--fr': `${back.r}deg` } as CSSProperties : undefined;
  // The stamp a card leaves with, even when a button sent it.
  const tilt = gone ? (gone.verdict === 'must' ? { dx: 0, dy: -SWIPE_UP } : { dx: gone.verdict === 'yes' ? SWIPE_X : -SWIPE_X, dy: 0 }) : drag;
  return (
    <main className="screen swipe-screen quiz">
      {header}
      <div className="segments" aria-hidden>
        {Array.from({ length: TOTAL }, (_, k) => <span key={k} className={k < step ? 'segments__on' : undefined} />)}
      </div>
      <div className="deck">
        <article className="swipe-card swipe-card--peek" aria-hidden />
        <article
          key={card.id}
          className={classes.join(' ')}
          style={cardStyle}
          onPointerDown={(e: ReactPointerEvent) => {
            if (leaving) return;
            landed();
            start.current = { x: e.clientX, y: e.clientY };
            (e.target as Element).setPointerCapture?.(e.pointerId);
          }}
          onPointerMove={(e: ReactPointerEvent) => start.current && setDrag({ dx: e.clientX - start.current.x, dy: e.clientY - start.current.y })}
          onPointerUp={onPointerUp}
          onPointerCancel={() => { start.current = null; setDrag(null); }}
          onAnimationEnd={(e) => {
            if (e.target === e.currentTarget && e.animationName === 'card-return') landed();
          }}
        >
          <DishFace dish={card} drag={tilt ?? undefined} />
          {gone?.verdict === 'must' && <span className="swipe-card__shimmer" aria-hidden />}
        </article>
      </div>
      <Actions onDecide={answer} onUndo={undo} canUndo={canUndo} />
      {expanded && (
        <div className="expanded" role="dialog" aria-modal="true" aria-label={recipeTitle(card.row, locale)}>
          <div className="expanded__scroll">
            {/* The same recipe page as from the Recipes tab. */}
            <RecipeView id={card.id} preview={card.row}
              leading={(
                <button type="button" className="icon-btn icon-btn--glass recipe-photo__left" aria-label={t('swipe.collapse')} onClick={() => setExpanded(false)}>
                  <Icon name="caret" />
                </button>
              )} />
          </div>
          <div className="expanded__actions"><Actions onDecide={answer} onUndo={undo} canUndo={canUndo} /></div>
        </div>
      )}
    </main>
  );
}

function DishFace({ dish, drag }: { dish: QuizDish; drag?: { dx: number; dy: number } }) {
  const { t, locale } = useI18n();
  const { goals } = useSession();
  // As on a deck card: time, difficulty, and kcal and protein for this person's plate.
  const plate = myPlate(dish.row, goals);
  const { yes, pass, must } = stampOpacity(drag);
  return (
    <>
      <div className="swipe-card__photo" style={imageStyle(dish.row.image_path)}>
        {!imageStyle(dish.row.image_path) && <span aria-hidden>{recipeEmoji(dish.row.title, dish.row.tags ?? [])}</span>}
      </div>
      <div className="swipe-card__body">
        <h3 className="t-title-s m-0">{recipeTitle(dish.row, locale)}</h3>
        <RecipeFacts recipe={dish.row as unknown as Recipe} plate={plate} />
      </div>
      <span className="swipe-card__stamp swipe-card__stamp--yes" style={{ opacity: yes }}>{t('swipe.yes')}</span>
      <span className="swipe-card__stamp swipe-card__stamp--pass" style={{ opacity: pass }}>{t('swipe.pass')}</span>
      <span className="swipe-card__stamp swipe-card__stamp--must" style={{ opacity: must }}>{t('swipe.must')}</span>
    </>
  );
}
