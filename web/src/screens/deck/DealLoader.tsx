// "Deal the deck" (lib/dealLoader.ts has the timing and the pacing; the native
// app's features/tonight/DealLoader.tsx is the same with Reanimated): over Ce
// soir while deal-deck works. Its paper fades in over the screen while the
// deal card's fanned cards gather into the deck. Laid out like the Swipe
// screen (the same header, a hidden progress bar and button row), so the deck
// sits where the Swipe card will grow from, and the reveal (Swipe.tsx)
// carries on from here.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Icon } from '../../components/Icon.tsx';
import { AvatarPair, TabHeader } from '../../components/ui.tsx';
import { useI18n } from '../../i18n/index.tsx';
import { copyStep, DEAL, DECK_CARD, EASE, GATHER, gatherStart, RIFFLE, type FanPose } from '../../lib/dealLoader.ts';
import { useReducedMotion } from '../../lib/dealWeb.ts';

const bezier = (e: readonly number[]) => `cubic-bezier(${e.join(',')})`;

// The riffle's keyframes, from the shared data: one animation per card.
const RIFFLE_CSS = RIFFLE.map((frames, i) => `@keyframes deal-rf${i}{${frames.map((k) =>
  `${+(k.at * 100).toFixed(2)}%{transform:translate(${k.x}px,${k.y}px) rotate(${k.r}deg);z-index:${k.z}}`).join('')}}`).join('')
  + `.deal-deck .deal-back{animation:${DEAL.riffle}ms ${bezier(EASE.riffle)} ${DEAL.firstRiffle}ms infinite both}`
  + RIFFLE.map((_, i) => `.deal-deck .deal-back:nth-child(${i + 1}){animation-name:deal-rf${i}}`).join('');

/** A card back: terracotta, an inner rule over faint stripes, the Tonight bowl on a white disc. */
export function CardBack({ className = '' }: { className?: string }) {
  return (
    <span className={`deal-back ${className}`}>
      <span className="deal-back__disc"><Icon name="bowlSteam" size={24} /></span>
    </span>
  );
}

export function DealLoader({ title, people, lines, onBegin, from, leaving = false, onLeft }: {
  /** The evening, as the Swipe screen titles it. */
  title: string;
  people: { id: string; name: string; color: string }[];
  /** "Shuffling tonight's deck", "Dealing 15 dishes for the two of you", "Still shuffling…". */
  lines: string[];
  /** On screen: the riffles count from now. */
  onBegin: () => void;
  /** The deal card's fan at the tap, for the backs to gather from; null: the deck rises in. */
  from: FanPose[] | null;
  /** The deal failed: the loader fades out, back to Ce soir, then `onLeft`. */
  leaving?: boolean;
  onLeft?: () => void;
}) {
  const { t } = useI18n();
  const [step, setStep] = useState(-1);
  const reduced = useReducedMotion();
  const gather = !!from && !reduced;
  const deck = useRef<HTMLDivElement>(null);

  // The backs start on the fan's cards, face down, and gather into the deck at rest (the riffle's first frame).
  useLayoutEffect(() => {
    if (!gather || !deck.current) return;
    const box = deck.current.getBoundingClientRect();
    const centre = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    Array.from(deck.current.children).forEach((el, i) => {
      const s = gatherStart(from!, centre, i);
      const rest = RIFFLE[i][0];
      (el as HTMLElement).animate([
        { transform: `translate(${s.x}px, ${s.y}px) rotate(${s.r}deg) scale(${s.s})`, opacity: 0 },
        { opacity: 1, offset: GATHER.backsIn / GATHER.duration },
        { transform: `translate(${rest.x}px, ${rest.y}px) rotate(${rest.r}deg)`, opacity: 1 },
      ], { duration: GATHER.duration, easing: bezier(EASE.grow) });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useLayoutEffect(() => {
    onBegin();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const start = performance.now();
    const timers = DEAL.copyAt.map((at) => setTimeout(() => setStep(copyStep(performance.now() - start)), at));
    return () => timers.forEach(clearTimeout);
  }, []);

  return (
    <div className={`deal-overlay${leaving ? ' deal-overlay--out' : ''}`}
      onAnimationEnd={(e) => {
        // The paper's fade (::before) ends the way out.
        if (leaving && e.target === e.currentTarget && e.animationName === 'deal-out') onLeft?.();
      }}>
    <main className="screen swipe-screen deal-screen">
      <style>{RIFFLE_CSS}</style>
      <TabHeader overline={t('tonight.dealing')} title={title} right={<AvatarPair people={people} />} />
      <div className="segments deal-hidden" aria-hidden><span /></div>
      <div className="deck">
        <div ref={deck} className={`deal-deck${gather ? ' deal-deck--gather' : ''}`} aria-hidden>
          {Array.from({ length: DECK_CARD.count }, (_, i) => <CardBack key={i} />)}
        </div>
        <p className="deal-copy" role="status" aria-live="polite">
          {step >= 0 && <span key={step} className="deal-copy__line">{lines[step]}</span>}
        </p>
        <div className="deal-dots" aria-hidden><i /><i /><i /></div>
      </div>
      <div className="swipe-actions deal-hidden" aria-hidden><span className="deal-actions-space" /></div>
    </main>
    </div>
  );
}
