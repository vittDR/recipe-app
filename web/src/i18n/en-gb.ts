// British English: only the strings that differ from US English (en.ts, the
// source of truth). Everything left out here comes from en.ts.

import type { Dictionary } from './en.ts';

export type DeepPartial<T> = T extends readonly string[] ? T : T extends object ? { [K in keyof T]?: DeepPartial<T[K]> } : T;

export const enGBOverrides: DeepPartial<Dictionary> = {
  household: {
    suggestions: ['Our place 🛋️', 'You + Me = ❤️', 'The flatmates 🔑', 'Home 🏠'],
  },
  macroHelp: {
    extrasTitle: 'A dessert or a starter too?',
    extras: { yes: 'With dessert or starter' },
    extrasOn: 'Leaves about {kcal} kcal for a dessert or a starter.',
  },
  tonight: {
    filters: { proteins: { prawns: 'Prawns' } },
    badges: { favourite: 'Cooked, a favourite' },
  },
  swipe: {
    favorite: 'One of your favourites',
  },
  addToList: {
    subtitle: 'Ticked items go on the shopping list.',
  },
  groceries: {
    aisles: { produce: 'Fruit & veg' },
    createRowHint: 'New item in your catalogue',
    newItemTitle: 'New catalogue item',
    createHelp: 'Saved to your household’s catalogue, so it shows up next time you search.',
    alreadyInCatalog: '“{name}” is already in the catalogue.',
    editCatalog: 'Edit the catalogue',
  },
  quiz: {
    introText: 'We’ll show you a few dishes: say yes, no or make one a favourite. Your answers help us suggest dishes you’ll want to cook.',
  },
  rating: {
    labels: ['Not for us', 'Meh', 'Fine', 'Really good', 'A favourite'],
    favorite: 'Favourite',
    addFavorite: 'Add to favourites',
    removeFavorite: 'Remove from favourites',
    addedFavorite: 'Added to favourites',
    removedFavorite: 'Removed from favourites',
  },
  allergies: {
    chips: { chilli: 'Chilli', coriander: 'Coriander' },
  },
  us: {
    favourites_one: '{count} favourite',
    favourites_other: '{count} favourites',
  },
  notifications: {
    allowOffHint: 'Turn on to hear about decks, results and the shopping list.',
  },
  plan: {
    subtitle: 'The evenings ticked by default each week.',
  },
  admin: {
    title: 'Catalogue',
    entry: 'Edit the catalogue',
    search: 'Search the catalogue',
    base: 'Base catalogue',
  },
  ob: {
    landing: { cards: { padThai: 'Pad Thai with prawns' } },
    pantry: { examples: { baking: 'yeast, cornflour' } },
  },
};
