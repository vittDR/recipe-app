// 12 Done: onboarding is over; "Lancer mon premier deck" opens Ce soir. A
// joiner whose partner already launched a deck lands on that deck's state there.
// Moves like the native app's: the cards fan open and the front one floats,
// the title follows, confetti falls once and the rest fades in (app.css; none
// of it with reduced motion).
import { useState, type CSSProperties } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '../../components/ui.tsx';
import { useI18n } from '../../i18n/index.tsx';
import { finishOnboarding } from '../../lib/onboarding.ts';
import { DONE_FAN as FAN } from '../../lib/onboardingArt.ts';
import { loadDiet } from '../../lib/diet.ts';
import { useSave } from '../../lib/hooks.ts';
import { useSession } from '../../lib/session.tsx';
import { useAsync } from '../../lib/useAsync.ts';

const CONFETTI = [
  { l: 6, t: 10, c: 'var(--accent)', w: 9, h: 15, r: 20 },
  { l: 22, t: 4, c: 'var(--star)', w: 7, h: 7, r: 0 },
  { l: 48, t: 2, c: 'var(--sage)', w: 8, h: 8, r: 0 },
  { l: 70, t: 4, c: 'var(--iris)', w: 6, h: 6, r: 0 },
  { l: 86, t: 5, c: 'var(--line-strong)', w: 8, h: 8, r: 0 },
  { l: 92, t: 14, c: 'var(--sage)', w: 9, h: 14, r: 30 },
  { l: 4, t: 30, c: 'var(--star)', w: 7, h: 12, r: 15 },
  { l: 96, t: 28, c: 'var(--accent)', w: 9, h: 9, r: 40 },
];

/** The confetti that falls once, on arrival: a few of each colour, spread across the screen. */
const FALL_COLORS = ['--accent', '--star', '--sage', '--iris', '--accent', '--sage', '--star', '--line-strong'];
const FALLING = Array.from({ length: 22 }, (_, i) => ({
  // Spread over the width without looking like a grid: a fixed shuffle of 22 slots.
  l: ((i * 37) % 22) / 22 * 96 + 2,
  delay: (i * 53) % 900,
  duration: 2600 + ((i * 211) % 1400),
  drift: ((i % 5) - 2) * 14,
  spin: (i % 2 ? 1 : -1) * (180 + (i * 47) % 360),
  w: i % 3 === 0 ? 7 : 9,
  h: i % 3 === 0 ? 7 : 14,
  c: `var(${FALL_COLORS[i % FALL_COLORS.length]})`,
}));

export function DoneScreen() {
  const { t } = useI18n();
  const { userId, refresh } = useSession();
  const navigate = useNavigate();
  const save = useSave();
  const [busy, setBusy] = useState(false);
  const diet = useAsync(() => loadDiet(userId!), [userId]).data ?? 'everything';
  const [left, right, front] = FAN[diet];

  const start = async () => {
    setBusy(true);
    if (!(await save(finishOnboarding(userId!)))) {
      setBusy(false);
      return;
    }
    await refresh();
    navigate('/', { replace: true });
  };

  return (
    <main className="screen screen--plain done">
      <div className="done__confetti" aria-hidden>
        {CONFETTI.map((c, i) => (
          <span key={i} style={{
            left: `${c.l}%`, top: `${c.t}%`, width: c.w, height: c.h, background: c.c, transform: `rotate(${c.r}deg)`, animationDelay: `${1400 + i * 120}ms`,
          }} />
        ))}
      </div>
      <div className="done__falling" aria-hidden>
        {FALLING.map((p, i) => (
          <span key={i} style={{
            left: `${p.l}%`, width: p.w, height: p.h, background: p.c, animationDelay: `${p.delay}ms`, animationDuration: `${p.duration}ms`,
            '--drift': `${p.drift}px`, '--spin': `${p.spin}deg`,
          } as CSSProperties} />
        ))}
      </div>
      {/* Same room as the quiz intro's back/skip bar, so the fan sits at the same height. */}
      <div className="ob__bar" aria-hidden />
      <div className="spacer" />
      <div className="ob-fan ob-fan--open ob-fan--float" aria-hidden>
        <img className="fan fan--left fan--art" src={left} alt="" />
        <img className="fan fan--right fan--art" src={right} alt="" />
        <img className="fan fan--mid fan--art" src={front} alt="" />
      </div>
      <h1 className="done__title ob-rise">{t('ob.done.title')}</h1>
      <p className="done__subtitle ob-rise ob-rise--late">{t('ob.done.subtitle')}</p>
      <div className="spacer spacer--gap" />
      <Button block disabled={busy} onClick={() => void start()}>{t('ob.done.start')}</Button>
    </main>
  );
}
