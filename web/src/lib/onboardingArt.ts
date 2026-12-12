// The illustrations onboarding shows (platform-free, shared with the native
// app): the landing's self-swiping deck, and the three-card fans of the
// account, taste quiz and done screens. The landing deck shows real recipe
// photos from the library (cropped to the card), the fans illustrations.
import greekSalad from '../assets/deck/greek-salad.webp';
import herbOmelette from '../assets/deck/herb-omelette.webp';
import mushroomRisotto from '../assets/deck/mushroom-risotto.webp';
import pasta from '../assets/deck/pasta.webp';
import pokeBowl from '../assets/deck/poke-bowl.webp';
import roastChicken from '../assets/deck/roast-chicken.webp';
import salmon from '../assets/deck/salmon.webp';
import springRolls from '../assets/deck/spring-rolls.webp';
import steak from '../assets/deck/steak.webp';
import tacos from '../assets/deck/tacos.webp';
import crispyGnocchi from '../assets/landing/crispy-gnocchi.webp';
import padThai from '../assets/landing/pad-thai.webp';
import prawnChorizoRice from '../assets/landing/prawn-chorizo-rice.webp';
import salmonBowl from '../assets/landing/salmon-bowl.webp';
import teriyakiChicken from '../assets/landing/teriyaki-chicken.webp';
import type { MessageKey } from '../i18n/core.ts';
import type { Diet } from './types.ts';

/**
 * The landing deck in swipe order; the last one is the match. Real library
 * recipes of 20 to 30 min, with their kcal and protein per serving.
 * `bg` is the card's pastel under its name.
 */
export const LANDING_CARDS: {
  img: string; bg: string; name: MessageKey; meta: MessageKey; kcal: number; protein: number; swipe?: 'left' | 'right'; tilt: number;
}[] = [
  { img: teriyakiChicken, bg: '#fbe6d4', name: 'ob.landing.cards.teriyaki', meta: 'ob.landing.cards.teriyakiMeta', kcal: 745, protein: 46, swipe: 'left', tilt: -3 },
  { img: prawnChorizoRice, bg: '#dcebf2', name: 'ob.landing.cards.prawnRice', meta: 'ob.landing.cards.prawnRiceMeta', kcal: 650, protein: 50, swipe: 'right', tilt: 2 },
  { img: padThai, bg: '#f6ecd2', name: 'ob.landing.cards.padThai', meta: 'ob.landing.cards.padThaiMeta', kcal: 793, protein: 55, swipe: 'left', tilt: -1.5 },
  { img: salmonBowl, bg: '#e2f2e3', name: 'ob.landing.cards.salmon', meta: 'ob.landing.cards.salmonMeta', kcal: 688, protein: 44, swipe: 'right', tilt: 2.5 },
  { img: crispyGnocchi, bg: '#f7dcd6', name: 'ob.landing.cards.gnocchi', meta: 'ob.landing.cards.gnocchiMeta', kcal: 577, protein: 38, tilt: 0 },
];

/** A fan of three cards: left, right, then the one in front. */
export type Fan = [string, string, string];

/** Account (03): a fan of three dishes. */
export const ACCOUNT_FAN: Fan = [pokeBowl, roastChicken, mushroomRisotto];

/** Taste quiz intro. */
export const QUIZ_FAN: Fan = [pokeBowl, tacos, pasta];

/** Done (12), matching what this person eats: salmon in front, unless vegetarian. */
export const DONE_FAN: Record<Diet, Fan> = {
  everything: [steak, herbOmelette, salmon],
  flexitarian: [mushroomRisotto, herbOmelette, salmon],
  pescatarian: [pokeBowl, herbOmelette, salmon],
  vegetarian: [greekSalad, herbOmelette, mushroomRisotto],
  vegan: [springRolls, pasta, mushroomRisotto],
};
