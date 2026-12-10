// Taste quiz (docs/taste-profiles.md §4; the web app's TasteQuiz.tsx): 26
// dishes on the deck's cards and buttons (features/tonight/Swipe.tsx): no,
// yes, a favourite, and undo; the same swipes.
// After each answer the model reads what it now believes, and the next dish is
// the one that best confirms or overturns the beliefs still in doubt
// (logic/style.ts nextQuizCard), starting from earlier answers when the quiz
// is retaken. After 20 answers people may stop ("Terminer"). What onboarding
// said (the usual weeknight, the person's goal) steers which dishes come up
// (logic/quiz.ts). Tapping a card opens the full recipe page, with the buttons
// below it. Answers are taste_signals of kind starter: pass, yes or must
// (earlier "sometimes" answers still count). In onboarding it ends on
// "Building your profile" (ProfileLoader), then Done; from Us (`editing`) it
// goes back.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Modal, View, useWindowDimensions } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { Easing, FadeInDown, useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { classifyRow, CLASSIFY_COLUMNS, type ClassifiableRow, type RecipeClassification } from '@logic/classify.ts';
import { fitsDiet, type Diet } from '@logic/deck.ts';
import { missingAppliances, normaliseEquipment } from '@logic/facets.ts';
import { dietClassOf } from '@logic/ingredients.ts';
import { rowPlates } from '@logic/plate.ts';
import { recipeFeatures } from '@logic/preferences.ts';
import { ruleProductIds } from '@logic/products.ts';
import { quizFacets, type PairValue, type StarterVerdict } from '@logic/profile.ts';
import { quizPrior, quizRelevance } from '@logic/quiz.ts';
import {
  FREQUENCY, nextQuizCard, type PairObservation, QUIZ_CARDS, QUIZ_MIN, type QuizCandidate,
} from '@logic/style.ts';
import { useCatalog, useLive, useSave } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { must, supabase } from '@platform/supabase';
import { householdDefaults } from '@web/lib/deckSettings.ts';
import { QUIZ_FAN } from '@web/lib/onboardingArt.ts';
import { myPlate } from '@web/lib/portion.ts';
import { useGroceryCatalog, useIngredientGroups } from '@web/lib/products.ts';
import { recipeTitle } from '@web/lib/recipeText.ts';
import type { Recipe, TasteRule, Verdict } from '@web/lib/types.ts';
import { Button, Icon, Press, RecipePhoto, Screen, Spinner, T } from '@/components/ui.tsx';
import { RecipeFacts } from '@/features/recipes/RecipeBody.tsx';
import { RecipeView } from '@/features/recipes/RecipeView.tsx';
import { ACTIONS_H, Actions, FAV_MS, LEAVE_MS, offFor, Stamps, SWIPE_UP, SWIPE_X } from '@/features/tonight/Swipe.tsx';
import { radius, space, useTheme } from '@/theme/index.tsx';
import { FAN_OPEN_MS, Fan } from './Fan.tsx';
import { ProfileLoader } from './ProfileLoader.tsx';
import { useSetup } from './setup.ts';
import { SkipButton, StepBar, StepFooter } from './Step.tsx';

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
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { userId, household, goals } = useSession();
  const catalog = useCatalog();
  const { data: grocery } = useGroceryCatalog(household!.id);
  const { data: groups } = useIngredientGroups();
  const router = useRouter();
  const save = useSave();
  const setup = useSetup('quiz');
  // In onboarding, "Building your profile" comes before Done.
  const [building, setBuilding] = useState(false);
  const finish = () => (editing ? router.back() : setBuilding(true));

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
  // The card flying out after a choice, as on a deck.
  const [leaving, setLeaving] = useState<{ id: string; verdict: Verdict } | null>(null);
  // A card undo is bringing back, flying in from where it left.
  const [returning, setReturning] = useState<{ id: string; x: number; y: number } | null>(null);
  const [history, setHistory] = useState<Decision[]>([]);
  // Answer writes, one after another, so an undo lands after the answer it takes back.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const { width, height } = useWindowDimensions();
  // The card opened into its recipe page.
  const [expanded, setExpanded] = useState(false);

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
    if (ended && editing) router.back();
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
  if (building || (ended && !editing)) return <ProfileLoader save={saveAll} onDone={() => router.replace('/onboarding/done')} />;

  if (!pool || ended) return <Screen back={editing ? '/us' : undefined}><Spinner /></Screen>;

  const write = (run: () => PromiseLike<unknown>) => {
    queue.current = queue.current.then(run, run);
  };
  const decideCard = (dish: Dish, value: Verdict) => {
    setExpanded(false);
    void Haptics.selectionAsync().catch(() => undefined);
    setHistory((h) => [...h, { dish, value }]);
    // In the background: a lost answer only makes the profile a little thinner (the loader saves them all again).
    write(() => save(supabase.from('taste_signals').upsert(
      { user_id: userId, recipe_id: dish.id, kind: 'starter', value },
      { onConflict: 'user_id,key' },
    )));
  };
  if (!next) {
    return (
      <Screen title={t('quiz.doneTitle')} subtitle={t('quiz.doneText')}
        footer={<Button block onPress={finish}>{editing ? t('app.done') : t('app.continue')}</Button>}>
        <View />
      </Screen>
    );
  }

  const step = history.length;

  if (!started && step === 0) {
    return (
      <View style={{ flex: 1, backgroundColor: c.paper, paddingTop: insets.top + space(4) }}>
        <View style={{ flex: 1, paddingHorizontal: space(7) }}>
          <StepBar back={editing ? true : setup.back} right={!editing ? <SkipButton onPress={finish} /> : undefined} />
          <Fan art={QUIZ_FAN} open />
          <Animated.View entering={FadeInDown.delay(FAN_OPEN_MS - 120).duration(480)}>
            <T v="title-m" center accessibilityRole="header">{t('quiz.introTitle')}</T>
          </Animated.View>
          <Animated.View entering={FadeInDown.delay(FAN_OPEN_MS + 40).duration(480)}>
            <T color="ink-2" center style={{ marginTop: space(3) }}>{t('quiz.introText')}</T>
          </Animated.View>
        </View>
        <StepFooter><Button block onPress={() => setStarted(true)}>{t('quiz.start')}</Button></StepFooter>
      </View>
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
    setLeaving({ id: card.id, verdict });
    setTimeout(() => {
      setLeaving(null);
      decideCard(card, verdict);
    }, verdict === 'must' ? FAV_MS : LEAVE_MS);
  };
  // The deck's undo: the last answer comes back, flying in from where it went, and is taken back.
  const undo = () => {
    const last = history.at(-1);
    if (!last || leaving) return;
    setExpanded(false);
    void Haptics.selectionAsync().catch(() => undefined);
    setHistory((h) => h.slice(0, -1));
    setReturning({ id: last.dish.id, ...offFor(last.value, width, height) });
    const before = earlier.cards.get(last.dish.id);
    write(() => save(before
      ? supabase.from('taste_signals').upsert({ user_id: userId, recipe_id: last.dish.id, kind: 'starter', value: before }, { onConflict: 'user_id,key' })
      : supabase.from('taste_signals').delete().eq('user_id', userId!).eq('kind', 'starter').eq('recipe_id', last.dish.id)));
  };
  const canUndo = history.length > 0 && !leaving;

  return (
    <View style={{ flex: 1, backgroundColor: c.paper, paddingTop: insets.top + space(4), paddingHorizontal: space(7), paddingBottom: insets.bottom + space(5), gap: space(4) }}>
      {/* One line where the deck has its header: where it is in the test, and the way out. */}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <T v="callout" color="muted" weight="600">{t('quiz.progress', { n: Math.min(step + 1, TOTAL), total: TOTAL })}</T>
        <SkipButton onPress={finish} label={t(step >= QUIZ_MIN ? 'quiz.finish' : 'ob.skip')} />
      </View>
      <View accessible={false} style={{ flexDirection: 'row', gap: 3 }}>
        {Array.from({ length: TOTAL }, (_, k) => (
          <View key={k} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: k < step ? c.accent : c.line }} />
        ))}
      </View>
      <View style={{ flex: 1, minHeight: 300 }}>
        {/* The next one, peeking behind. */}
        <View accessible={false} style={{ position: 'absolute', top: 10, left: space(3), right: space(3), bottom: -6, borderRadius: radius['2xl'], backgroundColor: c.stack }} />
        <QuizCard key={card.id} dish={card} leaving={leaving?.id === card.id ? leaving.verdict : null}
          returnFrom={returning?.id === card.id ? returning : null} onAnswer={answer} onOpen={() => setExpanded(true)} />
      </View>
      <View style={{ paddingVertical: space(2) }}>
        <Actions onDecide={answer} onUndo={undo} canUndo={canUndo} />
      </View>

      <Modal visible={expanded} animationType="slide" onRequestClose={() => setExpanded(false)} statusBarTranslucent navigationBarTranslucent>
        <View style={{ flex: 1, backgroundColor: c.paper }} accessibilityLabel={recipeTitle(card.row, locale)}>
          {/* The same recipe page as from the Recipes tab. */}
          <RecipeView id={card.id} preview={card.row} bottomInset={ACTIONS_H}
            leading={(
              <Press onPress={() => setExpanded(false)} accessibilityLabel={t('swipe.collapse')}
                style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: c.glass, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="caret" color={c.ink} />
              </Press>
            )} />
          <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, paddingTop: space(8), paddingBottom: insets.bottom + space(8), paddingHorizontal: space(5), backgroundColor: c.paper }}>
            <Actions onDecide={answer} onUndo={undo} canUndo={canUndo} />
          </View>
        </View>
      </Modal>
    </View>
  );
}

/**
 * The card on top, moving as a deck card does: it follows the finger (right
 * yes, left no, up a favourite; a tap opens the recipe), is thrown off the
 * way it went (a favourite lifts, glows gold and flies up), and flies back
 * in from where it went on undo.
 */
function QuizCard({ dish, leaving, returnFrom, onAnswer, onOpen }: {
  dish: Dish;
  /** The verdict it's leaving with. */
  leaving: Verdict | null;
  /** Undo brought it back: it flies in from here. */
  returnFrom: { x: number; y: number } | null;
  onAnswer: (v: Verdict) => void;
  onOpen: () => void;
}) {
  const { locale } = useI18n();
  const { c, shadow } = useTheme();
  const { goals } = useSession();
  const { width, height } = useWindowDimensions();
  const x = useSharedValue(returnFrom?.x ?? 0);
  const y = useSharedValue(returnFrom?.y ?? 0);
  // 1 while it can tilt with the drag; a favourite straightens as it lifts.
  const tilt = useSharedValue(1);
  const lift = useSharedValue(1);
  // As on a deck card: time, difficulty, and kcal and protein for this person's plate.
  const plate = myPlate(dish.row, goals);

  useEffect(() => {
    if (!returnFrom) return;
    x.set(withSpring(0, { damping: 14, stiffness: 140 }));
    y.set(withSpring(0, { damping: 14, stiffness: 140 }));
  }, [returnFrom, x, y]);

  // Off the way it was dragged, or straight out when a button sent it (the deck's throw and lift).
  useEffect(() => {
    if (!leaving) return;
    const fx = x.get();
    const fy = y.get();
    if (leaving === 'must') {
      tilt.set(withTiming(0, { duration: 140 }));
      x.set(withTiming(fx * 0.3, { duration: 140 }));
      y.set(withSequence(
        withTiming(fy * 0.3 - 10, { duration: 140, easing: Easing.bezier(0.2, 0.9, 0.3, 1) }),
        withTiming(fy * 0.3 - 16, { duration: 410 }),
        withTiming(-height * 1.15, { duration: 230, easing: Easing.bezier(0.55, 0, 0.85, 0.35) }),
      ));
      lift.set(withSequence(withTiming(1.035, { duration: 140 }), withTiming(1.04, { duration: 410 }), withTiming(0.98, { duration: 230 })));
      return;
    }
    const sign = leaving === 'yes' ? 1 : -1;
    const tx = sign * (width * 1.15 + 120);
    // Keep the angle of the throw, a little upward when there was none.
    const ty = Math.abs(fx) > 1 ? Math.max(-height / 2, Math.min(height / 2, (fy * tx) / fx)) : -40;
    const throwing = { duration: 320, easing: Easing.bezier(0.2, 0.7, 0.3, 1) };
    x.set(withTiming(tx, throwing));
    y.set(withTiming(ty, throwing));
  }, [leaving, x, y, tilt, lift, width, height]);

  const pan = Gesture.Pan()
    .enabled(!leaving)
    .onUpdate((e) => {
      x.set(e.translationX);
      y.set(e.translationY);
    })
    .onEnd((e) => {
      const dx = e.translationX;
      const dy = e.translationY;
      if (dy < -SWIPE_UP && Math.abs(dx) < 60) scheduleOnRN(onAnswer, 'must');
      else if (dx > SWIPE_X) scheduleOnRN(onAnswer, 'yes');
      else if (dx < -SWIPE_X) scheduleOnRN(onAnswer, 'pass');
      else {
        x.set(withSpring(0, { damping: 14, stiffness: 160 }));
        y.set(withSpring(0, { damping: 14, stiffness: 160 }));
      }
    });
  const tap = Gesture.Tap().enabled(!leaving).onEnd(() => scheduleOnRN(onOpen));
  const gesture = Gesture.Exclusive(pan, tap);

  const style = useAnimatedStyle(() => ({
    transform: [
      { translateX: x.get() }, { translateY: y.get() }, { rotate: `${(x.get() / 20) * tilt.get()}deg` }, { scale: lift.get() },
    ],
  }));
  const glow = leaving === 'must' ? `0 0 0 2px ${c.star}, 0 0 28px ${c.star}, ${shadow.raised}` : shadow.raised;

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View accessible accessibilityRole="button" accessibilityLabel={recipeTitle(dish.row, locale)}
        style={[{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: radius['2xl'], backgroundColor: c.surface, boxShadow: glow }, style]}>
        <View style={{ flex: 1, borderRadius: radius['2xl'], overflow: 'hidden' }}>
          <RecipePhoto recipe={{ title: dish.row.title, tags: dish.row.tags ?? [], image_path: dish.row.image_path }} emojiSize={72} style={{ flex: 1, minHeight: 120 }} />
          <View style={{ gap: space(4), padding: space(6) }}>
            <T v="title-s" numberOfLines={2}>{recipeTitle(dish.row, locale)}</T>
            <RecipeFacts recipe={dish.row as unknown as Recipe} plate={plate} />
          </View>
          <Stamps x={x} y={y} />
        </View>
      </Animated.View>
    </GestureDetector>
  );
}
