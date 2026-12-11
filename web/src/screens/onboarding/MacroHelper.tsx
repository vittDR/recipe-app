// Goals > "Not sure what you need?": the macro calculator, one question per
// screen (design/HANDOFF-redesign.md 1.5): Sex → Age → Height → Weight →
// Activity → Goal → Dinner size and Dessert or starter (both optional) → the
// dinner target. Every question says that nothing leaves the device. The answers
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
import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { Icon } from '../../components/Icon.tsx';
import { Button, Segmented } from '../../components/ui.tsx';
import { type Aim, type DinnerEstimate } from '@logic/macroEstimate.ts';
import { useI18n } from '../../i18n/index.tsx';
import { MACRO_ICONS } from '../../lib/goals.ts';
import {
  CALC_DOTS, CALC_STEPS, dotIndex, isNumberStep, isOptionalStep, useMacroCalc, type CalcChoice, type CalcPart, type CalcStep,
} from '../../lib/macroCalc.ts';

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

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
function ChoiceCards({ label, options, selected, onPick, aside }: {
  label: string; options: CalcChoice[]; selected: string | null; onPick: (v: string) => void;
  /** Under the cards, centred: an answer offered as a quiet text button ("Prefer not to say"). */
  aside?: CalcChoice;
}) {
  return (
    <div className="macro-calc__choices" role="radiogroup" aria-label={label}>
      <div className="macro-calc__cards">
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
      {aside && (
        <button type="button" role="radio" aria-checked={aside.value === selected} className="macro-calc__aside" onClick={() => onPick(aside.value)}>
          {aside.label}
        </button>
      )}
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
  // The keyboard is already up (the keeper held it, see MacroHelper): taking
  // the focus from code keeps it there on iOS, where focus() outside a tap
  // only selects the text.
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

/** How long the result's ring and number take to fill (ms); what follows fades in after. */
const COUNT_MS = 1600;

/**
 * 0 → 1 over COUNT_MS, fast at first and slowing to a stop (quartic ease-out),
 * so the ring and the number arrive together. 1 at once with reduced motion.
 */
function useCountUp(): number {
  const [p, setP] = useState(() => (reducedMotion() ? 1 : 0));
  useEffect(() => {
    if (p === 1) return;
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const x = Math.min(1, (now - start) / COUNT_MS);
      setP(1 - (1 - x) ** 4);
      if (x < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return p;
}

/** The result's ring: dinner's share of the day, filling with the number counting up. */
function Ring({ share, kcal, format }: { share: number; kcal: number; format: (n: number) => string }) {
  const { t } = useI18n();
  const p = useCountUp();
  const r = 89;
  const around = 2 * Math.PI * r;
  return (
    <div className="macro-calc__ring" role="img" aria-label={`${format(kcal)} ${t('macroHelp.perDinner')}`}>
      <svg width="196" height="196" viewBox="0 0 196 196" aria-hidden>
        <circle cx="98" cy="98" r={r} fill="none" stroke="var(--accent-soft)" strokeWidth="14" />
        {p > 0 && (
          <circle cx="98" cy="98" r={r} fill="none" stroke="var(--accent)" strokeWidth="14" strokeLinecap="round"
            strokeDasharray={`${share * p * around} ${around}`} transform="rotate(-90 98 98)" />
        )}
      </svg>
      <div className="macro-calc__ring-text" aria-hidden>
        <Icon name="bolt" size={22} strokeWidth={2.2} />
        <span className="macro-calc__kcal tabular">{format(Math.round(kcal * p))}</span>
        <span className="macro-calc__per">{t('macroHelp.perDinner')}</span>
      </div>
    </div>
  );
}

/** "No data is shared": a lock and a phone, on every question. */
function OnDevice() {
  const { t } = useI18n();
  return (
    <p className="macro-calc__private">
      <span className="macro-calc__private-icons" aria-hidden><Icon name="lock" size={15} strokeWidth={2.2} /><Icon name="phone" size={15} strokeWidth={2.2} /></span>
      {t('macroHelp.onDevice')}
    </p>
  );
}

/**
 * A field off screen that holds the keyboard between number questions: the
 * tap that leaves one focuses it, so iOS keeps the keyboard up while the next
 * question's field mounts and takes the focus over. Without it, the keyboard
 * closes, and the next field is selected without the keyboard opening.
 */
function KeyboardKeeper({ keeper }: { keeper: RefObject<HTMLInputElement | null> }) {
  return <input ref={keeper} className="macro-calc__keeper" type="text" inputMode="numeric" tabIndex={-1} aria-hidden autoComplete="off" />;
}

export function MacroHelper({ page, onPage, onClose, onUse }: {
  /** The question shown, from 1 (sex) to 9 (the result). */
  page: number;
  /** Go to another question (1-based). */
  onPage: (page: number) => void;
  onClose: () => void;
  onUse: (e: DinnerEstimate, aim: Aim) => void;
}) {
  const { t } = useI18n();
  const [imperial] = useState(usesImperial);
  const calc = useMacroCalc({ imperial });
  const keyboard = useKeyboardInset();
  const keeper = useRef<HTMLInputElement>(null);
  // A question can't show before the ones it needs (after a reload, say).
  const index = calc.reachable(Math.max(0, page - 1));
  const step: CalcStep = CALC_STEPS[index];
  // Forward slides in from the right, back from the left.
  const [shown, setShown] = useState({ index, back: false });
  if (shown.index !== index) setShown({ index, back: index < shown.index });
  const [tried, setTried] = useState(-1);
  const go = (i: number) => {
    if (i === index) return;
    // Still inside the tap: hold the keyboard for the number question coming.
    if (isNumberStep(CALC_STEPS[i])) keeper.current?.focus({ preventScroll: true });
    else keeper.current?.blur();
    onPage(i + 1);
  };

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
    foot = (
      <>
        <OnDevice />
        <Button block onPointerDown={(e) => e.preventDefault()} onClick={next}>{t('app.next')}</Button>
      </>
    );
  } else if (step === 'result') {
    const est = calc.estimate;
    if (est) {
      const split = calc.split(est);
      // After the count: the day line and the macros, then the answers, then the button.
      const after = (ms: number) => ({ '--delay': `${COUNT_MS - 200 + ms}ms` }) as CSSProperties;
      body = (
        <div className="macro-calc__result">
          <p className="macro-calc__label">{t('macroHelp.resultTitle')}</p>
          <Ring share={est.dinnerShare} kcal={est.kcal} format={calc.formatNumber} />
          <div className="macro-calc__later" style={after(0)}>
            <p className="macro-calc__day">
              {t('macroHelp.dayShare', { share: calc.percent(est.dinnerShare), kcal: calc.formatNumber(est.dayKcal), aim: t(`macroHelp.aims.${est.aim}`) })}
            </p>
            {calc.sex === 'unsaid' && <p className="macro-calc__note">{t('macroHelp.unsaidNote')}</p>}
            {est.extrasKcal > 0 && <p className="macro-calc__note">{t('macroHelp.extrasOn', { kcal: est.extrasKcal })}</p>}
          </div>
          <div className="macro-calc__macros">
            {split.map((m, i) => (
              <div key={m.key} className={`macro-calc__macro macro-calc__macro--${m.key} macro-calc__later`} style={after(120 + i * 90)}>
                <span className="macro-calc__macro-icon" aria-hidden><Icon name={MACRO_ICONS[m.key]} size={19} strokeWidth={2.1} /></span>
                <span className="macro-calc__macro-value tabular">{m.grams} {t('goals.gramsUnit')}</span>
                <span className="macro-calc__macro-label">{t(`goals.${m.key}`)}</span>
              </div>
            ))}
          </div>
          <div className="macro-calc__inputs macro-calc__later" style={after(700)}>
            <span>{calc.inputsLine}</span>
            <button type="button" onClick={() => go(0)}>{t('macroHelp.edit')}</button>
          </div>
        </div>
      );
      foot = (
        <div className="macro-calc__later" style={after(1000)}>
          <Button block onClick={() => onUse(est, est.aim)}>{t('macroHelp.use')}</Button>
          <p className="macro-calc__disclaimer">{t('macroHelp.disclaimer')}</p>
        </div>
      );
    }
  } else {
    const c = calc.choices(step);
    const text = {
      sex: [t('macroHelp.sexTitle'), undefined],
      activity: [t('macroHelp.activity'), t('macroHelp.activitySub')],
      goal: [t('macroHelp.goal'), undefined],
      size: [t('macroHelp.sizeTitle'), t('macroHelp.sizeSub')],
      extras: [t('macroHelp.extrasTitle'), t('macroHelp.extrasSub')],
    }[step];
    // Sex: two cards, and "Prefer not to say" as a quiet button under them.
    const aside = step === 'sex' ? c.options.find((o) => o.value === 'unsaid') : undefined;
    body = (
      <>
        {title(text[0]!, text[1])}
        <ChoiceCards label={text[0]!} options={c.options.filter((o) => o !== aside)} aside={aside} selected={c.selected}
          onPick={(v) => { c.pick(v); go(index + 1); }} />
      </>
    );
    foot = <OnDevice />;
  }

  const answers = step === 'result' ? [] : CALC_STEPS.slice(0, index);
  return (
    <main className={`screen screen--plain macro-calc${keyboard > 0 ? ' macro-calc--keyboard' : ''}`} style={{ '--kb': `${keyboard}px` } as CSSProperties}>
      <KeyboardKeeper keeper={keeper} />
      <div className="macro-calc__bar">
        <button type="button" className="icon-btn icon-btn--filled" aria-label={t('app.close')} onClick={onClose}>
          <Icon name="x" />
        </button>
        <Dots index={dotIndex(index)} />
        {isOptionalStep(step)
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
