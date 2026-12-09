// Goals > "Not sure what you need?": three pages (about you, how active, your
// goal) that estimate dinner targets for calories, protein, carbs, fat and
// fibre (logic/macroEstimate.ts). Nothing typed here is saved or sent: it lives
// in this component's state and is gone when the helper closes. Only the
// targets and the aim go back to Goals, on "Set my goals".
//
// Each page is a history entry of its own (Goals.tsx keeps the page number in
// the location state), so back, a swipe back and Android's back step through
// the pages and then return to Goals, with the answers kept along the way.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from '../../components/Icon.tsx';
import { Segmented } from '../../components/ui.tsx';
import {
  ACTIVITIES, AIMS, BODY_LIMITS, isUnderweight, DEFAULT_DINNER_SHARE, DINNER_SHARES, cmFromIn, dinnerEstimate, inFromCm, inRange, kgFromLb, lbFromKg,
  type Activity, type Aim, type DinnerEstimate, type DinnerShare, type Sex,
} from '@logic/macroEstimate.ts';
import { useI18n } from '../../i18n/index.tsx';
import { Step } from './Step.tsx';

export const HELPER_PAGES = 3;

/** Feet and pounds where people measure in them, from the browser's region. */
const usesImperial = () => /^en-(US|LR)$|^my\b/i.test(navigator.language);

/** − value + on one row. Held down, the buttons repeat; the value can be typed unless `format` is given. */
function StepperRow({ label, value, unit, min, max, onChange, format, error }: {
  label: string; value: number; unit?: string; min: number; max: number; onChange: (v: number) => void;
  /** Shown instead of a typeable number (height in feet and inches). */
  format?: (v: number) => string;
  error?: ReactNode;
}) {
  const { t, locale } = useI18n();
  const [draft, setDraft] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const latest = useRef(value);
  useEffect(() => { latest.current = value; }, [value]);
  const timer = useRef<number | undefined>(undefined);
  const stop = () => window.clearTimeout(timer.current);
  useEffect(() => stop, []);

  // A tap moves one; held, it repeats after a moment, then faster.
  const press = (dir: 1 | -1) => {
    const step = () => {
      const next = Math.min(max, Math.max(min, latest.current + dir));
      if (next === latest.current) return false;
      latest.current = next;
      onChange(next);
      return true;
    };
    step();
    let n = 0;
    const repeat = () => {
      if (!step()) return;
      n += 1;
      timer.current = window.setTimeout(repeat, n < 6 ? 150 : 60);
    };
    timer.current = window.setTimeout(repeat, 450);
  };
  const button = (dir: 1 | -1) => (
    <button type="button" className="stepper-row__btn" aria-label={`${label} ${dir > 0 ? '+' : '−'}`}
      disabled={dir > 0 ? value >= max : value <= min}
      onPointerDown={(e) => { e.preventDefault(); stop(); press(dir); }}
      onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onChange(Math.min(max, Math.max(min, value + dir))); } }}>
      <Icon name={dir > 0 ? 'plus' : 'minus'} size={16} strokeWidth={2.5} />
    </button>
  );
  const commit = () => {
    if (draft === null) return;
    const n = Number.parseInt(draft, 10);
    // Out of range is kept and flagged, not clamped: a typed 15 isn't silently 18.
    if (Number.isFinite(n)) onChange(Math.min(999, n));
    setDraft(null);
  };
  const shown = draft ?? value.toLocaleString(locale);
  return (
    <div className="stepper-row">
      <div className="stepper-row__main">
        <span className="stepper-row__label">{label}</span>
        {button(-1)}
        {format ? (
          <span className="stepper-row__value tabular" aria-live="polite">{format(value)}</span>
        ) : (
          <span className="stepper-row__value">
            <input ref={field} className="tabular" type="text" inputMode="numeric" pattern="[0-9]*" enterKeyHint="done" autoComplete="off"
              aria-label={unit ? `${label} (${unit})` : label} aria-invalid={!!error || undefined}
              value={shown} style={{ width: `${Math.max(2, shown.length) + 0.3}ch` }}
              onFocus={(e) => { setDraft(String(value)); e.target.select(); }}
              onChange={(e) => setDraft(e.target.value.replace(/\D/g, '').slice(0, 3))}
              onBlur={commit}
              onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
            {unit && <span className="stepper-row__unit">{unit}</span>}
          </span>
        )}
        {button(1)}
      </div>
      {error && <p className="stepper-row__error" role="alert">{error}</p>}
      <span className="sr-only">{t('macroHelp.range', { min, max })}</span>
    </div>
  );
}

export function MacroHelper({ page, initialAim, onNext, onBack, onUse }: {
  /** 1 about you, 2 activity, 3 goal. */
  page: number;
  /** The aim saved on Goals, to start from. */
  initialAim: Aim;
  onNext: () => void;
  onBack: () => void;
  onUse: (e: DinnerEstimate, aim: Aim) => void;
}) {
  const { t, locale } = useI18n();
  const [imperial] = useState(usesImperial);
  const [sex, setSex] = useState<Sex | null>(null);
  const [age, setAge] = useState(30);
  // Kept in the unit shown, so stepping moves by one of it.
  const [height, setHeight] = useState(() => (imperial ? 67 : 170));
  const [weight, setWeight] = useState(() => (imperial ? 155 : 70));
  const [activity, setActivity] = useState<Activity | null>(null);
  const [aim, setAim] = useState<Aim>(initialAim);
  const [share, setShare] = useState<DinnerShare>(DEFAULT_DINNER_SHARE);
  const [extras, setExtras] = useState(false);

  // Each page opens at the top.
  useEffect(() => { document.querySelector('.scroller')?.scrollTo(0, 0); }, [page]);

  const heightCm = imperial ? cmFromIn(height) : height;
  const weightKg = imperial ? kgFromLb(weight) : weight;
  const lim = {
    height: imperial ? { min: inFromCm(BODY_LIMITS.heightCm.min), max: inFromCm(BODY_LIMITS.heightCm.max) } : BODY_LIMITS.heightCm,
    weight: imperial ? { min: lbFromKg(BODY_LIMITS.weightKg.min), max: lbFromKg(BODY_LIMITS.weightKg.max) } : BODY_LIMITS.weightKg,
  };
  const between = (r: { min: number; max: number }, unit = '') => t('macroHelp.between', { min: r.min, max: r.max, unit });
  const ageError = inRange('age', age) ? null : age < BODY_LIMITS.age.min ? t('macroHelp.minor') : between(BODY_LIMITS.age);
  const heightError = inRange('heightCm', heightCm) ? null : between(lim.height, imperial ? 'in' : 'cm');
  const weightError = inRange('weightKg', weightKg) ? null : between(lim.weight, imperial ? 'lb' : 'kg');
  const aboutDone = !!sex && !ageError && !heightError && !weightError;

  const progress = { index: page - 1, count: HELPER_PAGES };

  // Under a BMI of 18.5, losing isn't offered (the estimate maintains instead).
  const under = isUnderweight(heightCm, weightKg);
  const shownAim: Aim = under && aim === 'lean' ? 'maintain' : aim;

  // Pages 2 and 3 ask their questions the same way: a label, a choice, one line under it.
  if (page === 2) {
    return (
      <Step className="macro-helper" back={onBack} progress={progress} title={t('macroHelp.activityGoalTitle')}
        action={{ onClick: onNext, disabled: !activity }}>
        <div className="stack stack--sm">
          <h2 className="helper-label">{t('macroHelp.activity')}</h2>
          <div className="card choice-list" role="radiogroup" aria-label={t('macroHelp.activity')}>
            {ACTIVITIES.map((a) => (
              <button key={a} type="button" role="radio" aria-checked={activity === a} className="choice-row" onClick={() => setActivity(a)}>
                <span className="choice-row__text">
                  <span className="choice-row__title">{t(`macroHelp.activities.${a}`)}</span>
                  <span className="choice-row__meta">{t(`macroHelp.activityMeta.${a}`)}</span>
                </span>
                <span className="option__radio">{activity === a && <Icon name="check" size={14} strokeWidth={3} />}</span>
              </button>
            ))}
          </div>
          <p className="helper-hint">{t('macroHelp.activitySub')}</p>

          <h2 className="helper-label helper-label--spaced">{t('macroHelp.goal')}</h2>
          <Segmented<Aim> label={t('macroHelp.goal')} value={shownAim} onChange={setAim}
            options={AIMS.filter((a) => !under || a !== 'lean').map((a) => ({ value: a, label: t(`macroHelp.aims.${a}`) }))} />
          <p className="helper-hint">{under ? t('macroHelp.underweight') : t(`macroHelp.aimHint.${shownAim}`)}</p>
        </div>
      </Step>
    );
  }

  if (page === 3) {
    const estimate = aboutDone && sex && activity
      ? dinnerEstimate({ heightCm, weightKg, age, sex, activity, aim: shownAim, dinnerShare: share, extras })
      : null;
    return (
      <Step className="macro-helper" back={onBack} progress={progress} title={t('macroHelp.dinnerTitle')}
        action={{
          label: t('macroHelp.use'),
          disabled: !estimate,
          onClick: () => { if (estimate) onUse(estimate, estimate.aim); },
        }}
        footer={<p className="helper-disclaimer">{t('macroHelp.disclaimer')}</p>}>
        <div className="stack stack--sm">
          <h2 className="helper-label">
            {t('macroHelp.dinnerSize')} <span className="helper-label__optional">· {t('macroHelp.optional')}</span>
          </h2>
          <Segmented<string> label={t('macroHelp.dinnerSize')} value={String(share)} onChange={(v) => setShare(Number(v) as DinnerShare)}
            options={DINNER_SHARES.map((s) => ({ value: String(s), label: `${Math.round(s * 100)}${locale === 'fr' ? ' %' : '%'}` }))} />
          <p className="helper-hint">{t('macroHelp.dinnerSizeHint')}</p>

          <h2 className="helper-label helper-label--spaced">
            {t('macroHelp.extras')} <span className="helper-label__optional">· {t('macroHelp.optional')}</span>
          </h2>
          <Segmented<'rarely' | 'often'> label={t('macroHelp.extras')} value={extras ? 'often' : 'rarely'}
            onChange={(v) => setExtras(v === 'often')}
            options={[{ value: 'rarely', label: t('macroHelp.extrasRarely') }, { value: 'often', label: t('macroHelp.extrasOften') }]} />
          <p className="helper-hint">
            {extras && estimate ? t('macroHelp.extrasOn', { kcal: estimate.extrasKcal }) : t('macroHelp.extrasOff')}
          </p>
        </div>
      </Step>
    );
  }

  return (
    <Step className="macro-helper" back={onBack} progress={progress} title={t('macroHelp.title')} subtitle={t('macroHelp.subtitle')}
      action={{ onClick: onNext, disabled: !aboutDone }}>
      <div className="stack stack--sm">
        <div className="privacy-card">
          <span className="privacy-card__icon" aria-hidden><Icon name="phone" size={20} /></span>
          <span>
            <strong className="privacy-card__title">{t('macroHelp.privacyTitle')}</strong>
            <span className="privacy-card__text">{t('macroHelp.privacy')}</span>
          </span>
        </div>

        <h2 className="helper-label helper-label--spaced">{t('macroHelp.about')}</h2>
        <Segmented<Sex | ''> label={t('macroHelp.sex')} value={sex ?? ''} onChange={(v) => setSex(v || null)} options={[
          { value: 'female', label: t('macroHelp.female') },
          { value: 'male', label: t('macroHelp.male') },
        ]} />
        <div className="card stepper-card">
          <StepperRow label={t('macroHelp.age')} unit={t('macroHelp.years')} value={age} onChange={setAge}
            min={BODY_LIMITS.age.min} max={BODY_LIMITS.age.max} error={ageError} />
          <StepperRow label={t('macroHelp.height')} unit={imperial ? undefined : 'cm'} value={height} onChange={setHeight}
            min={lim.height.min} max={lim.height.max} error={heightError}
            format={imperial ? (v) => `${Math.floor(v / 12)}′ ${v % 12}″` : undefined} />
          <StepperRow label={t('macroHelp.weight')} unit={imperial ? 'lb' : 'kg'} value={weight} onChange={setWeight}
            min={lim.weight.min} max={lim.weight.max} error={weightError} />
        </div>
      </div>
    </Step>
  );
}
