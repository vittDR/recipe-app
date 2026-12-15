// One deck as the deck screens show it (the app's deck route): its cards, my
// portions, everyone's progress, my swipes, the partners' fits and must-haves;
// each card's ingredients and badge. Platform-free.
import type { ListProposal } from '@logic/groceries.ts';
import { useLive } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { must, supabase } from '@platform/supabase';
import { loadDiet } from './diet.ts';
import { loadProposalsMany } from './listProposals.ts';
import { INGREDIENT_SELECT } from './products.ts';
import type { Deck, DeckCard, Diet, DeckMemberProgress, MemberPortion, RecipeIngredient, Swipe } from './types.ts';
import { groupBy } from './sets.ts';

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

/** Every card's ingredients, and which are probably at home. */
export interface CardDetails {
  ingredients: Map<string, RecipeIngredient[]>;
  atHome: Map<string, Set<string>>;
}

/** The deck's cards' ingredients and what is probably at home, loaded once the deck is. */
/** Each card's ingredients and what's probably at home (the "6 of 9 at home" line). */
export async function loadCardDetails(data: DeckData, householdId: string): Promise<CardDetails> {
  const ids = data.cards.map((c) => c.recipe_id);
  const rows = must(await supabase.from('recipe_ingredients').select(INGREDIENT_SELECT).in('recipe_id', ids).order('position')) as RecipeIngredient[];
  const byRecipe = groupBy(rows, (r) => r.recipe_id);
  const per = ids.map((id) => byRecipe.get(id) ?? []);
  const proposals = await loadProposalsMany(householdId, per);
  const home = (ps: ListProposal<RecipeIngredient>[]) => new Set(ps.filter((p) => !p.add).map((p) => p.ingredient.id));
  return {
    ingredients: new Map(ids.map((id, k) => [id, per[k]])),
    atHome: new Map(ids.map((id, k) => [id, home(proposals[k])])),
  };
}

export function useCardDetails(data: DeckData): CardDetails | null {
  const { household } = useSession();
  return useLive<CardDetails>(`deck-details:${data.deck.id}`, () => loadCardDetails(data, household!.id)).data ?? null;
}

/** The one glass badge a card may carry (a partner's must-have gets the star: `data.partnerMusts.has(id)`). */
export function useCardBadge(card: DeckCard, data: DeckData): string | null {
  const { t } = useI18n();
  const { userId, memberName } = useSession();
  // A partner's must-have says it loudest: "{name} wants this".
  const who = data.partnerMusts.get(card.recipe_id);
  if (who?.length) {
    return who.length === 1
      ? t('swipe.partnerWants', { name: memberName(who[0]) })
      : t('swipe.partnersWant', { names: who.map(memberName).join(' & ') });
  }
  // The deck's tier says it best when it has something to say (logic/deck.ts).
  if (card.reason === 'treat') return t('swipe.treat');
  if (card.reason === 'wildcard') return t('swipe.wildcard');
  if (card.reason === 'season') return t('swipe.inSeason');
  if (card.reason === 'favorite') return t('swipe.favorite');
  if (card.reason === 'adjustable') return t('swipe.adjustable');
  if (card.reason?.startsWith('leans:')) {
    const id = card.reason.slice(6);
    return id === userId ? t('swipe.leansYou') : t('swipe.leansPartner', { name: memberName(id) });
  }
  const shared = data.deck.who_eating.length > 1;
  const fitsMe = data.fits.get(card.recipe_id)?.get(userId!) ?? data.portions.get(card.recipe_id)?.fits;
  if (shared) return card.fits_all ? t('swipe.perfectBoth') : null;
  return fitsMe ? t('swipe.perfectYou') : null;
}
