import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { AddToListSheet, loadProposals } from '../../components/AddToListSheet.tsx';
import { Icon } from '../../components/Icon.tsx';
import { RecipeFacts } from '../../components/RecipeBody.tsx';
import { AvatarPair, Button, imageStyle, ListRow, RecipeThumb, recipeEmoji, Sheet, SheetHeader, toast } from '../../components/ui.tsx';
import { useI18n } from '../../i18n/index.tsx';
import { todayIn, useLive } from '../../lib/hooks.ts';
import { eveningPath } from '../../lib/plan.ts';
import { recipeTitle } from '../../lib/recipeText.ts';
import { useSession } from '../../lib/session.tsx';
import { deckTable, fetchPortion, type Portion } from '../../lib/portion.ts';
import { INGREDIENT_SELECT } from '../../lib/products.ts';
import { must, supabase } from '../../lib/supabase.ts';
import type { Recipe, RecipeIngredient } from '../../lib/types.ts';
import type { DeckData } from '../../lib/deckData.ts';

/** Confetti around the title: positions and colours are decoration only. */
const CONFETTI = [
  { l: 22, t: 70, w: 10, h: 18, c: 'var(--accent)', r: -24 },
  { l: 60, t: 40, w: 8, h: 8, c: 'var(--star)', round: true },
  { l: 350, t: 52, w: 9, h: 16, c: 'var(--sage-strong)', r: 32 },
  { l: 318, t: 30, w: 10, h: 10, c: 'var(--accent-dash)', round: true },
  { l: 12, t: 150, w: 8, h: 14, c: 'var(--star)', r: 18 },
  { l: 368, t: 140, w: 8, h: 14, c: 'var(--accent)', r: -40 },
  { l: 196, t: 26, w: 7, h: 7, c: 'var(--iris)', round: true },
  { l: 120, t: 20, w: 9, h: 9, c: 'var(--sage-strong)', round: true },
];

/**
 * The match moment. × goes to the decided home: nothing forces cooking now.
 * The main action sends what isn't at home to the list.
 */
export function MatchView({ data }: { data: DeckData }) {
  const { t, tn, locale } = useI18n();
  const { userId, household, memberName, memberColor } = useSession();
  const navigate = useNavigate();
  const recipeId = data.deck.matched_recipe_id!;
  const home = eveningPath(data.deck.for_date, todayIn(household!.timezone));
  const card = data.cards.find((c) => c.recipe_id === recipeId);
  const [sheet, setSheet] = useState(false);
  const [others, setOthers] = useState(false);
  const { data: match, error: matchError } = useLive<{
    recipe: Recipe; ingredients: RecipeIngredient[]; portion: Portion | null; matches: string[]; missing: number; mutual: boolean; mealId: string | null;
  }>(`match:${data.deck.id}:${recipeId}`, async () => {
    const [r, ings, m, meal] = await Promise.all([
      card ? Promise.resolve({ data: card.recipe, error: null }) : supabase.from('recipes').select('*').eq('id', recipeId).single(),
      supabase.from('recipe_ingredients').select(INGREDIENT_SELECT).eq('recipe_id', recipeId).order('position'),
      supabase.rpc('deck_matches', { p_deck: data.deck.id }),
      supabase.from('meals').select('id').eq('deck_id', data.deck.id).maybeSingle(),
    ]);
    const recipe = must(r) as Recipe;
    const ingredients = must(ings) as RecipeIngredient[];
    const [proposals, portion] = await Promise.all([
      loadProposals(household!.id, ingredients),
      fetchPortion(recipe, ingredients, deckTable(data.deck)),
    ]);
    const matches = ((must(m) ?? []) as { recipe_id: string }[]).map((x) => x.recipe_id);
    return {
      recipe,
      ingredients,
      portion,
      matches,
      missing: proposals.filter((x) => x.add).length,
      mealId: (must(meal) as { id: string } | null)?.id ?? null,
      // A recipe everyone said yes to; otherwise it came out of the tie-break.
      mutual: data.deck.who_eating.length === 1 || matches.includes(recipeId),
    };
  });
  // Not loaded (offline): the card's recipe still shows; say the rest couldn't load.
  useEffect(() => { if (matchError && !match) toast(t('app.error')); }, [matchError, match, t]);
  const recipe = match?.recipe ?? card?.recipe ?? null;
  const portion = match?.portion ?? null;
  const listMeals = useMemo(() => (match ? [{ recipe: match.recipe, ingredients: match.ingredients, potServings: match.portion?.pot_servings, potFactors: match.portion?.pot_factors, mealId: match.mealId ?? undefined }] : []), [match]);

  const eaters = [userId!, ...data.deck.who_eating.filter((u) => u !== userId)];
  // Everyone's other yeses, best deck score first (deck_matches), from the deck's own cards.
  const otherMatches = (match?.matches ?? []).filter((id) => id !== recipeId)
    .map((id) => data.cards.find((c) => c.recipe_id === id)?.recipe)
    .filter((r): r is Recipe => !!r);
  const choose = async (id: string) => {
    setOthers(false);
    const { error } = await supabase.rpc('choose_match', { p_deck: data.deck.id, p_recipe: id });
    // meal_changed: that evening's dinner was replaced by hand since the match; it stays.
    if (error) toast(t(error.message.includes('meal_changed') ? 'match.mealChanged' : 'app.saveFailed'));
  };
  const said = !match || match.mutual
    ? eaters.length === 1 ? t('match.youYes') : eaters.length === 2 ? t('match.bothYes') : t('match.allYes')
    : t('match.pickedTogether');

  if (!recipe) return null;
  return (
    <main className="screen moment">
      {CONFETTI.map((c, k) => (
        <span key={k} className="confetti" aria-hidden style={{
          left: `${(c.l / 390) * 100}%`, top: c.t, width: c.w, height: c.h, background: c.c,
          transform: c.r ? `rotate(${c.r}deg)` : undefined, borderRadius: c.round ? '50%' : 2,
        }} />
      ))}
      <button type="button" className="icon-btn icon-btn--filled moment__close" aria-label={t('app.close')} onClick={() => navigate(home)}>
        <Icon name="x" />
      </button>

      <div className="moment__head">
        <span className="row t-callout muted">
          <AvatarPair people={eaters.map((id) => ({ id, name: memberName(id), color: memberColor(id) }))} /> {said}
        </span>
        <h1 className="t-title-l m-0">{t('match.decided')}</h1>
      </div>

      <article className="card card--flush match-card">
        <div className="match-card__photo" style={imageStyle(recipe.image_path)}>
          {!imageStyle(recipe.image_path) && <span aria-hidden>{recipeEmoji(recipe.title, recipe.tags)}</span>}
        </div>
        <div className="match-card__body">
          <h2 className="t-title-s m-0">{recipeTitle(recipe, locale)}</h2>
          <RecipeFacts recipe={recipe} plate={portion} max={3} />
        </div>
      </article>

      <div className="moment__actions">
        {match && match.missing === 0 && <p className="t-callout text-sage m-0 center">{t('match.nothingMissing')}</p>}
        {match && match.missing > 0 && (
          <Button block onClick={() => setSheet(true)}><Icon name="basket" /> {t('match.addIngredients')}</Button>
        )}
        <Button block variant="secondary" onClick={() => navigate(`/recipes/${recipe.id}`)}>{t('match.viewRecipe')}</Button>
        {otherMatches.length > 0 && (
          <Button variant="text" onClick={() => setOthers(true)}>{tn('match.other', otherMatches.length)}</Button>
        )}
      </div>

      {/* Once the groceries are sorted, the evening is decided: back to Ce soir. */}
      <AddToListSheet open={sheet} onClose={() => setSheet(false)} onAdded={() => navigate(home)} meals={listMeals} />

      <Sheet open={others} onClose={() => setOthers(false)} label={t('match.otherTitle')}>
        <SheetHeader title={t('match.otherTitle')} subtitle={t('match.otherSubtitle')} />
        <div className="list">
          {otherMatches.map((r) => (
            <ListRow key={r.id} onClick={() => void choose(r.id)} chevron={false}
              icon={<span className="row-thumb"><RecipeThumb recipe={r} /></span>} title={recipeTitle(r, locale)} />
          ))}
        </div>
      </Sheet>
    </main>
  );
}
