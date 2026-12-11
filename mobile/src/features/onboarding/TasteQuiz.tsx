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
import { useEffect, useState } from 'react';
import { Modal, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { QUIZ_CARDS, QUIZ_MIN } from '@logic/style.ts';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { QUIZ_FAN } from '@web/lib/onboardingArt.ts';
import { myPlate } from '@web/lib/portion.ts';
import { type QuizDish, useTasteQuiz } from '@web/lib/quizPool.ts';
import { recipeTitle } from '@web/lib/recipeText.ts';
import type { Recipe, Verdict } from '@web/lib/types.ts';
import { Button, Icon, Press, RecipePhoto, Screen, Spinner, T } from '@/components/ui.tsx';
import { RecipeFacts } from '@/features/recipes/RecipeBody.tsx';
import { RecipeView } from '@/features/recipes/RecipeView.tsx';
import { ACTIONS_H, Actions, Stamps } from '@/features/tonight/Swipe.tsx';
import { useSwipeCard } from '@/features/tonight/useSwipeCard.ts';
import { radius, space, useTheme } from '@/theme/index.tsx';
import { FAN_OPEN_MS, Fan } from './Fan.tsx';
import { ProfileLoader } from './ProfileLoader.tsx';
import { useSetup } from './setup.ts';
import { SkipButton, StepBar, StepFooter } from './Step.tsx';

const TOTAL = QUIZ_CARDS;

export function TasteQuizScreen({ editing }: { editing?: boolean }) {
  const { t, locale } = useI18n();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const setup = useSetup('quiz');
  // In onboarding, "Building your profile" comes before Done.
  const [building, setBuilding] = useState(false);
  const finish = () => (editing ? router.back() : setBuilding(true));
  // The dishes, the next one, this visit's answers and their saves: shared with the web app (@web/lib/quizPool.ts).
  const {
    pool, next, ended, step, started, setStarted, expanded, setExpanded, leaving, returning, answer, undo, canUndo, saveAll,
  } = useTasteQuiz({
    onAnswer: () => void Haptics.selectionAsync().catch(() => undefined),
    onUndo: () => void Haptics.selectionAsync().catch(() => undefined),
  });

  // The last card answered: on to the next step (or back to the profile).
  useEffect(() => {
    if (ended && editing) router.back();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ended]);

  if (building || (ended && !editing)) return <ProfileLoader save={saveAll} onDone={() => router.replace('/onboarding/done')} />;

  if (!pool || ended) return <Screen back={editing ? '/us' : undefined}><Spinner /></Screen>;

  if (!next) {
    return (
      <Screen title={t('quiz.doneTitle')} subtitle={t('quiz.doneText')}
        footer={<Button block onPress={finish}>{editing ? t('app.done') : t('app.continue')}</Button>}>
        <View />
      </Screen>
    );
  }

  if (!started && step === 0) {
    return (
      <View style={{ flex: 1, backgroundColor: c.paper, paddingTop: insets.top + space(4) }}>
        <View style={{ flex: 1, paddingHorizontal: space(7) }}>
          <StepBar back={editing ? true : setup.back} right={!editing ? <SkipButton onPress={finish} /> : undefined} />
          <View style={{ flex: 1, justifyContent: 'center' }}>
            <Fan art={QUIZ_FAN} open />
            <Animated.View entering={FadeInDown.delay(FAN_OPEN_MS - 120).duration(480)}>
              <T v="title-m" center accessibilityRole="header">{t('quiz.introTitle')}</T>
            </Animated.View>
            <Animated.View entering={FadeInDown.delay(FAN_OPEN_MS + 40).duration(480)}>
              <T color="ink-2" center style={{ marginTop: space(3) }}>{t('quiz.introText')}</T>
            </Animated.View>
          </View>
        </View>
        <StepFooter><Button block onPress={() => setStarted(true)}>{t('quiz.start')}</Button></StepFooter>
      </View>
    );
  }

  const card = next.dish;
  const decide = (verdict: Verdict) => void answer(verdict);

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
          returnFrom={returning?.id === card.id ? returning.verdict : null} onAnswer={decide} onOpen={() => setExpanded(true)} />
      </View>
      <View style={{ paddingVertical: space(2) }}>
        <Actions onDecide={decide} onUndo={undo} canUndo={canUndo} />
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
            <Actions onDecide={decide} onUndo={undo} canUndo={canUndo} />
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
  dish: QuizDish;
  /** The verdict it's leaving with. */
  leaving: Verdict | null;
  /** Undo brought it back: it flies in from where this verdict sent it. */
  returnFrom: Verdict | null;
  onAnswer: (v: Verdict) => void;
  onOpen: () => void;
}) {
  const { locale } = useI18n();
  const { c, shadow } = useTheme();
  const { goals } = useSession();
  // As on a deck card: time, difficulty, and kcal and protein for this person's plate.
  const plate = myPlate(dish.row, goals);
  const { x, y, gesture, style } = useSwipeCard({ enabled: !leaving, leaving, returnFrom, onVerdict: onAnswer, onOpen });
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
