// "Mangent aussi": the household's extra eaters, each with age band and
// portion, and "Ajouter une personne" (the web app's components/EaterList.tsx).
// A row opens the sheet to edit it. In onboarding (04e) and household settings.
import { useState } from 'react';
import { View } from 'react-native';
import { useI18n } from '@platform/i18n';
import { type Eater, portionText, useEaters } from '@web/lib/eaters.ts';
import { Avatar, Icon, List, ListRow, T } from '@/components/ui.tsx';
import { radius, space, useTheme } from '@/theme/index.tsx';
import { EaterSheet } from './EaterSheet.tsx';

export function useAgeBandLabel() {
  const { t } = useI18n();
  return (b: Eater['age_band']) => t(`eaters.bands.${b === '14+' ? 'adult' : b === '4-8' ? 'young' : 'older'}`);
}

export function EaterList() {
  const { t } = useI18n();
  const { c } = useTheme();
  const { data: eaters, reload } = useEaters();
  const bandLabel = useAgeBandLabel();
  const [editing, setEditing] = useState<Eater | null | 'new'>(null);
  return (
    <>
      <List>
        {(eaters ?? []).map((e) => (
          // The extra eaters' colour: sage, "eats, doesn't choose".
          <ListRow key={e.id} icon={<Avatar name={e.name} color={c.sage} />} title={e.name} meta={bandLabel(e.age_band)}
            value={(
              <View style={{ paddingHorizontal: space(3), paddingVertical: 3, borderRadius: radius.chip, backgroundColor: c['sage-soft'] }}>
                <T v="caption" color="sage-strong">{t('eaters.portionOf', { n: portionText(e.portion) })}</T>
              </View>
            )}
            chevron onPress={() => setEditing(e)} />
        ))}
        <ListRow key="add" accent chevron={false}
          icon={(
            <View style={{ width: 30, height: 30, borderRadius: 15, borderWidth: 1.5, borderStyle: 'dashed', borderColor: c['line-strong'], alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="plus" size={16} color={c['accent-text']} />
            </View>
          )}
          title={t('eaters.add')} onPress={() => setEditing('new')} />
      </List>
      <EaterSheet open={editing !== null} eater={editing === 'new' ? null : editing}
        onClose={() => { setEditing(null); void reload(); }} />
    </>
  );
}
