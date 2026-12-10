// Goals > "Not sure what you need?": the macro calculator, one question per
// screen (design/HANDOFF-redesign.md 1.5): Sex → Age → Height → Weight →
// Activity → Goal → Dinner size (optional) → the dinner target. The answers
// and their words live in lib/macroCalc.ts (shared with the native app), the
// maths in logic/macroEstimate.ts. Nothing typed here is saved or sent: it
// lives in this component's state and is gone when the calculator closes.
// The targets (calories, protein, and carbs, fat and fibre to switch on) and
// the aim go back to Goals, on "Set my goals".
//
// Each question is a history entry of its own (Goals.tsx keeps the page number
// in the location state), so back, a swipe back and Android's back step through
// them, with the answers kept. × and the answer pills move through the same
// history, so it stays in step.
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Icon } from '../../components/Icon.tsx';
import { Button, Segmented } from '../../components/ui.tsx';
import { type Aim, type DinnerEstimate } from '@logic/macroEstimate.ts';
import { useI18n } from '../../i18n/index.tsx';
import { MACRO_ICONS } from '../../lib/goals.ts';
import {
  CALC_DOTS, CALC_STEPS, dotIndex, isNumberStep, useMacroCalc, type CalcChoice, type CalcPart, type CalcStep,
} from '../../lib/macroCalc.ts';

/** Feet and pounds where people measure in them, from the browser's region. */
const usesImperial = () => /^en-(US|LR)$|^my\b/i.test(navigator.language);

/**
 * How far the on-screen keyboard covers the page, so "Next" can sit on top of
 * it: iOS Safari keeps the layout viewport under the keyboard, and only the
 * visual viewport shrinks.
 */
function useKeyboardInset() {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => setInset(Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)));
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    update();
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
    };
  }, []);
  return inset;
}

/** Six dots; the current one is a pill. */
function Dots({ index }: { index: number }) {
  const { t } = useI18n();
  return (
    <div className="macro-calc__dots" role="progressbar" aria-valuemin={1} aria-valuemax={CALC_DOTS} aria-valuenow={index + 1}
      aria-label={t('macroHelp.progress', { n: index + 1, total: CALC_DOTS })}>
      {Array.from({ length: CALC_DOTS }, (_, i) => (
        <span key={i} className={i === index ? 'now' : i < index ? 'on' : undefined} />
      ))}
    </div>
  );
}

/** Big cards, two a row: a tap answers and moves on. */
function ChoiceCards({ label, options, selected, onPick }: {
  label: string; options: CalcChoice[]; selected: string | null; onPick: (v: string) => void;
}) {
  return (
    <div className="macro-calc__cards" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === selected} aria-disabled={o.disabled || undefined}
          className="macro-calc__card" onClick={() => { if (!o.disabled) onPick(o.value); }}>
          <span className="macro-calc__card-icon" aria-hidden><Icon name={o.icon} size={28} /></span>
          <span className="macro-calc__card-text">
            <span className="macro-calc__card-title">{o.label}</span>
            {o.meta && <span className="macro-calc__card-meta">{o.meta}</span>}
          </span>
        </button>
      ))}
    </div>
  );
}

/**
 * One huge number (or feet and inches), selected on arrival so typing replaces
 * it. What can't be used is explained under it once Next is tapped.
 */
function BigNumber({ parts, onChange, onEnter }: {
  parts: CalcPart[]; onChange: (i: number, v: number) => void; onEnter: () => void;
}) {
  const [drafts, setDrafts] = useState(() => parts.map((p) => (Number.isFinite(p.value) ? String(p.value) : '')));
  const fields = useRef<(HTMLInputElement | null)[]>([]);
  useEffect(() => {
    const first = fields.current[0];
    first?.focus({ preventScroll: true });
    first?.select();
  }, []);
  return (
    <div className="macro-calc__number">
      {parts.map((p, i) => (
        <span key={i} className="macro-calc__part">
          <input ref={(el) => { fields.current[i] = el; }} className="tabular" type="text" inputMode="numeric" pattern="[0-9]*"
            enterKeyHint="next" autoComplete="off" aria-label={`${p.label} (${p.unit})`} value={drafts[i]}
            style={{ width: `${Math.max(1, drafts[i].length) + 0.15}ch` }}
            onFocus={(e) => e.target.select()}
            onChange={(e) => {
              const v = e.target.value.replace(/\D/g, '').slice(0, p.digits);
              setDrafts((d) => d.map((x, j) => (j === i ? v : x)));
              onChange(i, v === '' ? Number.NaN : Number(v));
              // Feet are one digit: then on to the inches.
              if (v.length === p.digits && fields.current[i + 1]) fields.current[i + 1]?.focus();
            }}
            onKeyDown={(e) => { if (e.key === 'Enter') onEnter(); }} />
          <span className="macro-calc__unit">{p.unit}</span>
        </span>
      ))}
    </div>
  );
}

/** The result's ring: dinner's share of the day. */
function Ring({ share, kcal }: { share: number; kcal: string }) {
  const { t } = useI18n();
  const r = 89;
  const around = 2 * Math.PI * r;
  return (
    <div className="macro-calc__ring">
      <svg width="196" height="196" viewBox="0 0 196 196" aria-hidden>
        <circle cx="98" cy="98" r={r} fill="none" stroke="var(--accent-soft)" strokeWidth="14" />
        <circle cx="98" cy="98" r={r} fill="none" stroke="var(--accent)" strokeWidth="14" strokeLinecap="round"
          strokeDasharray={`${share * around} ${around}`} transform="rotate(-90 98 98)"
          style={{ '--around': around } as CSSProperties} />
      </svg>
      <div className="macro-calc__ring-text">
        <Icon name="bolt" size={22} strokeWidth={2.2} />
        <span className="macro-calc__kcal tabular">{kcal}</span>
        <span className="macro-calc__per">{t('macroHelp.perDinner')}</span>
      </div>
    </div>
  );
}

export function MacroHelper({ page, initialAim, onPage, onClose, onUse }: {
  /** The question shown, from 1 (sex) to 8 (the result). */
  page: number;
  /** The aim saved on Goals, to start from. */
  initialAim: Aim;
  /** Go to another question (1-based). */
  onPage: (page: number) => void;
  onClose: () => void;
  onUse: (e: DinnerEstimate, aim: Aim) => void;
}) {
  const { t } = useI18n();
  const [imperial] = useState(usesImperial);
  const calc = useMacroCalc({ initialAim, imperial });
  const keyboard = useKeyboardInset();
  // A question can't show before the ones it needs (after a reload, say).
  const index = calc.reachable(Math.max(0, page - 1));
  const step: CalcStep = CALC_STEPS[index];
  // Forward slides in from the right, back from the left.
  const [shown, setShown] = useState({ index, back: false });
  if (shown.index !== index) setShown({ index, back: index < shown.index });
  const [tried, setTried] = useState(-1);
  const go = (i: number) => { if (i !== index) onPage(i + 1); };

  // Each question opens at the top.
  useEffect(() => { document.querySelector('.scroller')?.scrollTo(0, 0); }, [index]);

  const next = () => {
    if (isNumberStep(step) && calc.issue(step)) {
      setTried(index);
      return;
    }
    if (step === 'height' || step === 'weight') calc.markBuilt();
    go(index + 1);
  };

  const title = (text: string, sub?: string) => (
    <>
      <h1 className="macro-calc__title">{text}</h1>
      {sub && <p className="macro-calc__sub">{sub}</p>}
    </>
  );

  let body;
  let foot = null;
  if (isNumberStep(step)) {
    const { parts, set } = calc.parts(step);
    const issue = tried === index ? calc.issue(step) : null;
    const unit = step === 'height' ? calc.heightUnit : step === 'weight' ? calc.weightUnit : null;
    body = (
      <>
        {title(t(`macroHelp.${step}Title`))}
        <div className="macro-calc__value">
          <BigNumber key={`${step}-${unit}`} parts={parts} onChange={set} onEnter={next} />
          {step === 'height' && (
            <Segmented label={t('macroHelp.unitLabel')} value={calc.heightUnit} onChange={calc.setHeightUnit}
              options={(['cm', 'ftin'] as const).map((u) => ({ value: u, label: t(`macroHelp.units.${u}`) }))} />
          )}
          {step === 'weight' && (
            <Segmented label={t('macroHelp.unitLabel')} value={calc.weightUnit} onChange={calc.setWeightUnit}
              options={(['kg', 'lb'] as const).map((u) => ({ value: u, label: t(`macroHelp.units.${u}`) }))} />
          )}
          <p className="macro-calc__issue" role="alert">{issue}</p>
        </div>
      </>
    );
    // Held down, Next would take the focus and close the keyboard before the next question opens it again.
    foot = <Button block onPointerDown={(e) => e.preventDefault()} onClick={next}>{t('app.next')}</Button>;
  } else if (step === 'result') {
    const est = calc.estimate;
    if (est) {
      const split = calc.split(est);
      body = (
        <div className="macro-calc__result">
          <p className="macro-calc__label">{t('macroHelp.resultTitle')}</p>
          <Ring share={est.dinnerShare} kcal={calc.formatNumber(est.kcal)} />
          <p className="macro-calc__day">
            {t('macroHelp.dayShare', { share: calc.percent(est.dinnerShare), kcal: calc.formatNumber(est.dayKcal), aim: t(`macroHelp.aims.${est.aim}`) })}
          </p>
          {calc.sex === 'unsaid' && <p className="macro-calc__note">{t('macroHelp.unsaidNote')}</p>}
          {est.extrasKcal > 0 && <p className="macro-calc__note">{t('macroHelp.extrasOn', { kcal: est.extrasKcal })}</p>}
          <div className="macro-calc__macros">
            {split.map((m) => (
              <div key={m.key} className={`macro-calc__macro macro-calc__macro--${m.key}`}>
                <span className="macro-calc__macro-icon" aria-hidden><Icon name={MACRO_ICONS[m.key]} size={19} strokeWidth={2.1} /></span>
                <span className="macro-calc__macro-value tabular">{m.grams} {t('goals.gramsUnit')}</span>
                <span className="macro-calc__macro-label">{t(`goals.${m.key}`)}</span>
              </div>
            ))}
          </div>
          <div className="macro-calc__inputs">
            <span>{calc.inputsLine}</span>
            <button type="button" onClick={() => go(0)}>{t('macroHelp.edit')}</button>
          </div>
        </div>
      );
      foot = (
        <>
          <Button block onClick={() => onUse(est, est.aim)}>{t('macroHelp.use')}</Button>
          <p className="macro-calc__disclaimer">{t('macroHelp.disclaimer')}</p>
        </>
      );
    }
  } else {
    const c = calc.choices(step);
    const text = {
      sex: [t('macroHelp.sexTitle'), t('macroHelp.privacy')],
      activity: [t('macroHelp.activity'), t('macroHelp.activitySub')],
      goal: [t('macroHelp.goal'), undefined],
      size: [t('macroHelp.sizeTitle'), t('macroHelp.sizeSub')],
    }[step];
    body = (
      <>
        {title(text[0]!, text[1])}
        <ChoiceCards label={text[0]!} options={c.options} selected={c.selected} onPick={(v) => { c.pick(v); go(index + 1); }} />
      </>
    );
  }

  const answers = step === 'result' ? [] : CALC_STEPS.slice(0, index);
  return (
    <main className="screen screen--plain macro-calc" style={{ '--kb': `${keyboard}px` } as CSSProperties}>
      <div className="macro-calc__bar">
        <button type="button" className="icon-btn icon-btn--filled" aria-label={t('app.close')} onClick={onClose}>
          <Icon name="x" />
        </button>
        <Dots index={dotIndex(index)} />
        {step === 'size'
          ? <button type="button" className="macro-calc__skip" onClick={() => go(index + 1)}>{t('ob.skip')}</button>
          : <span className="macro-calc__bar-gap" />}
      </div>
      {answers.length > 0 && (
        <div className="macro-calc__answers">
          {answers.map((s, i) => {
            const answer = calc.answerText(s);
            return answer && (
              <button key={s} type="button" className="macro-calc__answer" aria-label={t('macroHelp.change', { answer })} onClick={() => go(i)}>
                {answer}
              </button>
            );
          })}
        </div>
      )}
      <div key={index} className={`macro-calc__q${shown.back ? ' macro-calc__q--back' : ''}`}>{body}</div>
      {foot && <div className="macro-calc__foot">{foot}</div>}
    </main>
  );
}
