// 05 Diet: one of five, each with an icon. Saved as the taste rule 'diet'
// (no rule = eats everything); filters every deck this person eats from.
import { useState } from 'react';
import { Icon } from '../../components/Icon.tsx';
import { Button, Screen } from '../../components/ui.tsx';
import { useI18n } from '../../i18n/index.tsx';
import { useSetup } from '../../lib/onboarding.ts';
import { useNavigate } from 'react-router';
import { useLive, useSave } from '../../lib/hooks.ts';
import { useSession } from '../../lib/session.tsx';
import { DIET_ICONS, loadDiet, saveDiet } from '../../lib/diet.ts';
import { useAsync } from '../../lib/useAsync.ts';
import { DIETS, type Diet } from '../../lib/types.ts';
import { Step } from './Step.tsx';

/** The diets as radio cards; shared with Us > Tastes. */
export function DietOptions({ value, onChange }: { value: Diet; onChange: (d: Diet) => void }) {
  const { t } = useI18n();
  return (
    <div className="stack stack--sm" role="radiogroup" aria-label={t('tastes.diet')}>
      {DIETS.map((d) => (
        <button key={d} type="button" role="radio" aria-checked={value === d} className="card option" onClick={() => onChange(d)}>
          <span className={`icon-tile icon-tile--${DIET_ICONS[d].tile}`}><Icon name={DIET_ICONS[d].icon} size={22} /></span>
          <span className="option__text">
            <span className="option__title">{t(`tastes.diets.${d}`)}</span>
            <span className="option__meta">{t(`tastes.dietMeta.${d}`)}</span>
          </span>
          <span className="option__radio">{value === d && <Icon name="check" size={14} strokeWidth={3} />}</span>
        </button>
      ))}
    </div>
  );
}

export function DietScreen() {
  const { t } = useI18n();
  const { userId } = useSession();
  const setup = useSetup('diet');
  const save = useSave();
  // Back from a later step: show what was saved, unless the person already tapped one.
  const saved = useAsync(() => loadDiet(userId!), [userId]);
  const [picked, setPicked] = useState<Diet | null>(null);
  const diet = picked ?? saved.data ?? 'everything';
  const [busy, setBusy] = useState(false);

  const next = async () => {
    setBusy(true);
    const ok = await save(saveDiet(userId!, diet));
    setBusy(false);
    if (ok) setup.next();
  };

  return (
    // Saving before the saved diet loads would replace it with the default.
    <Step back={setup.back} progress={setup} title={t('ob.diet.title')} action={{ onClick: () => void next(), disabled: busy || (saved.loading && !picked) }}>
      <DietOptions value={diet} onChange={setPicked} />
    </Step>
  );
}

/** Us > Preferences > Your tastes > Diet: the same options, saved as they're tapped. */
export function DietEditScreen() {
  const { t } = useI18n();
  const { userId } = useSession();
  const navigate = useNavigate();
  const save = useSave();
  const { data, reload } = useLive<Diet>(`diet:${userId}`, () => loadDiet(userId!));
  const [picked, setPicked] = useState<Diet | null>(null);
  const value = picked ?? data ?? 'everything';
  const choose = async (d: Diet) => {
    setPicked(d);
    if (!(await save(saveDiet(userId!, d)))) setPicked(null);
    await reload();
  };
  return (
    <Screen back title={t('tastes.diet')} plain>
      <DietOptions value={value} onChange={(d) => void choose(d)} />
      <div className="spacer spacer--gap" />
      <Button block onClick={() => navigate(-1)}>{t('app.done')}</Button>
    </Screen>
  );
}
