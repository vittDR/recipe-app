// The Us tab (the web app's screens/Us.tsx): the household, then
// Preferences (us/preferences: allergies, tastes, goals, kitchen, and
// Advanced under that) and notifications, then your profile and, for
// catalogue admins, the catalogue.
import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useLive } from '@platform/hooks';
import { LOCALE_NAMES, useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { must, supabase } from '@platform/supabase';
import { AvatarPair, Button, Card, Icon, List, ListRow, Press, Screen, TabHeader, T } from '@/components/ui.tsx';
import { pushState, type PushState } from '@/lib/push.ts';
import { space, useTheme } from '@/theme/index.tsx';

export default function Us() {
  const { t, tn, locale } = useI18n();
  const { c } = useTheme();
  const { userId, members, household, signOut, memberColor, isCatalogAdmin } = useSession();
  const router = useRouter();
  const [push, setPush] = useState<PushState | null>(null);
  // The person's choice (us/notifications saves it): read again each time the tab shows.
  const { data: prefs, reload } = useLive<{ push_enabled: boolean }>(`us-push:${userId}`, async () =>
    must(await supabase.from('profiles').select('push_enabled').eq('id', userId!).single()) as { push_enabled: boolean });
  useFocusEffect(useCallback(() => {
    void reload();
    void pushState().then(setPush).catch(() => setPush('unsupported'));
  }, [reload]));
  const pushMeta = push === 'denied' ? t('us.notificationsDenied')
    : prefs ? t(prefs.push_enabled ? 'us.notificationsOn' : 'us.notificationsOff') : undefined;
  const people = members.map((m) => ({ id: m.user_id, name: m.profile.first_name, color: memberColor(m.user_id) }));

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

        <List>
          <ListRow key="preferences" href="/us/preferences" tile="accent" icon={<Icon name="heart" size={18} color={c['accent-text']} />}
            title={t('us.preferences')} meta={t('us.preferencesHint')} />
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
