// Kitchen equipment (creator, before the taste test; also Us > Equipment,
// `editing`): twelve appliances, as designed. Saved on the household
// (households.equipment); the deck never deals a recipe needing one it lacks.
import { useState } from 'react';
import { useRouter } from 'expo-router';
import { APPLIANCES, type Appliance } from '@logic/facets.ts';
import { useSave } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { supabase } from '@platform/supabase';
import { APPLIANCE_LABEL, APPLIANCE_PATHS, DEFAULT_EQUIPMENT } from '@web/lib/equipment.ts';
import { useSetup } from './setup.ts';
import { Step } from './Step.tsx';
import { Tile, TileGrid } from './Tiles.tsx';

export function EquipmentScreen({ editing }: { editing?: boolean }) {
  const { t } = useI18n();
  const router = useRouter();
  const { household, refresh } = useSession();
  const setup = useSetup('equipment');
  const saved = household?.equipment as Appliance[] | null | undefined;
  const [have, setHave] = useState<Set<Appliance>>(() => new Set(saved ?? DEFAULT_EQUIPMENT));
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
    if (editing) router.back();
    else setup.next();
  };

  return (
    <Step back={editing ? true : setup.back} progress={editing ? undefined : setup} onSkip={editing ? undefined : setup.next}
      title={t('ob.equipment.title')}
      action={{ label: editing ? t('app.save') : undefined, onPress: () => void next(), disabled: busy }}>
      <TileGrid>
        {APPLIANCES.map((a) => (
          <Tile key={a} on={have.has(a)} onPress={() => toggle(a)} path={APPLIANCE_PATHS[a]} name={t(`ob.equipment.items.${APPLIANCE_LABEL[a]}`)} />
        ))}
      </TileGrid>
    </Step>
  );
}
