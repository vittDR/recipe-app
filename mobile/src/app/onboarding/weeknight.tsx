// 07 Weeknight (creator): the household's deck defaults, time, effort and
// envie. They prefill Ce soir's deck settings and can change for every deck
// (households.deck_defaults, web/src/lib/deckSettings.ts).
import { useState } from 'react';
import { View } from 'react-native';
import { FILTER_CUISINES, type DeckFilters } from '@logic/deckFilters.ts';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { supabase } from '@platform/supabase';
import { householdDefaults, type HouseholdDefaults } from '@web/lib/deckSettings.ts';
import type { Mood } from '@web/lib/types.ts';
import { Chip } from '@/components/ui.tsx';
import { useSetup } from '@/features/onboarding/setup.ts';
import { ChipRow, Step, StepGroup } from '@/features/onboarding/Step.tsx';
import { EFFORTS, MOODS, TIMES, useDeckLabels } from '@/features/tonight/DeckSettings.tsx';
import { space } from '@/theme/index.tsx';

const ENVIES = MOODS.filter((m) => m !== 'any' && m !== 'quick');

/** Adds or removes `v`; an emptied list is no filter. */
const toggle = <T,>(list: T[] | undefined, v: T): T[] | undefined => {
  const next = list?.includes(v) ? list.filter((x) => x !== v) : [...(list ?? []), v];
  return next.length ? next : undefined;
};

export default function WeeknightStep() {
  const { t } = useI18n();
  const { household, refresh } = useSession();
  const setup = useSetup('weeknight');
  const labels = useDeckLabels();
  const [d, setD] = useState<HouseholdDefaults>(() => householdDefaults(household));
  const [more, setMore] = useState(() => !!d.filters.cuisines?.length);
  const [busy, setBusy] = useState(false);
  const f = d.filters;
  const setFilters = (filters: DeckFilters) => setD({ ...d, filters });

  const next = async () => {
    setBusy(true);
    await supabase.from('households').update({ deck_defaults: d }).eq('id', household!.id);
    await refresh();
    setBusy(false);
    setup.next();
  };

  const nothing = d.mood === 'any' && !f.spice && !f.cuisines?.length;
  return (
    <Step back progress={setup} title={t('ob.weeknight.title')} subtitle={t('ob.weeknight.subtitle')}
      action={{ onPress: () => void next(), disabled: busy }}>
      <View style={{ gap: space(6) }}>
        <StepGroup label={t('tonight.timeLabel')}>
          <ChipRow>
            {TIMES.map((m) => (
              <Chip key={m ?? 'any'} pressed={d.maxMinutes === m} onPress={() => setD({ ...d, maxMinutes: m })}>
                {m === null ? t('ob.weeknight.anyTime') : m >= 60 ? labels.time(m) : t('ob.weeknight.upTo', { n: m })}
              </Chip>
            ))}
          </ChipRow>
        </StepGroup>
        <StepGroup label={t('tonight.effortLabel')}>
          <ChipRow>
            {EFFORTS.map((e) => (
              <Chip key={e} pressed={(f.effort ?? 'any') === e} onPress={() => setFilters({ ...f, effort: e === 'any' ? undefined : e })}>
                {t(`tonight.efforts.${e}`)}
              </Chip>
            ))}
          </ChipRow>
        </StepGroup>
        <StepGroup label={t('ob.weeknight.envie')}>
          <ChipRow>
            <Chip pressed={nothing} onPress={() => setD({ ...d, mood: 'any', filters: { ...f, spice: undefined, cuisines: undefined } })}>
              {labels.mood('any')}
            </Chip>
            {ENVIES.map((m: Mood) => (
              <Chip key={m} pressed={d.mood === m} onPress={() => setD({ ...d, mood: d.mood === m ? 'any' : m })}>{labels.mood(m)}</Chip>
            ))}
            <Chip pressed={f.spice === 'spicy'} onPress={() => setFilters({ ...f, spice: f.spice === 'spicy' ? undefined : 'spicy' })}>
              {t('tonight.filters.spices.spicy')}
            </Chip>
            {!more && <Chip variant="dashed" onPress={() => setMore(true)}>{`+ ${t('ob.weeknight.others')}`}</Chip>}
            {more && FILTER_CUISINES.map((c) => (
              <Chip key={c} pressed={!!f.cuisines?.includes(c)} onPress={() => setFilters({ ...f, cuisines: toggle(f.cuisines, c) })}>
                {t(`tonight.filters.cuisines.${c}`)}
              </Chip>
            ))}
          </ChipRow>
        </StepGroup>
      </View>
    </Step>
  );
}
