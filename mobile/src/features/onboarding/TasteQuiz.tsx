// Taste quiz (docs/taste-profiles.md §4; the web app's TasteQuiz.tsx): "How
// often would you want this for dinner?" on 26 dishes, laid out like a deck.
// After each answer the model reads what it now believes, and the next dish is
// the one that best confirms or overturns the beliefs still in doubt
// (logic/style.ts nextQuizCard), starting from earlier answers when the quiz
// is retaken. After 20 answers people may stop ("Terminer"). What onboarding
// said (the usual weeknight, the person's goal) steers which dishes come up
// (logic/quiz.ts). Tapping a card opens the full recipe page, with the answers
// below it. Answers are taste_signals of kind starter. In onboarding it ends
// on Done; from Us (`editing`) it goes back.
import { useEffect, useMemo, useState } from 'react';
import { Modal, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { FadeInDown, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { classifyRow, CLASSIFY_COLUMNS, type ClassifiableRow, type RecipeClassification } from '@logic/classify.ts';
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
import type { Recipe, TasteRule } from '@web/lib/types.ts';
import { Button, Icon, Press, RecipePhoto, Screen, Spinner, T, type IconName } from '@/components/ui.tsx';
import { RecipeFacts } from '@/features/recipes/RecipeBody.tsx';
import { RecipeView } from '@/features/recipes/RecipeView.tsx';
import { radius, space, useTheme } from '@/theme/index.tsx';
import { FAN_OPEN_MS, Fan } from './Fan.tsx';
import { useSetup } from './setup.ts';
import { SkipButton, StepBar, StepFooter } from './Step.tsx';

const SWIPE_X = 100;
const SWIPE_UP = 120;
const TOTAL = QUIZ_CARDS;
/** How long a card takes to fly off. */
const LEAVE_MS = 200;
/** The answer row's height, kept clear under the expanded recipe. */
const ANSWERS_H = 96 + 2 * space(6);

type Row = Omit<ClassifiableRow, 'recipe_ingredients' | 'steps'> & Pick<Recipe, 'id' | 'image_path' | 'language' | 'translations' | 'title' | 'tags' | 'steps' | 'kcal_per_serving' | 'protein_g_per_serving'> & {
  recipe_ingredients: (ClassifiableRow['recipe_ingredients'][number] & { product_id: string | null })[];
};
/** A dish the quiz can show: the picker's candidate, and what the card displays. */
type Dish = QuizCandidate & { row: Row; classification: RecipeClassification };
type SignalRow = { recipe_id: string | null; other_recipe_id: string | null; kind: 'starter' | 'pair' | 'style'; value: string };

/** One answer this visit. */
type Decision = { dish: Dish; value: StarterVerdict };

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
  const finish = () => (editing ? router.back() : router.push('/onboarding/done'));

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
    const diet = data.rules.find((x) => x.kind === 'diet')?.value ?? 'everything';
    // A rule on a group ("Pork (all)") rules out every item of it.
    const never = new Set(ruleProductIds(data.rules.filter((x) => x.kind === 'never'), groups ?? [],
      (i) => grocery?.index.ofIngredient(i)?.id));
    const dishes: Dish[] = [];
    for (const r of data.recipes) {
      const cls = dietClassOf(r.recipe_ingredients.map((i) => catalog.find(i.name)));
      if (diet === 'vegetarian' && cls !== 'veg') continue;
      if (diet === 'pescatarian' && cls === 'meat') continue;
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
  const [leaving, setLeaving] = useState<{ id: string; value: StarterVerdict } | null>(null);
  const [history, setHistory] = useState<Decision[]>([]);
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
    if (ended) finish();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ended]);

  if (!pool || ended) return <Screen back={editing ? '/us' : undefined}><Spinner /></Screen>;

  const decideCard = (dish: Dish, value: StarterVerdict) => {
    setExpanded(false);
    void Haptics.selectionAsync().catch(() => undefined);
    setHistory((h) => [...h, { dish, value }]);
    // In the background: a lost answer only makes the profile a little thinner.
    void save(supabase.from('taste_signals').upsert(
      { user_id: userId, recipe_id: dish.id, kind: 'starter', value },
      { onConflict: 'user_id,key' },
    ));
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
          <StepBar back={editing ? true : false} progress={editing ? undefined : { index: setup.index, count: setup.count, fill: 0 }}
            right={!editing ? <SkipButton onPress={finish} /> : undefined} />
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
  // As on a deck: the card flies off the way it was sent, then the answer is kept.
  const answer = (value: StarterVerdict) => {
    if (leaving) return;
    if (expanded) {
      // From the recipe page: straight to the next card.
      decideCard(card, value);
      return;
    }
    setLeaving({ id: card.id, value });
    setTimeout(() => {
      setLeaving(null);
      decideCard(card, value);
    }, LEAVE_MS);
  };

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
        <QuizCard key={card.id} dish={card} leaving={leaving?.id === card.id ? leaving.value : null} onAnswer={answer} onOpen={() => setExpanded(true)} />
      </View>
      <AnswerRow onAnswer={answer} />

      <Modal visible={expanded} animationType="slide" onRequestClose={() => setExpanded(false)} statusBarTranslucent navigationBarTranslucent>
        <View style={{ flex: 1, backgroundColor: c.paper }} accessibilityLabel={recipeTitle(card.row, locale)}>
          {/* The same recipe page as from the Recipes tab. */}
          <RecipeView id={card.id} preview={card.row} bottomInset={ANSWERS_H}
            leading={(
              <Press onPress={() => setExpanded(false)} accessibilityLabel={t('swipe.collapse')}
                style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: c.glass, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="caret" color={c.ink} />
              </Press>
            )} />
          <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, paddingTop: space(6), paddingBottom: insets.bottom + space(6), paddingHorizontal: space(5), backgroundColor: c.paper }}>
            <AnswerRow onAnswer={answer} />
          </View>
        </View>
      </Modal>
    </View>
  );
}

/** The deck's button row, all four at the deck's size, each named under it. */
function AnswerRow({ onAnswer }: { onAnswer: (v: StarterVerdict) => void }) {
  const { t } = useI18n();
  const { c, shadow } = useTheme();
  const choices: { value: StarterVerdict; icon: IconName; bg: string; fg: string; shadow: string; size: number; filled?: boolean; stroke?: number }[] = [
    { value: 'pass', icon: 'x', bg: c.surface, fg: c['ink-2'], shadow: shadow.raised, size: 26, stroke: 2.4 },
    { value: 'sometimes', icon: 'clock', bg: c.surface, fg: c['accent-text'], shadow: shadow.raised, size: 26 },
    { value: 'yes', icon: 'heart', bg: c.accent, fg: c['on-accent'], shadow: shadow.accent, size: 28, filled: true },
    { value: 'must', icon: 'star', bg: c['star-soft'], fg: c.star, shadow: shadow.card, size: 26, filled: true },
  ];
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
      {choices.map((x) => (
        <Press key={x.value} onPress={() => onAnswer(x.value)} accessibilityLabel={t(`quiz.answers.${x.value}`)}
          style={{ flex: 1, alignItems: 'center', gap: space(2) }}>
          <View style={{ width: 62, height: 62, borderRadius: 31, backgroundColor: x.bg, boxShadow: x.shadow, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name={x.icon} size={x.size} filled={x.filled} strokeWidth={x.stroke ?? 2} color={x.fg} />
          </View>
          <T v="caption" color="ink-2" center numberOfLines={2}>{t(`quiz.answers.${x.value}`)}</T>
        </Press>
      ))}
    </View>
  );
}

/** The card on top: follows the finger (right often, left not for me, up a favourite); a tap opens the recipe. */
function QuizCard({ dish, leaving, onAnswer, onOpen }: {
  dish: Dish;
  /** The answer it's leaving with. */
  leaving: StarterVerdict | null; onAnswer: (v: StarterVerdict) => void; onOpen: () => void;
}) {
  const { t, locale } = useI18n();
  const { c, shadow } = useTheme();
  const { goals } = useSession();
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  // As on a deck card: time, difficulty, and kcal and protein for this person's plate.
  const plate = myPlate(dish.row, goals);

  // Off the way it was dragged, or, sent by a button, the way the answer goes.
  useEffect(() => {
    if (!leaving) return;
    const dx = x.get();
    const dy = y.get();
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
      x.set(withTiming(dx * 5, { duration: LEAVE_MS }));
      y.set(withTiming(dy * 5, { duration: LEAVE_MS }));
    } else {
      x.set(withTiming(leaving === 'pass' ? -500 : leaving === 'must' ? 0 : 500, { duration: LEAVE_MS }));
      y.set(withTiming(leaving === 'must' ? -700 : 40, { duration: LEAVE_MS }));
    }
  }, [leaving, x, y]);

  const pan = Gesture.Pan()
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
  const tap = Gesture.Tap().onEnd(() => scheduleOnRN(onOpen));
  const gesture = Gesture.Exclusive(pan, tap);

  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: x.get() }, { translateY: y.get() }, { rotate: `${x.get() / 20}deg` }],
  }));
  const yes = useAnimatedStyle(() => ({ opacity: Math.max(0, Math.min(1, x.get() / SWIPE_X)) }));
  const pass = useAnimatedStyle(() => ({ opacity: Math.max(0, Math.min(1, -x.get() / SWIPE_X)) }));
  const mustHave = useAnimatedStyle(() => ({
    opacity: Math.abs(x.get()) < 60 ? Math.max(0, Math.min(1, -y.get() / SWIPE_UP)) : 0,
  }));
  const stamp = (color: string) => ({
    position: 'absolute' as const, paddingVertical: space(2), paddingHorizontal: space(5), borderRadius: radius.md,
    borderWidth: 3, borderColor: color, backgroundColor: c.glass,
  });
  const word = (s: string, color: string) => <T v="title-s" color={color} style={{ textTransform: 'uppercase' }}>{s}</T>;

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View accessible accessibilityRole="button" accessibilityLabel={recipeTitle(dish.row, locale)}
        style={[{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: radius['2xl'], backgroundColor: c.surface, boxShadow: shadow.raised }, style]}>
        <View style={{ flex: 1, borderRadius: radius['2xl'], overflow: 'hidden' }}>
          <RecipePhoto recipe={{ title: dish.row.title, tags: dish.row.tags ?? [], image_path: dish.row.image_path }} emojiSize={72} style={{ flex: 1, minHeight: 120 }} />
          <View style={{ gap: space(4), padding: space(6) }}>
            <T v="title-s" numberOfLines={2}>{recipeTitle(dish.row, locale)}</T>
            <RecipeFacts recipe={dish.row as unknown as Recipe} plate={plate} />
          </View>
          <Animated.View pointerEvents="none" style={[stamp(c.accent), { top: 28, left: 24, transform: [{ rotate: '-12deg' }] }, yes]}>
            {word(t('quiz.answers.yes'), c.accent)}
          </Animated.View>
          <Animated.View pointerEvents="none" style={[stamp(c['ink-2']), { top: 28, right: 24, transform: [{ rotate: '12deg' }] }, pass]}>
            {word(t('quiz.answers.pass'), c['ink-2'])}
          </Animated.View>
          <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: 0, right: 0, bottom: '40%', alignItems: 'center' }, mustHave]}>
            <View style={stamp(c['star-text'])}>{word(t('quiz.answers.must'), c['star-text'])}</View>
          </Animated.View>
        </View>
      </Animated.View>
    </GestureDetector>
  );
}
