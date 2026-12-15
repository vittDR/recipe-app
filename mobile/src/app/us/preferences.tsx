// Us > Preferences (the web app's screens/Us.tsx, view "preferences"):
// everyone's allergies, your tastes (likes and avoids, "I like…" / "I
// avoid…" to add), and your goals. Equipment and Always at home are the
// household's: they're in Us › Household.
import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSave } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { supabase } from '@platform/supabase';
import { usePeople, useRuleName } from '@web/lib/people.ts';
import type { TasteVerdict } from '@web/lib/tasteSheet.ts';
import type { TasteRule } from '@web/lib/types.ts';
import { Button, Card, Icon, List, ListRow, Press, Screen, T } from '@/components/ui.tsx';
import { ChipRow } from '@/features/onboarding/Step.tsx';
import { AllergiesCard } from '@/features/us/Allergies.tsx';
import { TasteSheet } from '@/features/us/TasteSheet.tsx';
import { radius, space, useTheme } from '@/theme/index.tsx';

export default function UsPreferences() {
  const { t, tn } = useI18n();
  const { c } = useTheme();
  const { goals } = useSession();
  const router = useRouter();
  const save = useSave();
  const { rules, reload } = usePeople();
  const nameOf = useRuleName();
  const [sheet, setSheet] = useState<TasteVerdict | null>(null);
  const tastes = rules.filter((r) => r.kind === 'love' || r.kind === 'never')
    // Likes first, then avoids, each in the order they were added.
    .sort((a, b) => Number(a.kind === 'never') - Number(b.kind === 'never'));

  const remove = async (r: TasteRule) => {
    if (await save(supabase.from('taste_rules').delete().eq('id', r.id))) await reload();
  };
  const goalsMeta = goals ? [
    goals.dinner_kcal != null && `${goals.dinner_kcal} ${t('goals.kcalUnit')}`,
    goals.dinner_protein_g != null && `${goals.dinner_protein_g} ${t('goals.gramsUnit')} ${t('goals.proteinShort')}`,
    // A calorie goal sizes the plate by itself: servings only count without one (plateServings).
    goals.dinner_kcal == null && tn('recipe.servings', goals.servings),
  ].filter(Boolean).join(' · ') : t('goals.none');

  return (
    <Screen back="/us" title={t('us.preferences')}>
      <View style={{ gap: space(5), marginTop: space(6) }}>
        <AllergiesCard />

        <Card style={{ gap: space(4) }}>
          <Press onPress={() => router.push('/us/tastes')} accessibilityRole="link" accessibilityLabel={t('us.yourTastes')}
            style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <T v="headline">{t('us.yourTastes')}</T>
            <Icon name="chevron" size={18} color={c.faint} />
          </Press>
          {tastes.length > 0 ? (
            <ChipRow>
              {tastes.map((r) => {
                const love = r.kind === 'love';
                const fg = love ? c['accent-strong'] : c['ink-2'];
                return (
                  // A tap removes it.
                  <Press key={r.id} onPress={() => void remove(r)} accessibilityLabel={`${t('app.delete')} ${nameOf(r)}`}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: space(1), minHeight: 32, paddingHorizontal: space(4),
                      borderRadius: radius.chip, backgroundColor: love ? c['accent-soft'] : c.sunken }}>
                    <Icon name={love ? 'heart' : 'ban'} filled={love} size={13} color={fg} />
                    <T v="callout" color={fg} weight="500">{nameOf(r)}</T>
                  </Press>
                );
              })}
            </ChipRow>
          ) : <T v="callout" color="muted">{t('us.nothingYet')}</T>}
          <View style={{ flexDirection: 'row', gap: space(3) }}>
            <View style={{ flex: 1 }}>
              <Button block variant="inCard" icon="heart" onPress={() => setSheet('love')}>{t('us.like')}</Button>
            </View>
            <View style={{ flex: 1 }}>
              <Button block variant="inCard" icon="ban" onPress={() => setSheet('never')}>{t('us.avoid')}</Button>
            </View>
          </View>
        </Card>

        <List>
          <ListRow key="goals" href="/us/goals" tile="accent" icon={<Icon name="target" size={18} color={c['accent-text']} />}
            title={t('us.yourGoals')} meta={goalsMeta} />
        </List>
      </View>
      <TasteSheet kind={sheet} rules={rules} onClose={() => setSheet(null)} onSaved={() => void reload()} />
    </Screen>
  );
}
