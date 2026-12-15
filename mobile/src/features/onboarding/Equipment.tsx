// Kitchen equipment (creator, before the taste test; also Us > Equipment,
// `editing`): twelve appliances, as designed. Saved on the household
// (households.equipment); the deck never deals a recipe needing one it lacks.
import { useState } from 'react';
import { APPLIANCES, type Appliance } from '@logic/facets.ts';
import { useSave } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { supabase } from '@platform/supabase';
import { APPLIANCE_LABEL, APPLIANCE_PATHS, DEFAULT_EQUIPMENT } from '@shared/lib/equipment.ts';
import { toggled } from '@shared/lib/sets.ts';
import { useStepFlow } from './setup.ts';
import { Step } from './Step.tsx';
import { Tile, TileGrid } from './Tiles.tsx';

export function EquipmentScreen({ editing }: { editing?: boolean }) {
  const { t } = useI18n();
  const { household, refresh } = useSession();
  const flow = useStepFlow('equipment', editing);
  const saved = household?.equipment as Appliance[] | null | undefined;
  const [have, setHave] = useState<Set<Appliance>>(() => new Set(saved ?? DEFAULT_EQUIPMENT));
  const save = useSave();
  const [busy, setBusy] = useState(false);

  const toggle = (a: Appliance) => setHave((h) => toggled(h, a));

  const next = async () => {
    setBusy(true);
    const ok = await save(supabase.from('households').update({ equipment: APPLIANCES.filter((a) => have.has(a)) }).eq('id', household!.id));
    if (ok) await refresh();
    setBusy(false);
    if (!ok) return;
    flow.done();
  };

  return (
    <Step {...flow.stepProps}
      title={t('ob.equipment.title')}
      action={{ label: flow.actionLabel, onPress: () => void next(), disabled: busy }}>
      <TileGrid>
        {APPLIANCES.map((a) => (
          <Tile key={a} on={have.has(a)} onPress={() => toggle(a)} path={APPLIANCE_PATHS[a]} name={t(`ob.equipment.items.${APPLIANCE_LABEL[a]}`)} />
        ))}
      </TileGrid>
    </Step>
  );
}
