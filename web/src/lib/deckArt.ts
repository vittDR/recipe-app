import burger from '../assets/deck/burger.webp';
import croqueMonsieur from '../assets/deck/croque-monsieur.webp';
import curry from '../assets/deck/curry.webp';
import greekSalad from '../assets/deck/greek-salad.webp';
import herbOmelette from '../assets/deck/herb-omelette.webp';
import mushroomRisotto from '../assets/deck/mushroom-risotto.webp';
import pasta from '../assets/deck/pasta.webp';
import pizza from '../assets/deck/pizza.webp';
import pokeBowl from '../assets/deck/poke-bowl.webp';
import roastChicken from '../assets/deck/roast-chicken.webp';
import salmon from '../assets/deck/salmon.webp';
import scallops from '../assets/deck/scallops.webp';
import shakshuka from '../assets/deck/shakshuka.webp';
import springRolls from '../assets/deck/spring-rolls.webp';
import steak from '../assets/deck/steak.webp';
import stirFry from '../assets/deck/stir-fry.webp';
import tacos from '../assets/deck/tacos.webp';
import type { Diet, Mood } from './types.ts';

/** Illustrated recipe cards for the deck fans (Tonight, no match), by the colour of the card. */
const CARDS = {
  pasta: [pasta, 'green'],
  pizza: [pizza, 'yellow'],
  stirFry: [stirFry, 'cream'],
  tacos: [tacos, 'pink'],
  salmon: [salmon, 'blue'],
  shakshuka: [shakshuka, 'teal'],
  curry: [curry, 'lilac'],
  burger: [burger, 'peach'],
  steak: [steak, 'rose'],
  mushroomRisotto: [mushroomRisotto, 'mauve'],
  scallops: [scallops, 'blue'],
  roastChicken: [roastChicken, 'peach'],
  greekSalad: [greekSalad, 'green'],
  pokeBowl: [pokeBowl, 'lilac'],
  springRolls: [springRolls, 'teal'],
  herbOmelette: [herbOmelette, 'yellow'],
  croqueMonsieur: [croqueMonsieur, 'pink'],
} as const;
type Card = keyof typeof CARDS;

/** The magic trick's dish card (the deal loader): always the poke bowl, as in the handoff. */
export const TRICK_DISH: string = pokeBowl;

/** What each card shows, for the diets: meat, fish (or seafood), or neither. */
const MEAT: Card[] = ['burger', 'croqueMonsieur', 'roastChicken', 'steak', 'tacos'];
const FISH: Card[] = ['salmon', 'scallops', 'pokeBowl'];
/** Meat-free cards that still show eggs or dairy: kept from vegans. */
const NOT_VEGAN: Card[] = ['herbOmelette', 'shakshuka', 'pizza', 'greekSalad'];

/**
 * The cards a diet can be shown: no meat for pescatarians, neither meat nor
 * fish for vegetarians, nor eggs or cheese for vegans. Flexitarians see
 * meat only when nothing else fits.
 */
function dietCards(diet: Diet): { ok: Card[]; last: Card[] } {
  const all = Object.keys(CARDS) as Card[];
  const meat = (c: Card) => MEAT.includes(c);
  if (diet === 'vegetarian') return { ok: all.filter((c) => !meat(c) && !FISH.includes(c)), last: [] };
  if (diet === 'vegan') return { ok: all.filter((c) => !meat(c) && !FISH.includes(c) && !NOT_VEGAN.includes(c)), last: [] };
  if (diet === 'pescatarian') return { ok: all.filter((c) => !meat(c)), last: [] };
  if (diet === 'flexitarian') return { ok: all.filter((c) => !meat(c)), last: MEAT };
  return { ok: all, last: [] };
}

/**
 * The cards that look like each mood; a card can suit several. A mood with
 * fewer cards than a fan needs is topped up from the others.
 */
const MOOD_ART: Record<Exclude<Mood, 'any'>, Card[]> = {
  comfort: ['pasta', 'pizza', 'curry', 'burger', 'shakshuka', 'croqueMonsieur'],
  light: ['salmon', 'stirFry', 'greekSalad', 'pokeBowl', 'springRolls'],
  healthy: ['pokeBowl', 'greekSalad', 'salmon', 'stirFry', 'springRolls'],
  quick: ['stirFry', 'tacos', 'shakshuka', 'herbOmelette', 'croqueMonsieur'],
  fancy: ['steak', 'mushroomRisotto', 'scallops', 'roastChicken'],
};

/** A seeded PRNG: FNV-1a hash of the seed, then mulberry32. */
function seeded(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * `n` different cards for a mood, most fitting first (put it in front), and
 * no two of one colour while another card can stand in. Only cards that suit
 * the viewer's diet (a vegetarian never sees a steak). Picked from a seed
 * so a screen keeps the same cards across live refreshes and only changes
 * when the seed or mood does (a new day, a new deck).
 */
export function pickDeckArt(seed: string, n: number, mood: Mood | null = 'any', diet: Diet = 'everything'): string[] {
  const random = seeded(seed);
  const { ok, last } = dietCards(diet);
  const fits = !mood || mood === 'any' ? ok : MOOD_ART[mood].filter((c) => ok.includes(c));
  const order = [...shuffle(fits, random), ...shuffle(ok.filter((c) => !fits.includes(c)), random), ...shuffle(last, random)];
  const colours = new Set<string>();
  const picked: Card[] = [];
  for (const c of order) {
    if (picked.length === n) break;
    if (colours.has(CARDS[c][1])) continue;
    picked.push(c);
    colours.add(CARDS[c][1]);
  }
  // Fewer colours than cards: allow repeats rather than show too few.
  for (const c of order) if (picked.length < n && !picked.includes(c)) picked.push(c);
  return picked.map((c) => CARDS[c][0]);
}
