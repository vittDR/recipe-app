// What the "I don't eat" step and Us > Tastes offer in one tap (platform-free,
// shared with the native app).
import type { Region } from '@logic/region.ts';
import type { IconName } from '../components/iconPaths.ts';

/** The allergens offered, in this order (the EU's 14 minus the rare ones). */
export const ALLERGENS = ['nuts', 'peanuts', 'milk', 'gluten', 'eggs', 'fish', 'crustaceans', 'soy', 'sesame'];
/** The US's nine major allergens, in the FDA's order (wheat, not gluten). */
export const US_ALLERGENS = ['milk', 'eggs', 'fish', 'crustaceans', 'nuts', 'peanuts', 'wheat', 'soy', 'sesame'];
/** The allergens a region's screens offer in one tap. */
export const allergensFor = (region: Region | null | undefined) => (region === 'us' ? US_ALLERGENS : ALLERGENS);

/**
 * A one-tap chip of "I don't eat" (and Us > Allergies), mapped onto what
 * already filters decks: allergens (member_allergies), or a never rule on an
 * ingredient group or a catalogue item. Every chip stands on its own: Red
 * meat and Pork can both be on, and nothing shows as "covered".
 */
export interface NoEatChip {
  /** Its label: allergies.chips.<key>. */
  key: 'gluten' | 'wheat' | 'lactose' | 'milk' | 'eggs' | 'peanuts' | 'treeNuts' | 'fish' | 'shellfish' | 'soy' | 'sesame'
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

/** The US's nine, in the FDA's order and words: milk (not lactose), wheat (not gluten). */
export const US_NO_EAT_ALLERGIES: NoEatChip[] = [
  { key: 'milk', icon: 'milk', allergens: ['milk'] },
  { key: 'eggs', icon: 'egg', allergens: ['eggs'] },
  { key: 'fish', icon: 'fish', allergens: ['fish'] },
  { key: 'shellfish', icon: 'shell', allergens: ['crustaceans', 'molluscs'] },
  { key: 'treeNuts', icon: 'nut', allergens: ['nuts'] },
  { key: 'peanuts', icon: 'peanut', allergens: ['peanuts'] },
  { key: 'wheat', icon: 'wheat', allergens: ['wheat'] },
  { key: 'soy', icon: 'soy', allergens: ['soy'] },
  { key: 'sesame', icon: 'seed', allergens: ['sesame'] },
];

/** The allergy chips of a region's "I don't eat" step. */
export const noEatAllergiesFor = (region: Region | null | undefined) => (region === 'us' ? US_NO_EAT_ALLERGIES : NO_EAT_ALLERGIES);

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

/** A group of chips on the "I like…" / "I avoid…" sheet (its label: us.<key>). */
export interface TasteSection {
  key: 'proteins' | 'vegetables' | 'pantry';
  /** Ingredient groups (ingredient_groups.key), offered first. */
  groups: string[];
  /** Catalogue items, by name (only shown once the catalogue has them). */
  items: string[];
}

/**
 * Us › Preferences, the "I like…" / "I avoid…" sheet: ingredients only, in
 * three groups, the popular ones people feel strongly about.
 */
export const TASTE_SECTIONS: Record<'love' | 'never', TasteSection[]> = {
  love: [
    { key: 'proteins', groups: ['poultry', 'fish', 'seafood'],
      items: ['pavé de saumon', 'crevettes', 'steak de bœuf', 'agneau', 'chorizo', 'œufs', 'tofu'] },
    { key: 'vegetables', groups: ['mushrooms'],
      items: ['avocat', 'patate douce', 'courgette', 'aubergine', 'brocoli', 'épinards', 'poivron', 'butternut', 'tomates cerises', 'asperges'] },
    { key: 'pantry', groups: ['cheese', 'legumes', 'chilli'],
      items: ['pâtes', 'riz', 'gnocchis', 'feta', 'mozzarella', 'fromage de chèvre', 'halloumi', 'pois chiches', 'lait de coco', 'pesto'] },
  ],
  never: [
    { key: 'proteins', groups: ['pork', 'red_meat', 'poultry', 'fish', 'seafood', 'eggs'],
      items: ['abats', 'lardons', 'tofu'] },
    { key: 'vegetables', groups: ['mushrooms', 'onions', 'garlic'],
      items: ['aubergine', 'poivron', 'courgette', 'céleri', 'fenouil', 'betterave', 'choux de Bruxelles', 'coriandre'] },
    { key: 'pantry', groups: ['cheese', 'cow_milk', 'chilli', 'legumes', 'alcohol'],
      items: ['olives', 'câpres', 'anchois', 'fromage bleu', 'fromage de chèvre', 'lait de coco'] },
  ],
};

/** Where a saved group the lists above don't offer goes (else Pantry & other). */
export const TASTE_GROUP_SECTION: Record<string, TasteSection['key']> = {
  pork: 'proteins', beef: 'proteins', lamb: 'proteins', red_meat: 'proteins', poultry: 'proteins',
  fish: 'proteins', seafood: 'proteins', eggs: 'proteins',
  mushrooms: 'vegetables', onions: 'vegetables', garlic: 'vegetables',
};
