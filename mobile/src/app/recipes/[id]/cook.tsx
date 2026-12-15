// Step-by-step, large type, screen kept awake. Step 0 lists ingredients.
// Web: web/src/screens/recipes/Cooking.tsx.
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCatalog, useLive, useWakeLock } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { must, supabase } from '@platform/supabase';
import { fetchPortion, scaleLines, type Portion } from '@web/lib/portion.ts';
import { groupIngredients, INGREDIENT_SELECT, ingredientName } from '@web/lib/products.ts';
import { recipeSteps, recipeTitle } from '@web/lib/recipeText.ts';
import type { Recipe, RecipeIngredient } from '@web/lib/types.ts';
import { useAmount } from '@web/lib/units.ts';
import { Button, ModeBar, ProgressBar, Spinner, T, useBack } from '@/components/ui.tsx';
import { space, type, useTheme } from '@/theme/index.tsx';

export default function CookingScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, locale } = useI18n();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { linesAmount, stepsText } = useAmount();
  const catalog = useCatalog();
  const close = useBack(`/recipes/${id}`);
  const [step, setStep] = useState(0);
  useWakeLock(true);
  const { data } = useLive<{ recipe: Recipe; ingredients: RecipeIngredient[]; portion: Portion | null }>(`cooking:${id}`, async () => {
    const [r, i] = await Promise.all([
      supabase.from('recipes').select('*').eq('id', id).single(),
      supabase.from('recipe_ingredients').select(INGREDIENT_SELECT).eq('recipe_id', id).order('position'),
    ]);
    const recipe = must(r) as Recipe;
    const lines = must(i) as RecipeIngredient[];
    return { recipe, ingredients: lines, portion: await fetchPortion(recipe, lines) };
  });

  if (!data) return <Spinner full />;
  const { recipe, portion } = data;
  // What goes in the pot: everyone at the table, as on the recipe page.
  const ingredients = scaleLines(data.ingredients, recipe.servings, portion && { factors: portion.pot_factors, servings: portion.pot_servings }, catalog);
  // Temperatures, volumes and lengths in the household's measures ("[[200 °C]]" → 400 °F in the US).
  const steps = stepsText(recipeSteps(recipe, locale), ingredients);
  const total = steps.length;
  const go = (to: number) => {
    void Haptics.selectionAsync().catch(() => undefined);
    setStep(to);
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.paper, paddingTop: insets.top + space(2), paddingHorizontal: space(7), paddingBottom: insets.bottom + space(5) }}>
      <ModeBar title={step === 0 ? t('recipe.ingredients') : t('recipe.step', { n: step, total })} onClose={close} />
      <View style={{ marginTop: space(3) }}><ProgressBar value={step} max={Math.max(total, 1)} /></View>
      <T v="title-s" color="muted" style={{ marginTop: space(6) }}>{recipeTitle(recipe, locale)}</T>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', paddingVertical: space(6) }}>
        {step === 0 ? (
          <View style={{ gap: space(4) }}>
            {groupIngredients(ingredients).map((lines) => (
              <View key={lines[0].id} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space(4) }}>
                <T v="section" style={{ flex: 1 }}>{ingredientName(lines[0], locale)}</T>
                <T v="section" color="muted">{linesAmount(lines, catalog?.find(lines[0].name))}</T>
              </View>
            ))}
          </View>
        ) : (
          <View accessibilityLiveRegion="polite">
            <T v="title-m" style={{ lineHeight: Math.round((type['title-m'].fontSize ?? 28) * 1.35) }}>{steps[step - 1]}</T>
          </View>
        )}
      </ScrollView>
      <View style={{ flexDirection: 'row', gap: space(3) }}>
        <Button variant="secondary" icon="back" disabled={step === 0} onPress={() => go(step - 1)} accessibilityLabel={t('app.back')}>{null}</Button>
        <Button block style={{ flex: 1 }} onPress={() => (step >= total ? close() : go(step + 1))}>
          {step >= total ? t('app.done') : t('app.next')}
        </Button>
      </View>
    </View>
  );
}
