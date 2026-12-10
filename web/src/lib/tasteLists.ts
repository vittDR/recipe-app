// What the "I don't eat" step and Us > Tastes offer in one tap (platform-free,
// shared with the native app).
import type { IconName } from '../components/iconPaths.ts';

/** The allergens offered, in this order (the EU's 14 minus the rare ones). */
export const ALLERGENS = ['nuts', 'peanuts', 'milk', 'gluten', 'eggs', 'fish', 'crustaceans', 'soy', 'sesame'];

/**
 * A one-tap chip of "I don't eat" (and Us > Allergies), mapped onto what
 * already filters decks: allergens (member_allergies), or a never rule on an
 * ingredient group or a catalogue item. Every chip stands on its own: Red
 * meat and Pork can both be on, and nothing shows as "covered".
 */
export interface NoEatChip {
  /** Its label: allergies.chips.<key>. */
  key: 'gluten' | 'lactose' | 'eggs' | 'peanuts' | 'treeNuts' | 'fish' | 'shellfish' | 'soy' | 'sesame'
    | 'redMeat' | 'pork' | 'mushrooms' | 'chilli' | 'coriander' | 'offal';
  icon: IconName;
  /** Allergen keys; Shellfish answers both EU allergens, crustaceans and molluscs. */
  allergens?: string[];
  /** Or an ingredient group the never rule is on. */
  group?: string;
  /** Or a catalogue item, by name (only shown once the catalogue has it). */
  item?: string;
}

/** The nine allergens people ask for most. The rest (and cheese, olives…) are a search away. */
export const NO_EAT_ALLERGIES: NoEatChip[] = [
  { key: 'gluten', icon: 'wheat', allergens: ['gluten'] },
  { key: 'lactose', icon: 'milk', allergens: ['milk'] },
  { key: 'eggs', icon: 'egg', allergens: ['eggs'] },
  { key: 'peanuts', icon: 'peanut', allergens: ['peanuts'] },
  { key: 'treeNuts', icon: 'nut', allergens: ['nuts'] },
  { key: 'fish', icon: 'fish', allergens: ['fish'] },
  { key: 'shellfish', icon: 'shell', allergens: ['crustaceans', 'molluscs'] },
  { key: 'soy', icon: 'soy', allergens: ['soy'] },
  { key: 'sesame', icon: 'seed', allergens: ['sesame'] },
];

/** What people most often skip without being allergic. */
export const NO_EAT_OFTEN: NoEatChip[] = [
  { key: 'redMeat', icon: 'steak', group: 'red_meat' },
  { key: 'pork', icon: 'pig', group: 'pork' },
  { key: 'mushrooms', icon: 'mushroom', group: 'mushrooms' },
  { key: 'chilli', icon: 'chilli', group: 'chilli' },
  { key: 'coriander', icon: 'herb', item: 'coriandre' },
  { key: 'offal', icon: 'organ', item: 'abats' },
];

/** Us > Tastes: catalogue items people often feel strongly about. */
export const TASTE_SUGGESTED = {
  never: ['olives', 'coriandre', 'aubergine', 'céleri', 'fenouil'],
  love: ['pavé de saumon', 'avocat', 'œufs', 'crevettes', 'feta', 'pois chiches', 'pâtes'],
} as const;
/** Us > Tastes: ingredient groups offered first under "Never show me". */
export const TASTE_SUGGESTED_GROUPS = ['pork', 'red_meat', 'cheese', 'cow_milk', 'fish', 'mushrooms', 'chilli'];

/**
 * Us › Preferences, the "I like…" / "I avoid…" sheet: cuisines and kinds of
 * dish offered (recipe tags, tag_catalog names), then the items above.
 */
export const TASTE_CUISINES = ['italian', 'japanese', 'indian', 'mexican', 'thai', 'lebanese', 'chinese', 'greek', 'korean', 'french'];
export const TASTE_DISHES = ['curry', 'risotto', 'stir-fry', 'soup', 'salad', 'burger', 'stew', 'gratin'];
