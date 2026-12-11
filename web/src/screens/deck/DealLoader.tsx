// "Deal the deck" (lib/dealLoader.ts has the timing and the pacing; the native
// app's features/tonight/DealLoader.tsx is the same with Reanimated): Ce soir
// while deal-deck works. Laid out like the Swipe screen (the same header, a
// hidden progress bar and button row), so the deck sits where the Swipe card
// will grow from, and the reveal (Swipe.tsx) carries on from here.
import { useEffect, useLayoutEffect, useState } from 'react';
import { Icon } from '../../components/Icon.tsx';
import { AvatarPair, TabHeader } from '../../components/ui.tsx';
import { useI18n } from '../../i18n/index.tsx';
import { copyStep, DEAL, DECK_CARD, EASE, RIFFLE } from '../../lib/dealLoader.ts';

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

export function DealLoader({ title, people, lines, onBegin }: {
  /** The evening, as the Swipe screen titles it. */
  title: string;
  people: { id: string; name: string; color: string }[];
  /** "Shuffling tonight's deck", "Dealing 15 dishes for the two of you", "Still shuffling…". */
  lines: string[];
  /** On screen: the riffles count from now. */
  onBegin: () => void;
}) {
  const { t } = useI18n();
  const [step, setStep] = useState(-1);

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
    <main className="screen swipe-screen deal-screen">
      <style>{RIFFLE_CSS}</style>
      <TabHeader overline={t('tonight.dealing')} title={title} right={<AvatarPair people={people} />} />
      <div className="segments deal-hidden" aria-hidden><span /></div>
      <div className="deck">
        <div className="deal-deck" aria-hidden>
          {Array.from({ length: DECK_CARD.count }, (_, i) => <CardBack key={i} />)}
        </div>
        <p className="deal-copy" role="status" aria-live="polite">
          {step >= 0 && <span key={step} className="deal-copy__line">{lines[step]}</span>}
        </p>
        <div className="deal-dots" aria-hidden><i /><i /><i /></div>
      </div>
      <div className="swipe-actions deal-hidden" aria-hidden><span className="deal-actions-space" /></div>
    </main>
  );
}
