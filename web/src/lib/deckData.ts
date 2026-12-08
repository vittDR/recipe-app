// One deck as the deck screens show it (web screens/deck, the native app's
// deck route): its cards, my portions, everyone's progress, my swipes, the
// partners' fits and must-haves. Platform-free: shared by both apps.
import { must, supabase } from '@platform/supabase';
import { loadDiet } from './diet.ts';
import type { Deck, DeckCard, Diet, DeckMemberProgress, MemberPortion, Swipe } from './types.ts';

export interface DeckData {
  deck: Deck;
  cards: DeckCard[];
  portions: Map<string, MemberPortion>;
  progress: DeckMemberProgress[];
  mySwipes: Swipe[];
  /** recipe_id -> user_id -> fits (partners' fits, from member_fits()). */
  fits: Map<string, Map<string, boolean>>;
  /** recipe_id -> partners who made it a must-have (only must-haves are shared mid-deck). */
  partnerMusts: Map<string, string[]>;
  /** This person's diet, for the deck art. */
  diet: Diet;
}

export async function loadDeck(id: string, userId: string): Promise<DeckData> {
  const [deck, cards, portions, progress, swipes, fits, musts, diet] = await Promise.all([
    supabase.from('decks').select('*').eq('id', id).single(),
    supabase.from('deck_cards').select('*, recipe:recipes(*)').eq('deck_id', id).order('position'),
    supabase.from('member_portions').select('recipe_id, kcal, protein_g, servings, fits').eq('deck_id', id).eq('user_id', userId),
    supabase.from('deck_members').select('*').eq('deck_id', id),
    supabase.from('swipes').select('*').eq('deck_id', id).eq('user_id', userId),
    supabase.rpc('member_fits', { p_deck: id }),
    supabase.rpc('partner_musts', { p_deck: id }),
    loadDiet(userId),
  ]);
  const fitMap = new Map<string, Map<string, boolean>>();
  for (const f of (must(fits) ?? []) as { recipe_id: string; user_id: string; fits: boolean }[]) {
    const m = fitMap.get(f.recipe_id) ?? new Map<string, boolean>();
    m.set(f.user_id, f.fits);
    fitMap.set(f.recipe_id, m);
  }
  const partnerMusts = new Map<string, string[]>();
  for (const m of (must(musts) ?? []) as { recipe_id: string; user_id: string }[]) {
    partnerMusts.set(m.recipe_id, [...(partnerMusts.get(m.recipe_id) ?? []), m.user_id]);
  }
  return {
    deck: must(deck) as Deck,
    cards: must(cards) as unknown as DeckCard[],
    portions: new Map((must(portions) as MemberPortion[]).map((p) => [p.recipe_id, p])),
    progress: must(progress) as DeckMemberProgress[],
    mySwipes: must(swipes) as Swipe[],
    fits: fitMap,
    partnerMusts,
    diet,
  };
}
