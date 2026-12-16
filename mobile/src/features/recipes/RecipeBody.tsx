// A recipe as one vertical run: title, the info grid (time, difficulty, pans
// and pots, energy, protein, price per portion), portions, ingredients, steps.
// The recipe page's, wherever it opens (the Recipes tab, a deck's card). No
// tabs, nothing folded away: every ingredient and every step is on the page.
// It doesn't scroll by itself: the caller's ScrollView (RecipeView) does.
// Recipe cards keep their fact pills (RecipeFacts).
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Reanimated, { LayoutAnimationConfig } from 'react-native-reanimated';
import { useCatalog } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { effortLevel } from '@shared/lib/deckOptions.ts';
import { equipmentLabels, exoticIngredients } from '@shared/lib/facets.ts';
import type { Plate } from '@shared/lib/portion.ts';
import { groupIngredients, ingredientName } from '@shared/lib/products.ts';
import { recipeSteps, recipeTitle } from '@shared/lib/recipeText.ts';
import type { Recipe, RecipeIngredient } from '@shared/lib/types.ts';
import { useAmount } from '@shared/lib/units.ts';
import { StatPills } from '@/components/Choice.tsx';
import { Icon, type IconName, ITEM, List, Press, SectionHeading, T } from '@/components/ui.tsx';
import { space, type Theme, type, useTheme } from '@/theme/index.tsx';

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

/** An ingredient: its amount in a column, its name and notes, then anything after (the house). */
export function IngredientRow({ amount, name, notes, children }: { amount: string; name: string; notes?: string; children?: ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(4), minHeight: 44, paddingVertical: space(2), paddingHorizontal: space(6) }}>
      <T weight="600" numberOfLines={1} style={{ width: 84, fontVariant: ['tabular-nums'] }}>{amount}</T>
      <View style={{ flex: 1, minWidth: 0 }}>
        <T>{name}</T>
        {!!notes && <T v="footnote" color="muted">{notes}</T>}
      </View>
      {children}
    </View>
  );
}

/** One line under the title: an icon and a short text (servings, cookware, times), then any action. */
function MetaLine({ icon, text, wrap, children }: { icon: IconName; text: string; wrap?: boolean; children?: ReactNode }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3) }}>
      <Icon name={icon} size={18} strokeWidth={2.5} color={c['ink-2']} />
      <T style={[metaText(c), wrap && { flex: 1 }]}>{text}</T>
      {children}
    </View>
  );
}

const metaText = (c: Theme['c']) => [type.callout, { fontSize: 15, color: c['ink-2'] }];

/** One cell of the info grid: the value over its label. */
function Info({ value, label, fill }: { value: string; label: string; fill?: boolean }) {
  return (
    <View accessible accessibilityLabel={`${value}, ${label}`} style={fill ? grid.fill : grid.cell}>
      <T weight="700" style={grid.value}>{value}</T>
      <T v="footnote" color="muted" numberOfLines={1}>{label}</T>
    </View>
  );
}

const grid = StyleSheet.create({
  // Three across, no card: the cells line up in columns.
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 14, marginTop: space(1), paddingBottom: space(1) },
  cell: { width: '33.33%', gap: 3, paddingRight: space(2) },
  fill: { gap: 3 },
  value: { fontSize: 16, lineHeight: 21, fontVariant: ['tabular-nums'] },
});

export function RecipeBody({ recipe, ingredients, portions, onPortions, cost, atHome, plate, overline, ingredientsAction, children }: {
  recipe: Recipe;
  /** Quantities for everyone at the table. */
  ingredients: RecipeIngredient[];
  /** Portions the ingredients make (everyone at the table), on the row under the grid. */
  portions?: number | null;
  /** Opens the split; without it the portions are plain text. */
  onPortions?: () => void;
  /** What a portion of the pot costs ("≈ €2.80–3.50"); null where prices don't show. */
  cost?: string | null;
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
  const { linesAmount, stepsText } = useAmount();
  const catalog = useCatalog();
  const exotic = new Set(catalog ? exoticIngredients(ingredients.map((i) => i.name), catalog) : []);
  // The pans and pots have their cell; the rest of the gear (oven, blender…) its line under the grid.
  const pots = recipe.equipment?.pots ?? 0;
  const cookware = equipmentLabels(recipe.equipment, i18n).slice(pots > 0 ? 1 : 0).map((e) => e.label);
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
      <IngredientRow key={i.id} amount={linesAmount(group, catalog?.find(i.name))} name={ingredientName(i, locale)}
        notes={notes.join(' · ')}>
        {group.some((l) => atHome?.has(l.id)) && <Icon name="home" size={16} color={c['sage-strong']} label={t('recipe.probablyHome')} />}
      </IngredientRow>
    );
  };
  // Temperatures, volumes and lengths in the household's measures ("[[200 °C]]" → 400 °F in the US).
  const steps = stepsText(recipeSteps(recipe, locale), ingredients);
  const anyHome = lines.some((g) => g.some((l) => atHome?.has(l.id)));
  // The time's label: prep + cooking when both are known.
  const timeLabel = recipe.prep_min != null && recipe.cook_min ? t('recipe.prepCook', { prep: recipe.prep_min, cook: recipe.cook_min })
    : recipe.cook_min === 0 ? t('recipe.noCook') : t('recipe.time');
  const effort = effortLevel(recipe.difficulty);
  const levels = { 1: t('recipe.easy'), 2: t('recipe.medium'), 3: t('recipe.hard') } as const;
  // The plate's numbers when known, as on the cards.
  const kcal = plate?.kcal ?? recipe.kcal_per_serving;
  const protein = plate?.protein_g ?? recipe.protein_g_per_serving;

  return (
    <View style={{ gap: space(4) }}>
      {overline != null && (typeof overline === 'string' ? <T v="label" color="muted">{overline}</T> : overline)}
      <T v="title-m" accessibilityRole="header">{recipeTitle(recipe, locale)}</T>
      {/* What's unknown for a recipe is left out, never guessed. */}
      <View style={grid.grid}>
        {!!recipe.total_min && <Info value={t('tonight.minutes', { n: recipe.total_min })} label={timeLabel} />}
        {effort && <Info value={levels[effort]} label={t('recipe.difficulty')} />}
        {pots > 0 && <Info value={String(pots)} label={t('recipe.pots')} />}
        {!!kcal && <Info value={t('recipe.kcal', { n: Math.round(kcal) })} label={t('recipe.energy')} />}
        {!!protein && <Info value={t('recipe.grams', { n: Math.round(protein) })} label={t('recipe.proteinLabel')} />}
        {/* Prices load after the page: the cell fades in, not there when the page opens with them. */}
        <LayoutAnimationConfig skipEntering>
          {!!cost && (
            <Reanimated.View entering={ITEM.entering} exiting={ITEM.exiting} style={grid.cell}>
              <Info fill value={cost} label={t('prices.perPortion')} />
            </Reanimated.View>
          )}
        </LayoutAnimationConfig>
      </View>
      {cookware.length > 0 && <MetaLine icon="pot" text={cookware.join(' · ')} wrap />}
      {portions != null && (
        <View style={{
          flexDirection: 'row', alignItems: 'center', gap: space(3), minHeight: 46,
          borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: c['line-strong'],
        }}>
          <Icon name="people" size={18} strokeWidth={2.2} color={c['ink-2']} />
          <T weight="600" style={{ flex: 1, fontSize: 15.5 }}>{tn('recipe.servings', portions)}</T>
          {onPortions && (
            <Press accessibilityRole="button" onPress={onPortions} hitSlop={10}>
              <T weight="600" color="accent-strong" style={{ fontSize: 15 }}>{t('recipe.splitOpen')}</T>
            </Press>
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
