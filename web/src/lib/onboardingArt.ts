// The illustrations onboarding shows (platform-free, shared with the native
// app): the landing's self-swiping deck, and the three-card fans of the
// account, taste quiz and done screens.
import croqueMonsieur from '../assets/deck/croque-monsieur.webp';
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
import type { MessageKey } from '../i18n/core.ts';
import type { Diet } from './types.ts';

/** The landing deck in swipe order; the last one is the match. `bg` is the illustration's own pastel. */
export const LANDING_CARDS: { img: string; bg: string; name: MessageKey; meta: MessageKey; swipe?: 'left' | 'right'; tilt: number }[] = [
  { img: croqueMonsieur, bg: '#fbdad1', name: 'ob.landing.cards.croque', meta: 'ob.landing.cards.croqueMeta', swipe: 'left', tilt: -3 },
  { img: greekSalad, bg: '#e2f2e3', name: 'ob.landing.cards.salad', meta: 'ob.landing.cards.saladMeta', swipe: 'right', tilt: 2 },
  { img: steak, bg: '#d9a19b', name: 'ob.landing.cards.steak', meta: 'ob.landing.cards.steakMeta', swipe: 'left', tilt: -1.5 },
  { img: springRolls, bg: '#ceece9', name: 'ob.landing.cards.rolls', meta: 'ob.landing.cards.rollsMeta', swipe: 'right', tilt: 2.5 },
  { img: mushroomRisotto, bg: '#d9aebb', name: 'ob.landing.cards.risotto', meta: 'ob.landing.cards.risottoMeta', tilt: 0 },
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
