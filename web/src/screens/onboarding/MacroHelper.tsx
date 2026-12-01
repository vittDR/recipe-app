// Goals > "Help me find my macros": height, weight, age, sex and activity give
// a dinner target (logic/macroEstimate.ts). Nothing typed here is saved or
// sent: it lives in this component's state and is gone when the page closes.
// Only the targets come back to Goals, and only if the person taps "Use these".
import { useEffect, useState } from 'react';
import { Icon } from '../../components/Icon.tsx';
import { Segmented } from '../../components/ui.tsx';
import { ACTIVITIES, BODY_LIMITS, bodyIsValid, dinnerMacros, type Activity, type DinnerMacros, type Sex } from '@logic/macroEstimate.ts';
import { useI18n } from '../../i18n/index.tsx';
import { Step } from './Step.tsx';

type NumberField = keyof typeof BODY_LIMITS;

function NumberInput({ field, label, unit, value, onChange }: {
  field: NumberField; label: string; unit: string; value: string; onChange: (v: string) => void;
}) {
  const { min, max } = BODY_LIMITS[field];
  const n = Number(value);
  const outOfRange = value !== '' && (!Number.isFinite(n) || n < min || n > max);
  return (
    <label className="body-field">
      <span className="body-field__label">{label}</span>
      <span className={`body-field__box${outOfRange ? ' body-field__box--bad' : ''}`}>
        <input type="text" inputMode="decimal" enterKeyHint="next" autoComplete="off" value={value}
          aria-label={`${label} (${unit})`} aria-invalid={outOfRange || undefined}
          onChange={(e) => onChange(e.target.value.replace(',', '.').replace(/[^\d.]/g, '').slice(0, 5))} />
        <span className="body-field__unit">{unit}</span>
      </span>
    </label>
  );
}

export function MacroHelper({ onBack, onUse }: { onBack: () => void; onUse: (m: DinnerMacros) => void }) {
  const { t, locale } = useI18n();
  const [height, setHeight] = useState('');
  const [weight, setWeight] = useState('');
  const [age, setAge] = useState('');
  const [sex, setSex] = useState<Sex | null>(null);
  const [activity, setActivity] = useState<Activity | null>(null);

  // Opens at the top, like a new page.
  useEffect(() => { document.querySelector('.scroller')?.scrollTo(0, 0); }, []);

  const body = { heightCm: Number(height), weightKg: Number(weight), age: Number(age), sex: sex ?? undefined, activity: activity ?? undefined };
  const result = height && weight && age && bodyIsValid(body) ? dinnerMacros(body) : null;

  return (
    <Step back={onBack} title={t('macroHelp.title')} subtitle={t('macroHelp.subtitle')}
      action={{ label: t('macroHelp.use'), onClick: () => result && onUse(result), disabled: !result }}>
      <div className="stack stack--sm">
        <p className="privacy-note">
          <Icon name="lock" size={18} />
          <span><strong>{t('macroHelp.privacyTitle')}</strong> {t('macroHelp.privacy')}</span>
        </p>

        <div className="card body-card">
          <div className="body-card__row">
            <NumberInput field="heightCm" label={t('macroHelp.height')} unit="cm" value={height} onChange={setHeight} />
            <NumberInput field="weightKg" label={t('macroHelp.weight')} unit="kg" value={weight} onChange={setWeight} />
            <NumberInput field="age" label={t('macroHelp.age')} unit={t('macroHelp.years')} value={age} onChange={setAge} />
          </div>
          <div className="body-field">
            <span className="body-field__label">{t('macroHelp.sex')}</span>
            <Segmented<Sex | ''> label={t('macroHelp.sex')} value={sex ?? ''} onChange={(v) => setSex(v || null)} options={[
              { value: 'female', label: t('macroHelp.female') },
              { value: 'male', label: t('macroHelp.male') },
            ]} />
          </div>
        </div>

        <h2 className="body-heading">{t('macroHelp.activity')}</h2>
        <div className="stack stack--sm" role="radiogroup" aria-label={t('macroHelp.activity')}>
          {ACTIVITIES.map((a) => (
            <button key={a} type="button" role="radio" aria-checked={activity === a} className="card option option--plain" onClick={() => setActivity(a)}>
              <span className="option__text">
                <span className="option__title">{t(`macroHelp.activities.${a}`)}</span>
                <span className="option__meta">{t(`macroHelp.activityMeta.${a}`)}</span>
              </span>
              <span className="option__radio">{activity === a && <Icon name="check" size={14} strokeWidth={3} />}</span>
            </button>
          ))}
        </div>

        <div className={`card estimate${result ? '' : ' estimate--empty'}`} aria-live="polite">
          <span className="estimate__label"><Icon name="sparkle" size={16} />{t('macroHelp.result')}</span>
          {result ? (
            <>
              <div className="estimate__kcal tabular">{result.kcal.toLocaleString(locale)} <span>{t('goals.kcalUnit')}</span></div>
              <div className="estimate__grid">
                {(['protein', 'carbs', 'fat', 'fibre'] as const).map((k) => (
                  <span key={k}><b className="tabular">{result[k]} {t('goals.gramsUnit')}</b>{t(`goals.${k}`)}</span>
                ))}
              </div>
              <p className="estimate__note">{t('macroHelp.note')}</p>
            </>
          ) : <p className="estimate__note">{t('macroHelp.fillIn')}</p>}
        </div>
      </div>
    </Step>
  );
}
