// "Deal the deck" (lib/dealLoader.ts has the four loaders' motion, the timing
// and the pacing; the native app's features/tonight/DealLoader.tsx draws the
// same with Reanimated): over Ce soir while deal-deck works. Its paper fades in
// over the screen while the deal card's fanned cards gather into the deck,
// which then plays one of the four loaders (cut & mix, deal & spin, cascade,
// the trick), each card posed every frame from the shared motion. Laid out
// like the Swipe screen (the same header, a hidden progress bar and button
// row), so the deck sits where the Swipe card will grow from, and the reveal
// (Swipe.tsx) carries on from here.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { Icon } from '../../components/Icon.tsx';
import { AvatarPair, TabHeader } from '../../components/ui.tsx';
import { useI18n } from '../../i18n/index.tsx';
import {
  cardPose, copyStep, copyTimes, DECK_CARD, DECK_COLORS, DISH, EASE, GATHER, gatherStart, LOADERS, markAt, MARKS, pickLoader,
  type DealtCard, type FanPose, type LoaderKind, type Pose,
} from '../../lib/dealLoader.ts';
import { useReducedMotion } from '../../lib/dealWeb.ts';

const bezier = (e: readonly number[]) => `cubic-bezier(${e.join(',')})`;

const transform = (p: Pose) => `translate(${p.x}px, ${p.y}px) rotateY(${p.ry}deg) rotate(${p.r}deg) scale(${p.s}, ${p.sy})`;

/** A card back: a solid colour, an inner rule over faint stripes, the Tonight bowl on a white disc. */
export function CardBack({ color = DECK_COLORS[0], radius, className = '' }: { color?: string; radius?: number; className?: string }) {
  return (
    <span className={`deal-back ${className}`} style={{ backgroundColor: color, borderRadius: radius }}>
      <span className="deal-back__disc"><Icon name="bowlSteam" size={DECK_CARD.icon} /></span>
    </span>
  );
}

/** A card's box in the deck (centred on the deck's point), or as the reveal found it. */
function cardBox(c: { width: number; height: number }): CSSProperties {
  return { width: c.width, height: c.height, left: -c.width / 2, top: -c.height / 2 };
}

/** The loader's other cards as the reveal starts (Swipe.tsx), fading out round the hero. */
export function DealRest({ cards }: { cards: DealtCard[] }) {
  return (
    <div className="deal-deck deal-deck--rest" aria-hidden>
      {cards.map((c, i) => (
        <span key={i} className="deal-piece" style={{ ...cardBox(c), zIndex: c.z, transform: `translate(${c.x}px, ${c.y}px) rotate(${c.r}deg)` }}>
          <CardBack color={c.color} radius={c.radius} />
        </span>
      ))}
    </div>
  );
}

export function DealLoader({ title, people, lines, onBegin, from, stopAt, dish, firstDeck = false, leaving = false, onLeft }: {
  /** The evening, as the Swipe screen titles it. */
  title: string;
  people: { id: string; name: string; color: string }[];
  /** "Shuffling tonight's deck", "Dealing 15 dishes for the two of you", "Still shuffling…". */
  lines: string[];
  /** On screen: the loader's clock counts from now. */
  onBegin: (kind: LoaderKind) => void;
  /** The deal card's fan at the tap, for the cards to gather from; null: the deck rises in. */
  from: FanPose[] | null;
  /** The reveal's moment once decided (ms after onBegin): the deck holds still there. */
  stopAt: number | null;
  /** The trick's dish card: the deal card's front illustration (pickDeckArt), shown on its face. */
  dish?: string | null;
  /** The person's first deck: no loader that goes wrong (thrown too hard). */
  firstDeck?: boolean;
  /** The deal failed: the loader fades out, back to Ce soir, then `onLeft`. */
  leaving?: boolean;
  onLeft?: () => void;
}) {
  const { t, list } = useI18n();
  const [step, setStep] = useState(-1);
  const reduced = useReducedMotion();
  // Picked as the loader opens; with reduced motion, a still deck.
  const [kind] = useState<LoaderKind>(() => (reduced ? 'cut' : pickLoader(!!dish, firstDeck)));
  // The chef has its own overline and lines, scripted to its motion.
  const shown = kind === 'chef' ? list('deal.chef') : lines;
  const times = copyTimes(kind);
  const marks = MARKS[kind];
  const gather = !!from && !reduced;
  const spec = LOADERS[kind];
  const deck = useRef<HTMLDivElement>(null);
  const sparks = useRef<HTMLDivElement>(null);
  const stop = useRef(stopAt);
  stop.current = stopAt;

  // Every frame, each card is posed from the shared motion (still, with reduced motion).
  useLayoutEffect(() => {
    onBegin(kind);
    const start = performance.now();
    const cards = Array.from(deck.current!.children) as HTMLElement[];
    const marks = Array.from(sparks.current?.children ?? []) as HTMLElement[];
    const draw = (at: number) => {
      cards.forEach((el, i) => {
        const p = cardPose(kind, i, at, stop.current);
        el.style.transform = transform(p);
        el.style.zIndex = String(p.z);
      });
      marks.forEach((el, k) => {
        const m = markAt(kind, k, at, stop.current);
        el.style.opacity = String(m.o);
        el.style.transform = `translate(${m.x}px, ${m.y}px) rotate(${m.r}deg) scale(${m.s})`;
      });
    };
    draw(0);
    if (gather) {
      // The cards start on the fan's, face down, and gather into the deck at rest.
      const box = deck.current!.getBoundingClientRect();
      const centre = { x: box.left, y: box.top };
      cards.forEach((el, i) => {
        const s = gatherStart(kind, from!, centre, i);
        el.animate([
          { transform: `translate(${s.x}px, ${s.y}px) rotate(${s.r}deg) scale(${s.s})`, opacity: 0 },
          { opacity: 1, offset: GATHER.backsIn / GATHER.duration },
          { transform: transform(cardPose(kind, i, 0, null)), opacity: 1 },
        ], { duration: GATHER.duration, easing: bezier(EASE.grow) });
      });
    }
    if (reduced) return;
    let frame = requestAnimationFrame(function tick() {
      draw(performance.now() - start);
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const start = performance.now();
    const timers = times.map((at) => setTimeout(() => setStep(copyStep(performance.now() - start, times)), at));
    return () => timers.forEach(clearTimeout);
  }, [times]);

  return (
    <div className={`deal-overlay${leaving ? ' deal-overlay--out' : ''}`}
      onAnimationEnd={(e) => {
        // The paper's fade (::before) ends the way out.
        if (leaving && e.target === e.currentTarget && e.animationName === 'deal-out') onLeft?.();
      }}>
    <main className="screen swipe-screen deal-screen">
      <TabHeader overline={kind === 'chef' ? t('deal.flair') : t('tonight.dealing')} title={title} right={<AvatarPair people={people} />} />
      <div className="segments deal-hidden" aria-hidden><span /></div>
      <div className="deck">
        <div ref={deck} className={`deal-deck${gather ? ' deal-deck--gather' : ''}`} aria-hidden>
          {spec.colors.map((color, i) => (
            <span key={i} className={`deal-piece${spec.origin === 'bottom' ? ' deal-piece--foot' : ''}`} style={cardBox(spec)}>
              <CardBack color={color} radius={spec.radius} />
              {kind === 'trick' && i === DISH && (
                <span className="deal-piece__face" style={dish ? { backgroundImage: `url("${dish}")` } : undefined} />
              )}
            </span>
          ))}
        </div>
        {marks.length > 0 && (
          <div ref={sparks} className="deal-marks" aria-hidden>
            {marks.map((m, k) => (
              <span key={k} style={{ color: m.color, fontSize: m.size, fontWeight: m.bold ? 700 : undefined, transformOrigin: m.foot ? 'left bottom' : undefined }}>
                {m.text === 'oops' ? t('deal.oops') : m.text}
              </span>
            ))}
          </div>
        )}
        <p className="deal-copy" role="status" aria-live="polite">
          {step >= 0 && <span key={step} className="deal-copy__line">{shown[step]}</span>}
        </p>
        <div className="deal-dots" aria-hidden><i /><i /><i /></div>
      </div>
      <div className="swipe-actions deal-hidden" aria-hidden><span className="deal-actions-space" /></div>
    </main>
    </div>
  );
}
