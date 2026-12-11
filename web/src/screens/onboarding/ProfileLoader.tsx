// "Building your profile": between the taste quiz's last card and "All set!".
// Three lines tick one after another (Your tastes, Your kitchen, Your
// recipes) and a bar fills in uneven bursts while the answers are saved
// (lib/loaderPace.ts); no deck is dealt here. It moves on at 4 s or when the
// save is done, whichever is later; with reduced motion, the three tick at
// once and it takes 0.6 s. No button, unless the save fails: then the
// standard error and "Try again".
import { useEffect, useRef, useState } from 'react';
import { Icon } from '../../components/Icon.tsx';
import { Button } from '../../components/ui.tsx';
import { useI18n } from '../../i18n/index.tsx';
import {
  LOADER_BAR as BAR, LOADER_BAR_WAIT as BAR_WAIT, LOADER_REDUCED_TOTAL as REDUCED_TOTAL, LOADER_TICKS as TICKS, LOADER_TOTAL as TOTAL,
} from '../../lib/loaderPace.ts';

const LINES = ['tastes', 'kitchen', 'recipes'] as const;

export function ProfileLoader({ save, onDone }: { save: () => Promise<void>; onDone: () => void }) {
  const { t } = useI18n();
  const [reduced] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [timed, setTimed] = useState(0);
  // How many of the bar's stretches have started.
  const [stretch, setStretch] = useState(0);
  const [saved, setSaved] = useState<'pending' | 'done' | 'failed'>('pending');
  const [attempt, setAttempt] = useState(0);
  const started = useRef(0);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  }, [onDone]);

  // The first two lines tick on time; the last waits for the save too.
  useEffect(() => {
    started.current = performance.now();
    if (reduced) return;
    const timers = [
      ...TICKS.map((ms, i) => window.setTimeout(() => setTimed(i + 1), ms)),
      ...BAR.map((_, i) => window.setTimeout(() => setStretch(i + 1), i === 0 ? 0 : BAR[i - 1][0])),
    ];
    return () => timers.forEach((id) => window.clearTimeout(id));
  }, [reduced]);

  useEffect(() => {
    let live = true;
    save().then(() => live && setSaved('done'), () => live && setSaved('failed'));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  useEffect(() => {
    if (saved !== 'done') return;
    const left = (reduced ? REDUCED_TOTAL : TOTAL) - (performance.now() - started.current);
    const id = window.setTimeout(() => done.current(), Math.max(0, left));
    return () => window.clearTimeout(id);
  }, [saved, reduced]);

  const ticked = reduced ? (saved === 'done' ? 3 : 0) : Math.min(timed, saved === 'done' ? 3 : 2);
  // The stretch under way: it ends at BAR[i][0], at BAR[i][1].
  const at = stretch > 0 ? BAR[stretch - 1] : null;
  const fill = reduced ? (saved === 'done' ? 1 : 0) : Math.min(at?.[1] ?? 0, saved === 'done' ? 1 : BAR_WAIT);
  const fillMs = at ? at[0] - (stretch > 1 ? BAR[stretch - 2][0] : 0) : 0;
  return (
    <main className="screen screen--plain profile-loader" aria-busy={saved === 'pending'}>
      <div className="profile-loader__art" aria-hidden>
        <span><Icon name="bowlSteam" size={44} /></span>
      </div>
      <h1 className="profile-loader__title">{t('quiz.loader.title')}</h1>
      <div className="profile-loader__bar" aria-hidden>
        <i style={{ width: `${fill * 100}%`, transitionDuration: `${fillMs}ms` }} />
      </div>
      <ul className="profile-loader__lines">
        {LINES.map((line, i) => {
          const on = i < ticked;
          const working = !on && i === ticked && saved !== 'failed';
          return (
            <li key={line} className={on ? 'on' : undefined}>
              <span className={`profile-loader__tick${on ? ' profile-loader__tick--on' : working ? ' profile-loader__tick--working' : ''}`}>
                {on && <Icon name="check" size={16} strokeWidth={3} />}
              </span>
              {t(`quiz.loader.${line}`)}
            </li>
          );
        })}
      </ul>
      {saved === 'failed' && (
        <div className="stack profile-loader__error" role="alert">
          <p className="error">{t('app.error')}</p>
          <Button block onClick={() => { setSaved('pending'); setAttempt((a) => a + 1); }}>{t('app.retry')}</Button>
        </div>
      )}
    </main>
  );
}
