// What the "I don't eat" step and Us > Tastes offer in one tap (platform-free,
// shared with the native app).

/** The allergens offered, in this order (the EU's 14 minus the rare ones). */
export const ALLERGENS = ['nuts', 'peanuts', 'milk', 'gluten', 'eggs', 'fish', 'crustaceans', 'soy', 'sesame'];

/** "I don't eat": groups offered as one-tap suggestions, before the items. */
export const NO_EAT_GROUPS = ['pork', 'red_meat', 'cheese', 'cow_milk', 'fish', 'seafood', 'mushrooms', 'chilli'];
/** "I don't eat": one-tap suggestions; only those in the catalogue show. */
export const NO_EAT_ITEMS = ['coriandre', 'olives', 'abats', 'chou-fleur', 'betterave'];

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
