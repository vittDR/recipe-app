// Us > Preferences (the web app's screens/Us.tsx, view "preferences"):
// everyone's allergies, your tastes, goals and kitchen, and "Advanced" under
// that: how you like to eat, which most people never need to touch.
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { APPLIANCES } from '@logic/facets.ts';
import { productName } from '@logic/products.ts';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { APPLIANCE_LABEL } from '@web/lib/equipment.ts';
import { groupName, useGroceryCatalog, useIngredientGroups } from '@web/lib/products.ts';
import type { Diet, TasteRule } from '@web/lib/types.ts';
import { Card, Icon, List, ListRow, Press, Screen, T, Tag } from '@/components/ui.tsx';
import { ChipRow } from '@/features/onboarding/Step.tsx';
import { AllergiesCard } from '@/features/us/Allergies.tsx';
import { useStyleProfile } from '@/features/us/useStyleProfile.ts';
import { space, useTheme } from '@/theme/index.tsx';

export default function UsPreferences() {
  const { t, tn, locale } = useI18n();
  const { c } = useTheme();
  const { goals, household } = useSession();
  const { data: catalog } = useGroceryCatalog(household!.id);
  const { data: groups } = useIngredientGroups();
  const router = useRouter();
  const { data } = useStyleProfile();
  const rules = data?.rules ?? [];

  // Rules on catalogue items read in the app's language.
  const nameOf = (r: TasteRule) => {
    const g = r.group_key ? groups?.find((x) => x.key === r.group_key) : undefined;
    if (g) return groupName(g, locale);
    const p = r.product_id ? catalog?.index.get(r.product_id) : undefined;
    return p ? productName(p, locale) : r.value;
  };
  const never = rules.filter((r) => r.kind === 'never').map(nameOf);
  const love = rules.filter((r) => r.kind === 'love').map(nameOf);
  const diet = rules.find((r) => r.kind === 'diet')?.value;
  const tasteChips = [
    ...(diet ? [{ key: 'diet', label: t(`tastes.diets.${diet as Diet}`), tone: undefined }] : []),
    ...never.map((n) => ({ key: `n:${n}`, label: t('us.without', { item: n }), tone: undefined })),
    ...love.map((n) => ({ key: `l:${n}`, label: n, tone: 'accent' as const })),
  ];
  const goalsMeta = goals ? [
    goals.dinner_kcal != null && `${goals.dinner_kcal} ${t('goals.kcalUnit')}`,
    goals.dinner_protein_g != null && `${goals.dinner_protein_g} ${t('goals.gramsUnit')} ${t('goals.proteinShort')}`,
    // A calorie goal sizes the plate by itself: servings only count without one (plateServings).
    goals.dinner_kcal == null && tn('recipe.servings', goals.servings),
  ].filter(Boolean).join(' · ') : t('goals.none');
  const equipmentMeta = household?.equipment
    ? (household.equipment.length
      ? APPLIANCES.filter((a) => household.equipment!.includes(a)).map((a) => t(`ob.equipment.items.${APPLIANCE_LABEL[a]}`)).join(', ')
      : t('us.equipmentNone'))
    : t('us.equipmentAll');

  return (
    <Screen back="/us" title={t('us.preferences')}>
      <View style={{ gap: space(5) }}>
        <AllergiesCard />

        <Press onPress={() => router.push('/us/tastes')} accessibilityRole="link" accessibilityLabel={t('us.yourTastes')}>
          <Card style={{ gap: space(3) }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <T v="headline">{t('us.yourTastes')}</T>
              <Icon name="chevron" size={18} color={c.faint} />
            </View>
            {tasteChips.length > 0 ? (
              <ChipRow>
                {tasteChips.map((x) => <Tag key={x.key} tone={x.tone} icon={x.tone === 'accent' ? 'heart' : undefined}>{x.label}</Tag>)}
              </ChipRow>
            ) : <T v="callout" color="muted">{t('us.profileEmpty')}</T>}
          </Card>
        </Press>

        <List>
          <ListRow key="goals" href="/us/goals" tile="plain" icon={<Icon name="star" size={18} color={c['ink-2']} />} title={t('us.yourGoals')} meta={goalsMeta} />
          <ListRow key="equipment" href="/us/equipment" tile="plain" icon={<Icon name="pot" size={18} color={c['ink-2']} />} title={t('us.equipment')} meta={equipmentMeta} />
        </List>

        <List>
          <ListRow key="advanced" href="/us/advanced" tile="plain" icon={<Icon name="sliders" size={18} color={c['ink-2']} />}
            title={t('us.advanced')} meta={t('us.advancedHint')} />
        </List>
      </View>
    </Screen>
  );
}
