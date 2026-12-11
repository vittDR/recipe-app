// Swiping a deck (the native app's features/tonight/Swipe.tsx is the
// reference): one card on top, the next peeking behind. The order, the
// save/undo queue, the card details and badges are shared (lib/swipeQueue.ts,
// lib/deckData.ts); this screen brings the pointer drag and the CSS animation.
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { Icon } from '../../components/Icon.tsx';
import { RecipeFacts } from '../../components/RecipeBody.tsx';
import { RecipeView } from '../../components/RecipeView.tsx';
import { AvatarPair, TabHeader, imageStyle, photoUrl, recipeEmoji, toast } from '../../components/ui.tsx';
import { useI18n } from '../../i18n/index.tsx';
import { todayIn } from '../../lib/hooks.ts';
import { useEveningName } from '../../lib/plan.ts';
import { groupIngredients } from '../../lib/products.ts';
import { recipeTitle } from '../../lib/recipeText.ts';
import { useSession } from '../../lib/session.tsx';
import { stampOpacity, SWIPE_UP, SWIPE_X, useSwipeDeck, verdictFor } from '../../lib/swipeQueue.ts';
import type { DeckCard, Verdict } from '../../lib/types.ts';
import { type CardDetails, type DeckData, useCardBadge, useCardDetails } from '../../lib/deckData.ts';
import { DEAL, dealtDeck, dealtHero, dealtKind, type DealtCard } from '../../lib/dealLoader.ts';
import { useReducedMotion } from '../../lib/dealWeb.ts';
import { CardBack, DealRest } from './DealLoader.tsx';

/** Moved less than this (px) between press and release: a tap, which opens the card. */
export const TAP = 8;

/** The badge: a partner's must-have gets the star. */
function Badge({ card, data, className = '' }: { card: DeckCard; data: DeckData; className?: string }) {
  const badge = useCardBadge(card, data);
  if (!badge) return null;
  return data.partnerMusts.has(card.recipe_id)
    ? <span className={`glass-badge glass-badge--star ${className}`}><Icon name="star" filled size={14} />{badge}</span>
    : <span className={`glass-badge ${className}`}><span className="dot" />{badge}</span>;
}

function CardFace({ card, data, details, drag }: {
  card: DeckCard; data: DeckData; details: CardDetails | null; drag?: { dx: number; dy: number };
}) {
  const { t, locale } = useI18n();
  const r = card.recipe;
  const portion = data.portions.get(card.recipe_id);
  const plate = portion?.kcal != null ? { kcal: portion.kcal, protein_g: portion.protein_g ?? 0 } : null;
  const lines = details ? groupIngredients(details.ingredients.get(card.recipe_id) ?? []) : [];
  const home = details?.atHome.get(card.recipe_id);
  const homeCount = home ? lines.filter((g) => g.some((l) => home.has(l.id))).length : 0;

  const { yes, pass, must: mustHave } = stampOpacity(drag);

  return (
    <>
      <div className="swipe-card__photo" style={imageStyle(r.image_path)}>
        {!imageStyle(r.image_path) && <span aria-hidden>{recipeEmoji(r.title, r.tags)}</span>}
        <Badge card={card} data={data} />
      </div>
      <div className="swipe-card__body">
        <h2 className="t-title-s m-0">{recipeTitle(r, locale)}</h2>
        <RecipeFacts recipe={r} plate={plate} />
        {homeCount > 0 && (
          <span className="row text-sage t-callout swipe-card__home">
            <Icon name="home" size={18} /> {t('swipe.atHome', { home: homeCount, n: lines.length })}
          </span>
        )}
      </div>
      <span className="swipe-card__stamp swipe-card__stamp--yes" style={{ opacity: yes }}>{t('swipe.yes')}</span>
      <span className="swipe-card__stamp swipe-card__stamp--pass" style={{ opacity: pass }}>{t('swipe.pass')}</span>
      <span className="swipe-card__stamp swipe-card__stamp--must" style={{ opacity: mustHave }}>{t('swipe.must')}</span>
    </>
  );
}

/** Undo, pass, like, indispensable: the same row under the card and over the expanded recipe (and the taste quiz's). */
export function Actions({ onDecide, onUndo, canUndo }: { onDecide: (v: Verdict) => void; onUndo: () => void; canUndo: boolean }) {
  const { t } = useI18n();
  return (
    <div className="swipe-actions">
      <button type="button" className="swipe-btn swipe-btn--small" aria-label={t('swipe.undo')} disabled={!canUndo} onClick={onUndo}>
        <Icon name="undo" size={20} />
      </button>
      <button type="button" className="swipe-btn" aria-label={t('swipe.pass')} onClick={() => onDecide('pass')}>
        <Icon name="x" size={26} strokeWidth={2.4} />
      </button>
      <button type="button" className="swipe-btn swipe-btn--like" aria-label={t('swipe.yes')} onClick={() => onDecide('yes')}>
        <Icon name="heart" filled size={28} />
      </button>
      <button type="button" className="swipe-btn swipe-btn--small swipe-btn--star" aria-label={t('swipe.must')} onClick={() => onDecide('must')}>
        <Icon name="star" filled size={20} />
      </button>
    </div>
  );
}

/** Where a card ends up when it leaves for a verdict: the way it was dragged, or straight out. */
export function offFor(verdict: Verdict, drag: { dx: number; dy: number } | null) {
  const w = window.innerWidth;
  const h = window.innerHeight;
  if (verdict === 'must') return { x: drag?.dx ?? 0, y: -h * 1.15, r: 0 };
  const sign = verdict === 'yes' ? 1 : -1;
  const x = sign * (w * 1.15 + 120);
  // Keep the angle of the throw, a little upward when there was none.
  const y = drag && Math.abs(drag.dx) > 1 ? Math.max(-h / 2, Math.min(h / 2, (drag.dy * x) / drag.dx)) : -40;
  return { x, y, r: sign * 22 };
}

type Role = 'top' | 'peek' | 'leaving';

/**
 * `dealt`: this deck was just dealt here, so the screen opens on the deal
 * loader's reveal (DealLoader.tsx): the deck's top card grows and flips over
 * into the first card, the one behind tucks in, the rest rises in.
 */
/** The reveal's hero starts on the loader's top card: its place (from the deck's centre) and size. */
function revealFrom(c: DealtCard): CSSProperties {
  return {
    left: `calc(50% + ${c.x - c.width / 2}px)`, top: `calc(var(--deal-mid) + ${c.y - c.height / 2}px)`, width: c.width, height: c.height,
  };
}

export function SwipeView({ data, onDone, dealt = false }: { data: DeckData; onDone: () => Promise<void>; dealt?: boolean }) {
  const { t, locale } = useI18n();
  const { userId, household, partners, memberName, memberColor } = useSession();
  const eveningName = useEveningName();
  const details = useCardDetails(data);
  const { remaining, top, total, done, leaving, returning, landed, expanded, setExpanded, decide: send, undo, canUndo } = useSwipeDeck(data, {
    onDone,
    onError: () => toast(t('app.error')),
    onDecide: (verdict) => navigator.vibrate?.(verdict === 'must' ? [8, 40, 14] : 10),
    onUndo: () => navigator.vibrate?.(8),
  });
  const [drag, setDrag] = useState<{ dx: number; dy: number } | null>(null);
  // Where the leaving card goes, and where it was let go (a must-have lifts from there).
  const [leaveAt, setLeaveAt] = useState<{ x: number; y: number; r: number; from: { dx: number; dy: number } } | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const reduced = useReducedMotion();
  const [revealing, setRevealing] = useState(dealt);
  useEffect(() => {
    if (!revealing) return;
    const timer = setTimeout(() => setRevealing(false), reduced ? DEAL.calmFade : DEAL.reveal);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // The card that tucks in behind the revealed one: it keeps its entrance until it comes to the top.
  const [tuckId] = useState(() => (dealt ? remaining[1]?.recipe_id ?? null : null));
  const hero = revealing && !reduced ? top : null;
  // Opened from Ce soir (Start / Continue swiping): the cards come up into place, the rest rises after them.
  const [entering] = useState(() => !dealt && !reduced);

  // A choice (or undo) made on the recipe page waits for it to slide down, then the card goes.
  const [closing, setClosing] = useState(false);
  const afterClose = useRef<(() => void) | null>(null);
  const finishClose = () => {
    const run = afterClose.current;
    afterClose.current = null;
    setClosing(false);
    setExpanded(false);
    run?.();
  };
  const closeThen = (run: (() => void) | null) => {
    if (closing) return;
    afterClose.current = run;
    if (reduced) finishClose();
    else setClosing(true);
  };

  // Fetch every card's photo up front, so each card shows at once when it comes to the top.
  useEffect(() => {
    for (const c of data.cards) {
      const url = photoUrl(c.recipe.image_path);
      if (url) new Image().src = url;
    }
  }, [data.cards]);

  const decide = (verdict: Verdict) => {
    if (!send(verdict)) return;
    setLeaveAt({ from: drag ?? { dx: 0, dy: 0 }, ...offFor(verdict, drag) });
    setDrag(null);
  };

  const onPointerDown = (e: ReactPointerEvent) => {
    if (leaving) return;
    landed();
    start.current = { x: e.clientX, y: e.clientY };
    (e.target as Element).setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: ReactPointerEvent) => {
    if (!start.current) return;
    setDrag({ dx: e.clientX - start.current.x, dy: e.clientY - start.current.y });
  };
  const onPointerUp = () => {
    if (!start.current) return;
    start.current = null;
    if (!drag || (Math.abs(drag.dx) < TAP && Math.abs(drag.dy) < TAP)) {
      setDrag(null);
      if (!closing) setExpanded(true);
      return;
    }
    const verdict = verdictFor(drag.dx, drag.dy);
    if (verdict) decide(verdict);
    else setDrag(null);
  };

  // How far the top card is towards a verdict, 0..1: the card behind rises with it.
  const pull = drag ? Math.min(1, Math.max(Math.abs(drag.dx) / SWIPE_X, -drag.dy / SWIPE_UP, 0)) : 0;

  const cardStyle = (id: string, role: Role): CSSProperties | undefined => {
    if (role === 'leaving' && leaving && leaveAt) {
      if (leaving.verdict === 'must') {
        return { '--fx': `${leaveAt.from.dx}px`, '--fy': `${leaveAt.from.dy}px`, '--fr': `${leaveAt.from.dx / 20}deg` } as CSSProperties;
      }
      return { transform: `translate(${leaveAt.x}px, ${leaveAt.y}px) rotate(${leaveAt.r}deg)` };
    }
    if (role === 'top' && drag && id === top?.recipe_id) {
      return { transform: `translate(${drag.dx}px, ${drag.dy}px) rotate(${drag.dx / 20}deg)` };
    }
    if (role === 'top' && returning?.id === id) {
      const back = offFor(returning.verdict, null);
      return { '--fx': `${back.x}px`, '--fy': `${back.y}px`, '--fr': `${back.r}deg` } as CSSProperties;
    }
    if (role === 'peek' && pull > 0) {
      return { transform: `translateY(${10 - 6 * pull}px) scale(${0.95 + 0.03 * pull})` };
    }
    return undefined;
  };

  const people = [userId!, ...partners.map((p) => p.user_id)].filter((id) => data.deck.who_eating.includes(id))
    .map((id) => ({ id, name: memberName(id), color: memberColor(id) }));

  // While a card leaves, the next one is already rising into its place and a new one slides in behind.
  const stack = remaining.slice(0, leaving ? 3 : 2).map((card, k): [DeckCard, Role] =>
    [card, k === 0 ? (leaving ? 'leaving' : 'top') : k === 1 && leaving ? 'top' : 'peek']);
  // The stamp a card leaves with, even when a button sent it.
  const leaveTilt = leaving && (leaving.verdict === 'must' ? { dx: 0, dy: -SWIPE_UP }
    : { dx: leaving.verdict === 'yes' ? SWIPE_X : -SWIPE_X, dy: 0 });

  const progress = t('swipe.progress', { n: Math.min(done + 1, total), total });

  return (
    <main className={`screen swipe-screen${revealing ? (reduced ? ' swipe-screen--calm' : ' swipe-screen--reveal') : entering ? ' swipe-screen--enter' : ''}`}>
      <TabHeader overline={hero ? <span className="deal-over"><span>{dealtKind(data.deck.id) === 'cardTrick' ? t('deal.flair') : t('tonight.dealing')}</span><span>{progress}</span></span> : progress} title={eveningName(data.deck.for_date, todayIn(household!.timezone))}
        right={<AvatarPair people={people} />} />
      <div className="segments" aria-hidden>
        {data.cards.map((c, k) => <span key={c.recipe_id} className={k < done ? 'segments__on' : undefined} />)}
      </div>

      <div className="deck">
        {stack.slice().reverse().map(([card, role]) => {
          const interactive = role === 'top' && !leaving;
          const classes = ['swipe-card'];
          if (role === 'peek') classes.push('swipe-card--peek');
          if (role === 'peek' && card.recipe_id === tuckId) classes.push('swipe-card--tuck');
          if (data.partnerMusts.has(card.recipe_id)) classes.push('swipe-card--wanted');
          if (role === 'top' && drag) classes.push('swipe-card--dragging');
          if (role === 'top' && returning?.id === card.recipe_id) classes.push('swipe-card--return');
          if (role === 'leaving') classes.push(leaving?.verdict === 'must' ? 'swipe-card--fav' : 'swipe-card--leaving');
          return (
            <article
              key={card.recipe_id}
              className={classes.join(' ')}
              style={hero && card.recipe_id === hero.recipe_id ? { visibility: 'hidden' } : cardStyle(card.recipe_id, role)}
              aria-hidden={!interactive}
              onPointerDown={interactive ? onPointerDown : undefined}
              onPointerMove={interactive ? onPointerMove : undefined}
              onPointerUp={interactive ? onPointerUp : undefined}
              onPointerCancel={interactive ? () => { start.current = null; setDrag(null); } : undefined}
              onAnimationEnd={(e) => {
                if (e.target === e.currentTarget && e.animationName === 'card-return') landed();
              }}
            >
              <CardFace card={card} data={data} details={details}
                drag={role === 'leaving' ? leaveTilt || undefined : role === 'top' ? drag ?? undefined : undefined} />
              {role === 'leaving' && leaving?.verdict === 'must' && <span className="swipe-card__shimmer" aria-hidden />}
            </article>
          );
        })}
        {hero && <DealRest cards={dealtDeck(data.deck.id)?.slice(0, -1) ?? []} />}
        {hero && (
          <div className="deal-reveal" aria-hidden style={revealFrom(dealtHero(data.deck.id))}>
            <div className="deal-reveal__flip">
              <CardBack color={dealtHero(data.deck.id).color} />
              <div className={`swipe-card deal-reveal__face${data.partnerMusts.has(hero.recipe_id) ? ' swipe-card--wanted' : ''}`}>
                <CardFace card={hero} data={data} details={details} />
              </div>
            </div>
          </div>
        )}
      </div>

      <Actions onDecide={decide} onUndo={() => void undo()} canUndo={canUndo} />

      {expanded && top && (
        <div className={`expanded${closing ? ' expanded--closing' : ''}`} role="dialog" aria-modal="true" aria-label={recipeTitle(top.recipe, locale)}
          onAnimationEnd={(e) => {
            if (e.target === e.currentTarget && e.animationName === 'expand-out') finishClose();
          }}>
          <div className="expanded__scroll">
            {/* The same recipe page as from the Recipes tab, for this deck's eaters. */}
            <RecipeView id={top.recipe_id} preview={top.recipe} table={{ eaters: data.deck.who_eating, extra: data.deck.extra_eaters, guests: data.deck.guests }}
              leading={(
                <button type="button" className="icon-btn icon-btn--glass recipe-photo__left" aria-label={t('swipe.collapse')} onClick={() => closeThen(null)}>
                  <Icon name="caret" />
                </button>
              )}
              badge={<Badge card={top} data={data} className="recipe-photo__badge" />} />
          </div>
          <div className="expanded__actions">
            <Actions onDecide={(v) => closeThen(() => decide(v))} onUndo={() => closeThen(() => void undo())} canUndo={canUndo} />
          </div>
        </div>
      )}
    </main>
  );
}
