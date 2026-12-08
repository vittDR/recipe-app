// A recipe as one vertical run: title, facts, cookware, ingredients, steps,
// as on the web (web/src/components/RecipeBody.tsx). Shared by the recipe page
// and the expanded swipe card. No tabs, nothing folded away: every ingredient
// and every step is on the page. It doesn't scroll by itself: the caller's
// ScrollView (RecipeView, a card) does.
import type { ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { useCatalog } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { equipmentLabels, exoticIngredients } from '@web/lib/facets.ts';
import type { Plate } from '@web/lib/portion.ts';
import { groupIngredients, ingredientName } from '@web/lib/products.ts';
import { recipeSteps, recipeTitle } from '@web/lib/recipeText.ts';
import type { Recipe, RecipeIngredient } from '@web/lib/types.ts';
import { useAmount } from '@web/lib/units.ts';
import { Chip, Icon, List, Press, SectionHeading, T } from '@/components/ui.tsx';
import { radius, space, type, useTheme } from '@/theme/index.tsx';

export type { Plate };

type FactsRecipe = Pick<Recipe, 'total_min' | 'difficulty' | 'kcal_per_serving' | 'protein_g_per_serving'>;

/** A fact chip; on the recipe page (`raised`) white with a shadow, like the web's .recipe-body .chip--fact. */
function Fact({ icon, children, raised }: { icon?: 'flame' | 'bolt' | 'clock'; children: string; raised?: boolean }) {
  const { c, shadow } = useTheme();
  if (!raised) return <Chip variant="fact" icon={icon}>{children}</Chip>;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2), minHeight: 34, paddingHorizontal: space(4), borderRadius: radius.chip, backgroundColor: c.surface, boxShadow: shadow.card }}>
      {icon && <Icon name={icon} size={16} color={c.accent} />}
      <T v="callout" weight="600">{children}</T>
    </View>
  );
}

/** Time, difficulty, kcal, protein: at most four, the plate's numbers when known. */
export function RecipeFacts({ recipe, plate, max = 4, onMacros, raised }: {
  recipe: FactsRecipe; plate?: Plate | null; max?: number;
  /** When set, the kcal and protein chips open the full macros (they look the same). */
  onMacros?: () => void;
  /** White chips with a shadow, for the recipe page's paper (native only). */
  raised?: boolean;
}) {
  const { t } = useI18n();
  const kcal = plate?.kcal ?? recipe.kcal_per_serving;
  const protein = plate?.protein_g ?? recipe.protein_g_per_serving;
  const nutrition = [
    kcal != null && max > 3 && <Fact key="k" icon="flame" raised={raised}>{t('recipe.kcal', { n: Math.round(kcal) })}</Fact>,
    protein != null && <Fact key="p" icon="bolt" raised={raised}>{t('recipe.protein', { n: Math.round(protein) })}</Fact>,
  ].filter(Boolean);
  const facts = [
    recipe.total_min != null && <Fact key="t" icon="clock" raised={raised}>{t('swipe.minutes', { n: recipe.total_min })}</Fact>,
    recipe.difficulty && <Fact key="d" raised={raised}>{t(`recipe.${recipe.difficulty}`)}</Fact>,
    ...(onMacros && nutrition.length > 0
      ? [<Press key="m" accessibilityLabel={t('macros.show')} onPress={onMacros} style={{ flexDirection: 'row', gap: space(2) }}>{nutrition}</Press>]
      : nutrition),
  ].filter(Boolean);
  if (!facts.length) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, overflow: 'visible' }}
      contentContainerStyle={{ gap: space(2), paddingVertical: 2 }}>
      {facts}
    </ScrollView>
  );
}

export function RecipeBody({ recipe, ingredients, portions, onPortions, atHome, plate, overline, ingredientsAction, onMacros, children }: {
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
  /** Opens the full macros from the kcal and protein chips. */
  onMacros?: () => void;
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

  return (
    <View style={{ gap: space(4) }}>
      {overline != null && (typeof overline === 'string' ? <T v="label" color="muted">{overline}</T> : overline)}
      <T v="title-m" accessibilityRole="header">{recipeTitle(recipe, locale)}</T>
      <RecipeFacts recipe={recipe} plate={plate} onMacros={onMacros} raised />
      {(portions != null || cookware.length > 0 || split) && (
        <View style={{ gap: space(2) }}>
          {portions != null && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3) }}>
              <Icon name="people" size={18} color={c['ink-2']} />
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
              <Icon name="pot" size={18} color={c['ink-2']} />
              <T style={[metaText, { flex: 1 }]}>{cookware.join(' · ')}</T>
            </View>
          )}
          {split && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3) }}>
              <Icon name="clock" size={18} color={c['ink-2']} />
              <T style={metaText}>{split}</T>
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
