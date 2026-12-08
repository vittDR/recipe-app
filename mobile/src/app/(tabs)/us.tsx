// The Us tab (the web app's screens/Us.tsx, with its Preferences page
// folded in): the household, everyone's allergies, your tastes, goals and
// kitchen, how you like to eat (the style the decks read, settable), and your
// profile and notifications, and the catalogue for catalogue admins.
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { APPLIANCES } from '@logic/facets.ts';
import { productName } from '@logic/products.ts';
import { LOCALE_NAMES, useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { APPLIANCE_LABEL } from '@web/lib/equipment.ts';
import { groupName, useGroceryCatalog, useIngredientGroups } from '@web/lib/products.ts';
import type { Diet, TasteRule } from '@web/lib/types.ts';
import { AvatarPair, Button, Card, Icon, List, ListRow, Press, Screen, TabHeader, T, Tag } from '@/components/ui.tsx';
import { ChipRow } from '@/features/onboarding/Step.tsx';
import { AllergiesCard } from '@/features/us/Allergies.tsx';
import { StyleRows } from '@/features/us/StyleSummary.tsx';
import { useStyleProfile } from '@/features/us/useStyleProfile.ts';
import { pushState, type PushState } from '@/lib/push.ts';
import { space, useTheme } from '@/theme/index.tsx';

export default function Us() {
  const { t, tn, locale } = useI18n();
  const { c } = useTheme();
  const { members, goals, household, signOut, memberColor, isCatalogAdmin } = useSession();
  const { data: catalog } = useGroceryCatalog(household!.id);
  const { data: groups } = useIngredientGroups();
  const router = useRouter();
  const { data, edited, setStyle } = useStyleProfile();
  const rules = data?.rules ?? [];
  const [push, setPush] = useState<PushState | null>(null);
  useEffect(() => {
    void pushState().then(setPush).catch(() => setPush('unsupported'));
  }, []);
  const pushMeta = push === 'on' ? t('us.notificationsOn')
    : push === 'denied' ? t('us.notificationsDenied')
      : push === 'unsupported' ? t('us.notificationsUnsupported') : undefined;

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

  const people = members.map((m) => ({ id: m.user_id, name: m.profile.first_name, color: memberColor(m.user_id) }));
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
    <Screen tabs>
      <TabHeader title={t('us.title')} />
      <View style={{ gap: space(5) }}>
        <Press onPress={() => router.push('/us/household')} accessibilityRole="link" accessibilityLabel={household?.name}>
          <Card style={{ flexDirection: 'row', alignItems: 'center', gap: space(4) }}>
            <AvatarPair people={people} size="lg" />
            <View style={{ flex: 1 }}>
              <T v="headline">{household?.name ?? ''}</T>
              <T v="label" color="muted">{tn('us.householdMeta', members.length)}</T>
            </View>
            <Icon name="chevron" size={18} color={c.faint} />
          </Card>
        </Press>
        {members.length < 2 && (
          <List>
            <ListRow href="/us/invite" accent chevron={false} icon={<Icon name="plus" color={c['accent-text']} />} title={t('settings.invite')} />
          </List>
        )}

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

        <Card style={{ gap: space(3) }}>
          <T v="headline">{t('quiz.summaryTitle')}</T>
          <T v="callout" color="muted">{t('us.styleHint')}</T>
          {data?.style ? (
            <View style={{ marginTop: space(3) }}>
              <StyleRows summary={data.style.summary} stated={new Map([...data.style.stated, ...edited])}
                onChange={(region, level) => void setStyle(region, level)} />
            </View>
          ) : data && <T v="callout" color="muted">{t('us.styleEmpty')}</T>}
        </Card>

        <List>
          <ListRow key="notifications" href="/us/notifications" tile="accent" icon={<Icon name="bell" size={18} color={c['accent-text']} />}
            title={t('notifications.title')} meta={pushMeta} />
        </List>

        <List>
          <ListRow key="profile" href="/us/profile" tile="plain" icon={<Icon name="person" size={18} color={c['ink-2']} />} title={t('profile.title')}
            meta={LOCALE_NAMES[locale]} />
          {isCatalogAdmin && (
            <ListRow key="catalog" href="/us/catalog" tile="plain" icon={<Icon name="book" size={18} color={c['ink-2']} />} title={t('admin.entry')}
              meta={t('admin.entryHint')} />
          )}
        </List>

        <Button variant="text" onPress={() => void signOut()} style={{ alignSelf: 'center' }}>{t('us.signOut')}</Button>
      </View>
    </Screen>
  );
}
