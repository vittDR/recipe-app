// A recipe as one vertical run: title, facts, cookware, ingredients, steps,
// as on the web (web/src/components/RecipeBody.tsx). Shared by the recipe page
// and the expanded swipe card. No tabs, nothing folded away: every ingredient
// and every step is on the page. It doesn't scroll by itself: the caller's
// ScrollView (RecipeView, a card) does.
import type { ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { useCatalog } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { formatEuros, portionCost } from '@web/lib/cost.ts';
import { equipmentLabels, exoticIngredients } from '@web/lib/facets.ts';
import type { Plate } from '@web/lib/portion.ts';
import { groupIngredients, ingredientName } from '@web/lib/products.ts';
import { recipeSteps, recipeTitle } from '@web/lib/recipeText.ts';
import type { Recipe, RecipeIngredient } from '@web/lib/types.ts';
import { useAmount } from '@web/lib/units.ts';
import { StatPills } from '@/components/Choice.tsx';
import { Icon, List, Press, SectionHeading, T } from '@/components/ui.tsx';
import { space, type, useTheme } from '@/theme/index.tsx';

export type { Plate };

type FactsRecipe = Pick<Recipe, 'total_min' | 'difficulty' | 'kcal_per_serving' | 'protein_g_per_serving'>;

/**
 * Time, effort, kcal, protein as StatPills, the plate's numbers when known:
 * the same asset on the recipe page and every recipe card. `max` 3 leaves the
 * kcal out. On a phone too narrow for them, they scroll rather than wrap.
 */
export function RecipeFacts({ recipe, plate, max = 4 }: { recipe: FactsRecipe; plate?: Plate | null; max?: number }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, overflow: 'visible' }}
      contentContainerStyle={{ paddingVertical: 2 }}>
      <StatPills minutes={recipe.total_min} difficulty={recipe.difficulty}
        kcal={max > 3 ? plate?.kcal ?? recipe.kcal_per_serving : null} protein={plate?.protein_g ?? recipe.protein_g_per_serving} />
    </ScrollView>
  );
}

export function RecipeBody({ recipe, ingredients, portions, onPortions, atHome, plate, overline, ingredientsAction, children }: {
  recipe: Recipe;
  /** Quantities for everyone at the table. */
  ingredients: RecipeIngredient[];
  /** Portions the ingredients make (everyone at the table), shown with the cookware. */
  portions?: number | null;
  /** Opens who eats what; without it the portions are plain text. */
  onPortions?: () => void;
  /** Ingredient ids probably at home: a small sage house on the row. */
  atHome?: Set<string>;
  plate?: Plate | null;
  overline?: ReactNode;
  /** On the Ingredients heading, e.g. add to the list. */
  ingredientsAction?: ReactNode;
  /** After the steps: tags, source, secondary actions. */
  children?: ReactNode;
}) {
  const i18n = useI18n();
  const { t, tn, locale } = i18n;
  const { c } = useTheme();
  const { linesAmount } = useAmount();
  const catalog = useCatalog();
  const exotic = new Set(catalog ? exoticIngredients(ingredients.map((i) => i.name), catalog) : []);
  // Only the gear the recipe uses; nothing it doesn't ("no oven").
  const cookware = equipmentLabels(recipe.equipment, i18n).map((e) => e.label);
  const lines = groupIngredients(ingredients);
  // One row per item: quantity in its column, name, notes; the house when it's probably at home.
  const ingredientRow = (group: RecipeIngredient[]) => {
    const i = group[0];
    const notes = [
      i.optional && t('recipe.optional'),
      group.some((l) => l.guessed) && t('recipe.guessed'),
      exotic.has(i.name) && t('recipe.exotic'),
    ].filter(Boolean);
    return (
      <View key={i.id} style={{ flexDirection: 'row', alignItems: 'center', gap: space(4), minHeight: 44, paddingVertical: space(2), paddingHorizontal: space(6) }}>
        <T weight="600" numberOfLines={1} style={{ width: 84, fontVariant: ['tabular-nums'] }}>{linesAmount(group, catalog?.find(i.name))}</T>
        <View style={{ flex: 1, minWidth: 0 }}>
          <T>{ingredientName(i, locale)}</T>
          {notes.length > 0 && <T v="footnote" color="muted">{notes.join(' · ')}</T>}
        </View>
        {group.some((l) => atHome?.has(l.id)) && <Icon name="home" size={16} color={c['sage-strong']} label={t('recipe.probablyHome')} />}
      </View>
    );
  };
  const steps = recipeSteps(recipe, locale);
  const anyHome = lines.some((g) => g.some((l) => atHome?.has(l.id)));
  const split = recipe.prep_min != null && recipe.cook_min ? t('recipe.split', { prep: recipe.prep_min, cook: recipe.cook_min }) : null;
  const metaText = [type.callout, { fontSize: 15, color: c['ink-2'] }];
  // Rough cost at reference prices: the pot over the portions it makes.
  const cost = portionCost(ingredients, catalog, portions);
  const costText = cost && t(cost.partial ? 'recipe.costPartial' : 'recipe.cost', { price: formatEuros(cost.eur, locale) });

  return (
    <View style={{ gap: space(4) }}>
      {overline != null && (typeof overline === 'string' ? <T v="label" color="muted">{overline}</T> : overline)}
      <T v="title-m" accessibilityRole="header">{recipeTitle(recipe, locale)}</T>
      <RecipeFacts recipe={recipe} plate={plate} />
      {(portions != null || cookware.length > 0 || split || costText) && (
        <View style={{ gap: space(2) }}>
          {portions != null && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3) }}>
              <Icon name="people" size={18} strokeWidth={2.5} color={c['ink-2']} />
              <T style={metaText}>{tn('recipe.servings', portions)}</T>
              {onPortions && (
                <Press accessibilityRole="button" onPress={onPortions} hitSlop={10}>
                  <T style={[metaText, { color: c['accent-text'], fontWeight: '600' }]}>{t('recipe.splitOpen')}</T>
                </Press>
              )}
            </View>
          )}
          {cookware.length > 0 && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3) }}>
              <Icon name="pot" size={18} strokeWidth={2.5} color={c['ink-2']} />
              <T style={[metaText, { flex: 1 }]}>{cookware.join(' · ')}</T>
            </View>
          )}
          {split && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3) }}>
              <Icon name="clock" size={18} strokeWidth={2.5} color={c['ink-2']} />
              <T style={metaText}>{split}</T>
            </View>
          )}
          {costText && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3) }}>
              <Icon name="basket" size={18} strokeWidth={2.5} color={c['ink-2']} />
              <T style={metaText}>{costText}</T>
            </View>
          )}
        </View>
      )}

      {lines.length > 0 && (
        <>
          <SectionHeading count={lines.length} action={ingredientsAction}>{t('recipe.ingredients')}</SectionHeading>
          <List style={{ marginTop: -space(4) }}>{lines.map(ingredientRow)}</List>
          {anyHome && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2), marginHorizontal: space(1), marginTop: -space(1) }}>
              <Icon name="home" size={14} color={c['sage-strong']} />
              <T v="caption" weight="500" color="sage-strong" style={{ fontSize: 13 }}>{t('recipe.probablyHome')}</T>
            </View>
          )}
        </>
      )}

      {steps.length > 0 && (
        <>
          <SectionHeading count={steps.length}>{t('recipe.steps')}</SectionHeading>
          <List style={{ marginTop: -space(4) }}>
            {steps.map((s, k) => (
              <View key={k} style={{ flexDirection: 'row', gap: space(4), padding: space(5) }}>
                <View style={{ width: 24, height: 24, marginTop: -1, borderRadius: 12, backgroundColor: c.ink, alignItems: 'center', justifyContent: 'center' }}>
                  <T v="caption" weight="700" color="paper">{k + 1}</T>
                </View>
                <T style={{ flex: 1 }}>{s}</T>
              </View>
            ))}
          </List>
        </>
      )}
      {children}
    </View>
  );
}
