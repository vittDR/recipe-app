// Goals > "Work it out for me": height, weight, age, sex, activity and aim give
// a dinner calorie and protein target (logic/macroEstimate.ts). Nothing typed
// here is saved or sent, not even the unit choice: it lives in this
// component's state and is gone when the page closes. Only the two targets and
// the aim go back to Goals, and only if the person taps "Use these".
//
// Goals opens it as a history entry of its own (Goals.tsx), so the back
// button, a swipe back and Android's back all land on Goals.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from '../../components/Icon.tsx';
import { Button, Segmented } from '../../components/ui.tsx';
import {
  ACTIVITIES, AIMS, BODY_LIMITS, bodyIsValid, cmFromFtIn, dinnerEstimate, ftInFromCm, inRange, isMinor, kgFromLb, lbFromKg,
  type Activity, type Aim, type DinnerEstimate, type Sex,
} from '@logic/macroEstimate.ts';
import { useI18n } from '../../i18n/index.tsx';
import { Step } from './Step.tsx';

type Units = 'metric' | 'imperial';

/** Imperial first where people measure in feet and pounds; only offered in English. */
const defaultUnits = (): Units => (/^en-(US|LR)$|^my\b/i.test(navigator.language) ? 'imperial' : 'metric');

/** A number in a box with its unit right after it. Enter moves to the next field. */
function NumberBox({ value, onChange, onBlur, placeholder, unit, label, invalid, maxLength = 3 }: {
  value: string; onChange: (v: string) => void; onBlur: () => void; placeholder: string; unit?: string; label: string;
  invalid: boolean; maxLength?: number;
}) {
  const shown = value || placeholder;
  return (
    <span className="num-box__part">
      <input type="text" inputMode="numeric" pattern="[0-9]*" enterKeyHint="next" autoComplete="off" value={value} placeholder={placeholder}
        aria-label={label} aria-invalid={invalid || undefined} style={{ width: `${Math.max(2, shown.length) + 0.3}ch` }}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, maxLength))}
        onBlur={onBlur}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return;
          e.preventDefault();
          const inputs = [...document.querySelectorAll<HTMLInputElement>('.body-card input')];
          const next = inputs[inputs.indexOf(e.currentTarget) + 1];
          if (next) next.focus(); else e.currentTarget.blur();
        }} />
      {unit && <span className="num-box__unit">{unit}</span>}
    </span>
  );
}

function BodyField({ label, error, children }: { label: string; error: string | null; children: ReactNode }) {
  return (
    <div className="body-field">
      <span className="body-field__label">{label}</span>
      {/* A tap anywhere in the box goes to its first field. */}
      <div className={`num-box${error ? ' num-box--bad' : ''}`}
        onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.querySelector('input')?.focus(); }}>
        {children}
      </div>
      {error && <span className="body-field__error">{error}</span>}
    </div>
  );
}

export function MacroHelper({ initialAim, onBack, onUse }: {
  initialAim: Aim; onBack: () => void; onUse: (e: DinnerEstimate, aim: Aim) => void;
}) {
  const { t, tn, locale } = useI18n();
  const [units, setUnits] = useState<Units>(() => (locale === 'en' ? defaultUnits() : 'metric'));
  const [f, setF] = useState({ cm: '', kg: '', ft: '', inches: '', lb: '', age: '' });
  const [touched, setTouched] = useState({ height: false, weight: false, age: false });
  const [sex, setSex] = useState<Sex | null>(null);
  const [activity, setActivity] = useState<Activity | null>(null);
  const [aim, setAim] = useState<Aim>(initialAim);
  const set = (k: keyof typeof f) => (v: string) => setF((s) => ({ ...s, [k]: v }));
  const touch = (k: keyof typeof touched) => () => setTouched((s) => ({ ...s, [k]: true }));

  // Opens at the top, like a new page.
  useEffect(() => { document.querySelector('.scroller')?.scrollTo(0, 0); }, []);

  const num = (s: string) => (s === '' ? Number.NaN : Number(s));
  const metric = units === 'metric';
  const heightGiven = metric ? f.cm !== '' : f.ft !== '';
  const heightCm = metric ? num(f.cm) : cmFromFtIn(num(f.ft), f.inches === '' ? 0 : num(f.inches));
  const weightKg = metric ? num(f.kg) : kgFromLb(num(f.lb));
  const age = num(f.age);
  const minor = isMinor(age);

  const fmt = (n: number) => n.toLocaleString(locale);
  const heightRange = metric
    ? `${BODY_LIMITS.heightCm.min}–${BODY_LIMITS.heightCm.max} cm`
    : (() => { const a = ftInFromCm(BODY_LIMITS.heightCm.min); const b = ftInFromCm(BODY_LIMITS.heightCm.max); return `${a.ft}′${a.inches}″–${b.ft}′${b.inches}″`; })();
  const weightRange = metric
    ? `${BODY_LIMITS.weightKg.min}–${BODY_LIMITS.weightKg.max} kg`
    : `${fmt(lbFromKg(BODY_LIMITS.weightKg.min))}–${fmt(lbFromKg(BODY_LIMITS.weightKg.max))} lb`;
  // Checked once the field is left, never while typing ("1" on the way to "178").
  const heightBad = touched.height && heightGiven && !inRange('heightCm', heightCm);
  const weightBad = touched.weight && (metric ? f.kg : f.lb) !== '' && !inRange('weightKg', weightKg);
  const ageBad = touched.age && f.age !== '' && !minor && !inRange('age', age);

  const body = { heightCm, weightKg, age, sex: sex ?? undefined, activity: activity ?? undefined, aim };
  const result = bodyIsValid(body) ? dinnerEstimate(body) : null;
  const missing = [heightGiven && inRange('heightCm', heightCm), inRange('weightKg', weightKg), inRange('age', age), !!sex, !!activity]
    .filter((ok) => !ok).length;

  // Screen readers hear the estimate when it first appears, not on every keystroke.
  const [announcement, setAnnouncement] = useState('');
  const hadResult = useRef(false);
  const ready = result ? t('macroHelp.ready', { kcal: fmt(result.kcal), protein: result.protein }) : null;
  useEffect(() => {
    if (ready && !hadResult.current) setAnnouncement(ready);
    hadResult.current = !!ready;
  }, [ready]);

  const switchUnits = (u: Units) => {
    // Carry what's typed across, so switching doesn't wipe the form.
    if (u === 'imperial') {
      const h = num(f.cm) > 0 ? ftInFromCm(num(f.cm)) : null;
      setF((s) => ({ ...s, ft: h ? String(h.ft) : '', inches: h ? String(h.inches) : '', lb: num(f.kg) > 0 ? String(lbFromKg(num(f.kg))) : '' }));
    } else {
      setF((s) => ({
        ...s,
        cm: heightGiven && heightCm > 0 ? String(Math.round(heightCm)) : '',
        kg: weightKg > 0 ? String(Math.round(weightKg)) : '',
      }));
    }
    setUnits(u);
  };

  const bar = (
    <div className="estimate-bar">
      <div className="estimate-bar__body">
        {minor ? (
          <p className="estimate-bar__hint">{t('macroHelp.minor')}</p>
        ) : result ? (
          <>
            <div className="estimate-bar__numbers tabular">
              <b>{fmt(result.kcal)}</b> {t('goals.kcalUnit')}<span className="estimate-bar__dot">·</span><b>{result.protein}</b> {t('goals.gramsUnit')} {t('goals.proteinShort')}
            </div>
            <p className="estimate-bar__hint">
              {result.floored ? t('macroHelp.floored') : result.capped ? t('macroHelp.capped') : t('macroHelp.perDinner')}
            </p>
          </>
        ) : (
          <p className="estimate-bar__hint">{tn('macroHelp.missing', missing)}</p>
        )}
      </div>
      <Button block onClick={() => result && onUse(result, aim)} disabled={!result}>{t('macroHelp.use')}</Button>
    </div>
  );

  return (
    <Step className="macro-helper" back={onBack} title={t('macroHelp.title')} footer={bar}
      subtitle={<span className="privacy-line"><Icon name="lock" size={16} />{t('macroHelp.privacy')}</span>}>
      <div className="stack stack--sm">
        <div className="card body-card">
          {locale === 'en' && (
            <Segmented<Units> label={t('macroHelp.units')} value={units} onChange={switchUnits}
              options={[{ value: 'metric', label: 'cm · kg' }, { value: 'imperial', label: 'ft · lb' }]} />
          )}
          <div className="body-card__row">
            <BodyField label={t('macroHelp.height')} error={heightBad ? heightRange : null}>
              {metric ? (
                <NumberBox label={`${t('macroHelp.height')} (cm)`} unit="cm" placeholder="170" value={f.cm} onChange={set('cm')}
                  onBlur={touch('height')} invalid={heightBad} />
              ) : (
                <>
                  <NumberBox label={`${t('macroHelp.height')} (ft)`} unit="ft" placeholder="5" maxLength={1} value={f.ft} onChange={set('ft')}
                    onBlur={touch('height')} invalid={heightBad} />
                  <NumberBox label={`${t('macroHelp.height')} (in)`} unit="in" placeholder="7" maxLength={2} value={f.inches} onChange={set('inches')}
                    onBlur={touch('height')} invalid={heightBad} />
                </>
              )}
            </BodyField>
            <BodyField label={t('macroHelp.weight')} error={weightBad ? weightRange : null}>
              {metric ? (
                <NumberBox label={`${t('macroHelp.weight')} (kg)`} unit="kg" placeholder="70" value={f.kg} onChange={set('kg')}
                  onBlur={touch('weight')} invalid={weightBad} />
              ) : (
                <NumberBox label={`${t('macroHelp.weight')} (lb)`} unit="lb" placeholder="155" value={f.lb} onChange={set('lb')}
                  onBlur={touch('weight')} invalid={weightBad} />
              )}
            </BodyField>
            <BodyField label={t('macroHelp.age')} error={ageBad ? `${BODY_LIMITS.age.min}–${BODY_LIMITS.age.max}` : null}>
              <NumberBox label={t('macroHelp.age')} placeholder="35" value={f.age} onChange={set('age')} onBlur={touch('age')} invalid={ageBad} />
            </BodyField>
          </div>
          <div className="body-field">
            <span className="body-field__label">{t('macroHelp.sex')}</span>
            <div className={sex ? undefined : 'choose-unset'}>
              <Segmented<Sex | ''> label={t('macroHelp.sex')} value={sex ?? ''} onChange={(v) => setSex(v || null)} options={[
                { value: 'female', label: t('macroHelp.female') },
                { value: 'male', label: t('macroHelp.male') },
                { value: 'unspecified', label: t('macroHelp.unspecified') },
              ]} />
            </div>
            <span className="body-field__hint">{t('macroHelp.sexHint')}</span>
          </div>
        </div>

        <h2 className="body-heading">{t('macroHelp.activity')}</h2>
        <div className="card activity-list" role="radiogroup" aria-label={t('macroHelp.activity')}>
          {ACTIVITIES.map((a) => (
            <button key={a} type="button" role="radio" aria-checked={activity === a} className="activity-row" onClick={() => setActivity(a)}>
              <span className="activity-row__text">
                <span className="activity-row__title">{t(`macroHelp.activities.${a}`)}</span>
                <span className="activity-row__meta">{t(`macroHelp.activityMeta.${a}`)}</span>
              </span>
              <span className="option__radio">{activity === a && <Icon name="check" size={14} strokeWidth={3} />}</span>
            </button>
          ))}
        </div>

        <h2 className="body-heading">{t('macroHelp.aim')}</h2>
        <Segmented<Aim> label={t('macroHelp.aim')} value={aim} onChange={setAim}
          options={AIMS.map((a) => ({ value: a, label: t(`macroHelp.aims.${a}`) }))} />

        <p className="body-disclaimer">{t('macroHelp.disclaimer')}</p>
        <p className="sr-only" aria-live="polite">{announcement}</p>
      </div>
    </Step>
  );
}
