// A recipe's title and steps in the reader's language: its own text when it's
// written in that language, else the translation, else the original.
import type { Recipe } from './types.ts';

type Texts = Pick<Recipe, 'title'> & Partial<Pick<Recipe, 'steps' | 'language' | 'translations'>>;

const translation = (r: Texts, locale: string) => (r.language === locale ? undefined : r.translations?.[locale]);

export function recipeTitle(r: Texts, locale: string): string {
  return translation(r, locale)?.title || r.title;
}

export function recipeSteps(r: Texts, locale: string): string[] {
  const steps = translation(r, locale)?.steps;
  return steps?.length ? steps : r.steps ?? [];
}

/** Every title the recipe has, for search in any language. */
export function allTitles(r: Texts): string[] {
  return [r.title, ...Object.values(r.translations ?? {}).flatMap((t) => (t ? [t.title] : []))];
}

/** Emoji placeholder for recipes without a photo, stable per title. */
export function recipeEmoji(title: string, tags: string[] = []): string {
  const t = `${title} ${tags.join(' ')}`.toLowerCase();
  const table: [RegExp, string][] = [
    [/curry|dal|dahl/, '🍛'], [/taco|burrito|mexic/, '🌮'], [/pasta|linguine|spaghetti|pâtes|penne/, '🍝'],
    [/salmon|saumon|cod|cabillaud|fish|poisson/, '🐟'], [/prawn|crevette|shrimp/, '🍤'], [/soup|soupe/, '🍲'],
    [/salad|salade|bowl/, '🥗'], [/egg|œuf|oeuf|omelette|shakshuka/, '🍳'], [/chicken|poulet/, '🍗'],
    [/beef|bœuf|boeuf|steak/, '🥩'], [/pork|porc/, '🥓'], [/tofu|noodle|nouille|stir/, '🥢'],
    [/pizza/, '🍕'], [/burger/, '🍔'], [/rice|riz|risotto/, '🍚'], [/veg|légume|au four|oven/, '🥘'],
  ];
  return table.find(([re]) => re.test(t))?.[1] ?? '🍽️';
}

/** A part of the dish ("Garlic sauce", "Turmeric rice") in the reader's language. */
export function componentName(r: Pick<Recipe, 'components'>, index: number, locale: string): string {
  const names = r.components?.[index] ?? {};
  return names[locale] ?? names.en ?? Object.values(names)[0] ?? '';
}
