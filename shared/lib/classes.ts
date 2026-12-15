// Recipe classification (logic/classify.ts) in the app's language: the tags
// on the recipe page.
import type { RecipeClassification } from '@logic/classify.ts';
import type { DietClass } from '@logic/ingredients.ts';
import type { MessageKey, useI18n } from '@platform/i18n';

type T = ReturnType<typeof useI18n>['t'];

/**
 * The few things shown as tags on a recipe: diet, then health and mood.
 * Everything else the classification knows (protein, dish, sauce, heat…)
 * feeds the deck, and time, difficulty and protein have their own facts.
 */
export function visibleTags(c: RecipeClassification, dietClass: DietClass, t: T): string[] {
  return [...new Set([
    ...(dietClass === 'veg' ? [t('tastes.vegetarian')] : dietClass === 'fish' ? [t('recipes.fish')] : []),
    ...c.nutrition_goals.map((g) => t(`classes.goal.${g}` as MessageKey)),
    ...c.meal_intents.filter((i) => i !== 'everyday').map((i) => t(`classes.intent.${i}` as MessageKey)),
  ])];
}
