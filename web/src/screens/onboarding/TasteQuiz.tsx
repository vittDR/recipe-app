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
import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { useNavigate } from 'react-router';
import { classifyRow, CLASSIFY_COLUMNS, type ClassifiableRow, type RecipeClassification } from '@logic/classify.ts';
import { fitsDiet, type Diet } from '@logic/deck.ts';
import { dietClassOf } from '@logic/ingredients.ts';
import { rowPlates } from '@logic/plate.ts';
import { ruleProductIds } from '@logic/products.ts';
import { recipeFeatures } from '@logic/preferences.ts';
import { quizFacets, type PairValue, type StarterVerdict } from '@logic/profile.ts';
import {
  FREQUENCY, nextQuizCard, type PairObservation, QUIZ_CARDS, QUIZ_MIN, type QuizCandidate,
} from '@logic/style.ts';
import { Icon } from '../../components/Icon.tsx';
import { QUIZ_FAN } from '../../lib/onboardingArt.ts';
import { RecipeFacts } from '../../components/RecipeBody.tsx';
import { RecipeView } from '../../components/RecipeView.tsx';
import { quizPrior, quizRelevance } from '@logic/quiz.ts';
import { householdDefaults } from '../../lib/deckSettings.ts';
import { myPlate } from '../../lib/portion.ts';
import { Button, Screen, Spinner, imageStyle, recipeEmoji } from '../../components/ui.tsx';
import { useI18n } from '../../i18n/index.tsx';
import { useCatalog, useLive, useSave } from '../../lib/hooks.ts';
import { recipeTitle } from '../../lib/recipeText.ts';
import { missingAppliances, normaliseEquipment } from '@logic/facets.ts';
import { useSetup } from '../../lib/onboarding.ts';
import { useSession } from '../../lib/session.tsx';
import { useGroceryCatalog, useIngredientGroups } from '../../lib/products.ts';
import { Actions, FAV_MS, LEAVE_MS, offFor, SWIPE_UP, SWIPE_X, TAP } from '../deck/Swipe.tsx';
import { ProfileLoader } from './ProfileLoader.tsx';
import { StepBar } from './Step.tsx';
import { must, supabase } from '../../lib/supabase.ts';
import type { Recipe, TasteRule, Verdict } from '../../lib/types.ts';

const TOTAL = QUIZ_CARDS;

type Row = Omit<ClassifiableRow, 'recipe_ingredients' | 'steps'> & Pick<Recipe, 'id' | 'image_path' | 'language' | 'translations' | 'title' | 'tags' | 'steps' | 'kcal_per_serving' | 'protein_g_per_serving'> & {
  recipe_ingredients: (ClassifiableRow['recipe_ingredients'][number] & { product_id: string | null })[];
};
/** A dish the quiz can show: the picker's candidate, and what the card displays. */
type Dish = QuizCandidate & { row: Row; classification: RecipeClassification };
type SignalRow = { recipe_id: string | null; other_recipe_id: string | null; kind: 'starter' | 'pair' | 'style'; value: string };

/** One answer this visit: the deck's verdicts (no "sometimes" any more). */
type Decision = { dish: Dish; value: Verdict };

/** Seeded, so the same answers pick the same next dish. */
function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function TasteQuizScreen({ editing }: { editing?: boolean }) {
  const { t, locale } = useI18n();
  const { userId, household, goals } = useSession();
  const catalog = useCatalog();
  const { data: grocery } = useGroceryCatalog(household!.id);
  const { data: groups } = useIngredientGroups();
  const navigate = useNavigate();
  const save = useSave();
  const setup = useSetup('quiz');
  // In onboarding, "Building your profile" comes before Done.
  const [building, setBuilding] = useState(false);
  const finish = () => (editing ? navigate(-1) : setBuilding(true));

  const { data } = useLive<{ recipes: Row[]; rules: TasteRule[]; signals: SignalRow[] }>(`quiz:${userId}`, async () => {
    const [r, rules, signals] = await Promise.all([
      supabase.from('library_recipes').select(`id, image_path, language, kcal_per_serving, protein_g_per_serving, ${CLASSIFY_COLUMNS.replace('recipe_ingredients(', 'recipe_ingredients(product_id, ')}`),
      supabase.from('taste_rules').select('*').eq('user_id', userId!),
      supabase.from('taste_signals').select('recipe_id, other_recipe_id, kind, value').eq('user_id', userId!).in('kind', ['starter', 'pair', 'style']),
    ]);
    return { recipes: must(r) as unknown as Row[], rules: must(rules) as TasteRule[], signals: must(signals) as SignalRow[] };
  });

  // What onboarding said about the usual weeknight and this person's goal.
  const context = useMemo(() => {
    const d = householdDefaults(household);
    return { maxMinutes: d.maxMinutes, mood: d.mood, filters: d.filters, goal: goals?.goal ?? null };
  }, [household, goals?.goal]);
  const prior = useMemo(() => quizPrior(context), [context]);

  // Dishes the person could actually be offered (diet and never rules), with their plates and features.
  const pool = useMemo(() => {
    if (!data || !catalog) return null;
    const diet = (data.rules.find((x) => x.kind === 'diet')?.value ?? 'everything') as Diet;
    // A rule on a group ("Pork (all)") rules out every item of it.
    const never = new Set(ruleProductIds(data.rules.filter((x) => x.kind === 'never'), groups ?? [],
      (i) => grocery?.index.ofIngredient(i)?.id));
    const dishes: Dish[] = [];
    for (const r of data.recipes) {
      if (!fitsDiet(dietClassOf(r.recipe_ingredients.map((i) => catalog.find(i.name))), diet, r.tags ?? [])) continue;
      if (r.recipe_ingredients.some((i) => !i.optional && i.product_id && never.has(i.product_id))) continue;
      // Not a dish this kitchen can make (no oven, no air fryer…): never dealt, so not asked about.
      if (missingAppliances(normaliseEquipment(r.equipment), household?.equipment).length) continue;
      const classification = classifyRow(r, catalog);
      const plates = rowPlates(r, catalog, classification);
      if (!plates.length) continue;
      dishes.push({
        id: r.id, row: r, classification, plate: plates[0], hasPhoto: !!r.image_path,
        features: recipeFeatures(r.tags ?? [], r.recipe_ingredients, classification), facets: quizFacets(classification),
        relevance: quizRelevance(classification, r, context),
      });
    }
    return dishes;
  }, [data, catalog, groups, grocery, household?.equipment, context]);
  const byId = useMemo(() => new Map((pool ?? []).map((d) => [d.id, d])), [pool]);

  const [seed] = useState(() => Math.floor(Math.random() * 1e9));
  // The intro shows first.
  const [started, setStarted] = useState(false);
  // The card flying out after a choice, as on a deck: where it goes, and where it was let go (a favourite lifts from there).
  const [leaving, setLeaving] = useState<{ id: string; verdict: Verdict; x: number; y: number; r: number; from: { dx: number; dy: number } } | null>(null);
  // A card undo is bringing back, flying in from where it left.
  const [returning, setReturning] = useState<{ id: string; x: number; y: number; r: number } | null>(null);
  const [history, setHistory] = useState<Decision[]>([]);
  // Answer writes, one after another, so an undo lands after the answer it takes back.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const [drag, setDrag] = useState<{ dx: number; dy: number } | null>(null);
  // The card opened into its recipe page.
  const [expanded, setExpanded] = useState(false);
  const start = useRef<{ x: number; y: number } | null>(null);

  // Earlier answers (a retaken quiz builds on them), as this visit leaves them.
  const earlier = useMemo(() => {
    const cards = new Map<string, string>();
    const pairs = new Map<string, { a: string; b: string; value: string }>();
    for (const s of data?.signals ?? []) {
      if (s.kind === 'starter' && s.recipe_id) cards.set(s.recipe_id, s.value);
      if (s.kind === 'pair' && s.recipe_id && s.other_recipe_id) pairs.set(`${s.recipe_id}:${s.other_recipe_id}`, { a: s.recipe_id, b: s.other_recipe_id, value: s.value });
    }
    return { cards, pairs };
  }, [data]);

  /** Every quiz answer so far, earlier ones and this visit's, as the model reads them. */
  const answers = useMemo(() => {
    const cards = new Map([...earlier.cards].map(([id, v]) => [id, v as StarterVerdict]));
    const pairs = new Map([...earlier.pairs].map(([k, p]) => [k, { ...p, value: p.value as PairValue }]));
    for (const d of history) cards.set(d.dish.id, d.value);
    const shown = [...cards].flatMap(([id, v]) => {
      const dish = byId.get(id);
      return dish ? [{ candidate: dish as QuizCandidate, y: FREQUENCY[v] }] : [];
    });
    const pairObs: PairObservation[] = [...pairs.values()].flatMap((p) => {
      const a = byId.get(p.a);
      const b = byId.get(p.b);
      return a && b ? [{ a: a.plate, b: b.plate, choice: p.value }] : [];
    });
    return { cards, pairs, shown, pairObs };
  }, [earlier, history, byId]);

  const cardsDone = history.length;

  // What to ask next: a dish, or nothing left.
  const next = useMemo((): { kind: 'card'; dish: Dish } | null => {
    if (!pool) return null;
    const random = seeded(seed + history.length);
    const options = { prior: prior.prior, featureMean: prior.featureMean };
    if (cardsDone < QUIZ_CARDS) {
      // Dishes not answered before first; on a quiz retaken many times, earlier ones again.
      const thisVisit = new Set(history.map((d) => d.dish.id));
      const fresh = nextQuizCard(pool, answers.shown, answers.pairObs, random, options);
      const again = fresh ?? nextQuizCard(pool.filter((d) => !thisVisit.has(d.id)),
        answers.shown.filter((s) => thisVisit.has(s.candidate.id)), answers.pairObs, random, options);
      if (again) return { kind: 'card', dish: again as Dish };
    }
    return null;
  }, [pool, seed, history, cardsDone, answers, prior]);

  // The last card answered: on to the next step (or back to the profile).
  const ended = !!pool && !next && history.length > 0;
  useEffect(() => {
    if (ended && editing) navigate(-1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ended]);

  // Saves this visit's answers in one go (each was also saved as it was given): what the loader waits for.
  const saveAll = async () => {
    await queue.current;
    if (!history.length) return;
    const { error } = await supabase.from('taste_signals').upsert(
      history.map((d) => ({ user_id: userId, recipe_id: d.dish.id, kind: 'starter', value: d.value })),
      { onConflict: 'user_id,key' },
    );
    if (error) throw error;
  };
  if (building || (ended && !editing)) return <ProfileLoader save={saveAll} onDone={() => navigate('/onboarding/done')} />;

  if (!pool || ended) return <Screen back={editing}><Spinner /></Screen>;

  const write = (run: () => PromiseLike<unknown>) => {
    queue.current = queue.current.then(run, run);
  };
  const decideCard = (dish: Dish, value: Verdict) => {
    setDrag(null);
    setExpanded(false);
    navigator.vibrate?.(10);
    setHistory((h) => [...h, { dish, value }]);
    // In the background: a lost answer only makes the profile a little thinner (the loader saves them all again).
    write(() => save(supabase.from('taste_signals').upsert(
      { user_id: userId, recipe_id: dish.id, kind: 'starter', value },
      { onConflict: 'user_id,key' },
    )));
  };
  if (!next) {
    return (
      <Screen title={t('quiz.doneTitle')} subtitle={t('quiz.doneText')} plain>
        <Button block onClick={finish}>{editing ? t('app.done') : t('app.continue')}</Button>
      </Screen>
    );
  }

  const step = history.length;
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
        <div className="ob-fan" aria-hidden>
          <img className="fan fan--left fan--art" src={QUIZ_FAN[0]} alt="" />
          <img className="fan fan--right fan--art" src={QUIZ_FAN[1]} alt="" />
          <img className="fan fan--mid fan--art" src={QUIZ_FAN[2]} alt="" />
        </div>
        <h1 className="ob__title quiz-intro__title">{t('quiz.introTitle')}</h1>
        <p className="quiz-intro__text">{t('quiz.introText')}</p>
        <div className="spacer spacer--gap" />
        <Button block onClick={() => setStarted(true)}>{t('quiz.start')}</Button>
      </main>
    );
  }

  const card = next.dish;
  // As on a deck: the card is thrown off the way it was sent (a favourite lifts, glows and flies up), then the answer is kept.
  const answer = (verdict: Verdict) => {
    if (leaving) return;
    if (expanded) {
      // From the recipe page: straight to the next card.
      decideCard(card, verdict);
      return;
    }
    setReturning(null);
    setLeaving({ id: card.id, verdict, ...offFor(verdict, drag), from: drag ?? { dx: 0, dy: 0 } });
    setDrag(null);
    window.setTimeout(() => {
      setLeaving(null);
      decideCard(card, verdict);
    }, verdict === 'must' ? FAV_MS : LEAVE_MS);
  };
  // The deck's undo: the last answer comes back, flying in from where it went, and is taken back.
  const undo = () => {
    const last = history.at(-1);
    if (!last || leaving) return;
    setExpanded(false);
    navigator.vibrate?.(8);
    setHistory((h) => h.slice(0, -1));
    setReturning({ id: last.dish.id, ...offFor(last.value, null) });
    const before = earlier.cards.get(last.dish.id);
    write(() => save(before
      ? supabase.from('taste_signals').upsert({ user_id: userId, recipe_id: last.dish.id, kind: 'starter', value: before }, { onConflict: 'user_id,key' })
      : supabase.from('taste_signals').delete().eq('user_id', userId!).eq('kind', 'starter').eq('recipe_id', last.dish.id)));
  };
  const onPointerUp = () => {
    if (!start.current) return;
    start.current = null;
    if (!drag || (Math.abs(drag.dx) < TAP && Math.abs(drag.dy) < TAP)) {
      setDrag(null);
      setExpanded(true);
      return;
    }
    if (drag.dy < -SWIPE_UP && Math.abs(drag.dx) < 60) answer('must');
    else if (drag.dx > SWIPE_X) answer('yes');
    else if (drag.dx < -SWIPE_X) answer('pass');
    else setDrag(null);
  };
  const gone = leaving?.id === card.id ? leaving : null;
  const back = returning?.id === card.id ? returning : null;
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
  const canUndo = history.length > 0 && !leaving;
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
            setReturning(null);
            start.current = { x: e.clientX, y: e.clientY };
            (e.target as Element).setPointerCapture?.(e.pointerId);
          }}
          onPointerMove={(e: ReactPointerEvent) => start.current && setDrag({ dx: e.clientX - start.current.x, dy: e.clientY - start.current.y })}
          onPointerUp={onPointerUp}
          onPointerCancel={() => { start.current = null; setDrag(null); }}
          onAnimationEnd={(e) => {
            if (e.target === e.currentTarget && e.animationName === 'card-return') setReturning(null);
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

function DishFace({ dish, drag }: { dish: Dish; drag?: { dx: number; dy: number } }) {
  const { t, locale } = useI18n();
  const { goals } = useSession();
  // As on a deck card: time, difficulty, and kcal and protein for this person's plate.
  const plate = myPlate(dish.row, goals);
  const yes = drag ? Math.max(0, Math.min(1, drag.dx / SWIPE_X)) : 0;
  const pass = drag ? Math.max(0, Math.min(1, -drag.dx / SWIPE_X)) : 0;
  const must = drag ? Math.max(0, Math.min(1, -drag.dy / SWIPE_UP)) * (Math.abs(drag.dx) < 60 ? 1 : 0) : 0;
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
