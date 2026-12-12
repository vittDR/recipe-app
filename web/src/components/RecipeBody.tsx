// A recipe as one vertical scroll: title, facts, cookware, ingredients, steps.
// Shared by the recipe page and the expanded swipe card. No tabs, nothing
// folded away: every ingredient and every step is on the page.
import type { ReactNode } from 'react';
import { useI18n } from '../i18n/index.tsx';
import { equipmentLabels, exoticIngredients } from '../lib/facets.ts';
import { formatEuros, portionCost } from '../lib/cost.ts';
import { useCatalog } from '../lib/hooks.ts';
import type { Plate } from '../lib/portion.ts';
import { groupIngredients, ingredientName } from '../lib/products.ts';
import { recipeSteps, recipeTitle } from '../lib/recipeText.ts';
import type { Recipe, RecipeIngredient } from '../lib/types.ts';
import { useAmount } from '../lib/units.ts';
import { StatPills } from './Choice.tsx';
import { Icon } from './Icon.tsx';
import { SectionHeading } from './ui.tsx';

export type { Plate };

type FactsRecipe = Pick<Recipe, 'total_min' | 'difficulty' | 'kcal_per_serving' | 'protein_g_per_serving'>;

/**
 * Time, effort, kcal, protein as StatPills, the plate's numbers when known:
 * the same asset on the recipe page and every recipe card. `max` 3 leaves the kcal out.
 */
export function RecipeFacts({ recipe, plate, max = 4 }: { recipe: FactsRecipe; plate?: Plate | null; max?: number }) {
  return (
    <StatPills className="recipe-stats" minutes={recipe.total_min} difficulty={recipe.difficulty}
      kcal={max > 3 ? plate?.kcal ?? recipe.kcal_per_serving : null} protein={plate?.protein_g ?? recipe.protein_g_per_serving} />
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
      <div key={i.id} className="ingredient-row">
        <span className="ingredient-row__qty">{linesAmount(group, catalog?.find(i.name))}</span>
        <span className="ingredient-row__name">
          {ingredientName(i, locale)}
          {notes.length > 0 && <span className="list-row__meta">{notes.join(' · ')}</span>}
        </span>
        {group.some((l) => atHome?.has(l.id)) && <span className="text-sage"><Icon name="home" size={16} label={t('recipe.probablyHome')} /></span>}
      </div>
    );
  };
  const steps = recipeSteps(recipe, locale);
  const anyHome = lines.some((g) => g.some((l) => atHome?.has(l.id)));
  const split = recipe.prep_min != null && recipe.cook_min ? t('recipe.split', { prep: recipe.prep_min, cook: recipe.cook_min }) : null;
  // Rough cost at reference prices: the pot over the portions it makes.
  const cost = portionCost(ingredients, catalog, portions);
  const costText = cost && t(cost.partial ? 'recipe.costPartial' : 'recipe.cost', { price: formatEuros(cost.eur, locale) });

  return (
    <div className="recipe-body">
      {overline && <span className="t-label muted">{overline}</span>}
      <h1 className="t-title-m m-0">{recipeTitle(recipe, locale)}</h1>
      <RecipeFacts recipe={recipe} plate={plate} />
      {(portions != null || cookware.length > 0 || split || costText) && (
        <div className="recipe-body__meta">
          {portions != null && (
            <span className="row">
              <Icon name="people" size={18} strokeWidth={2.5} /> {tn('recipe.servings', portions)}
              {onPortions && <button type="button" className="link-btn" onClick={onPortions}>{t('recipe.splitOpen')}</button>}
            </span>
          )}
          {cookware.length > 0 && <span className="row"><Icon name="pot" size={18} strokeWidth={2.5} /> {cookware.join(' · ')}</span>}
          {split && <span className="row"><Icon name="clock" size={18} strokeWidth={2.5} /> {split}</span>}
          {costText && <span className="row"><Icon name="basket" size={18} strokeWidth={2.5} /> {costText}</span>}
        </div>
      )}

      {lines.length > 0 && (
        <>
          <SectionHeading count={lines.length} action={ingredientsAction}>{t('recipe.ingredients')}</SectionHeading>
          <div className="list ingredient-list">
            {lines.map(ingredientRow)}
          </div>
          {anyHome && <p className="legend text-sage"><Icon name="home" size={14} /> {t('recipe.probablyHome')}</p>}
        </>
      )}

      {steps.length > 0 && (
        <>
          <SectionHeading count={steps.length}>{t('recipe.steps')}</SectionHeading>
          <ol className="list step-list-read">
            {steps.map((s, k) => (
              <li key={k}><span className="step-badge">{k + 1}</span><span>{s}</span></li>
            ))}
          </ol>
        </>
      )}
      {children}
    </div>
  );
}
