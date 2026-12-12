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
import korma from '../assets/landing/korma.webp';
import prawnRice from '../assets/landing/prawn-rice.webp';
import teriyakiSalmon from '../assets/landing/teriyaki-salmon.webp';
import turkeyGnocchi from '../assets/landing/turkey-gnocchi.webp';
import type { MessageKey } from '../i18n/core.ts';
import type { Diet } from './types.ts';

/** The landing deck in swipe order; the last one is the match. `bg` is the card's pastel under its name. */
export const LANDING_CARDS: { img: string; bg: string; name: MessageKey; meta: MessageKey; swipe?: 'left' | 'right'; tilt: number }[] = [
  { img: korma, bg: '#fbe6d4', name: 'ob.landing.cards.korma', meta: 'ob.landing.cards.kormaMeta', swipe: 'left', tilt: -3 },
  { img: turkeyGnocchi, bg: '#f6ecd2', name: 'ob.landing.cards.turkeyGnocchi', meta: 'ob.landing.cards.turkeyGnocchiMeta', swipe: 'right', tilt: 2 },
  { img: teriyakiSalmon, bg: '#e2f2e3', name: 'ob.landing.cards.salmon', meta: 'ob.landing.cards.salmonMeta', swipe: 'left', tilt: -1.5 },
  { img: prawnRice, bg: '#dcebf2', name: 'ob.landing.cards.prawnRice', meta: 'ob.landing.cards.prawnRiceMeta', swipe: 'right', tilt: 2.5 },
  { img: crispyGnocchi, bg: '#f7dcd6', name: 'ob.landing.cards.gnocchi', meta: 'ob.landing.cards.gnocchiMeta', tilt: 0 },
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
