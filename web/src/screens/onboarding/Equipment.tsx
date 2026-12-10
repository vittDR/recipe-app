// Kitchen equipment (creator, before the taste test; also Us > Préférences,
// `editing`): twelve appliances, as designed. Saved on the household
// (households.equipment); the deck never deals a recipe needing one it lacks
// (logic/facets.ts missingAppliances): today the oven, air fryer or blender.
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { APPLIANCES, type Appliance } from '@logic/facets.ts';
import { APPLIANCE_LABEL, APPLIANCE_PATHS as PATHS, DEFAULT_EQUIPMENT as DEFAULTS } from '../../lib/equipment.ts';
import { Icon } from '../../components/Icon.tsx';
import { useI18n } from '../../i18n/index.tsx';
import { useSave } from '../../lib/hooks.ts';
import { useSetup } from '../../lib/onboarding.ts';
import { useSession } from '../../lib/session.tsx';
import { supabase } from '../../lib/supabase.ts';
import { Step } from './Step.tsx';

export function EquipmentScreen({ editing }: { editing?: boolean }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { household, refresh } = useSession();
  const setup = useSetup('equipment');
  const saved = household?.equipment as Appliance[] | null | undefined;
  const [have, setHave] = useState<Set<Appliance>>(() => new Set(saved ?? DEFAULTS));
  const save = useSave();
  const [busy, setBusy] = useState(false);

  const toggle = (a: Appliance) => setHave((h) => {
    const next = new Set(h);
    if (next.has(a)) next.delete(a);
    else next.add(a);
    return next;
  });

  const next = async () => {
    setBusy(true);
    const ok = await save(supabase.from('households').update({ equipment: APPLIANCES.filter((a) => have.has(a)) }).eq('id', household!.id));
    if (ok) await refresh();
    setBusy(false);
    if (!ok) return;
    if (editing) navigate(-1);
    else setup.next();
  };

  return (
    <Step back={editing ? true : setup.back} progress={editing ? undefined : setup} onSkip={editing ? undefined : setup.next}
      title={t('ob.equipment.title')}
      action={{ label: editing ? t('app.save') : undefined, onClick: () => void next(), disabled: busy }}>
      <div className="appliances">
        {APPLIANCES.map((a) => (
          <button key={a} type="button" className="appliance" aria-pressed={have.has(a)} onClick={() => toggle(a)}>
            {have.has(a) && <span className="appliance__check" aria-hidden><Icon name="check" size={11} strokeWidth={3.6} /></span>}
            <svg width="36" height="36" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="1.9"
              strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d={PATHS[a]} />
            </svg>
            <span className="appliance__name">{t(`ob.equipment.items.${APPLIANCE_LABEL[a]}`)}</span>
          </button>
        ))}
      </div>
    </Step>
  );
}
