// The Us tab (the web app's screens/Us.tsx): you and the other members first,
// then the settings behind: the household, Preferences (us/preferences:
// allergies, tastes, goals), notifications, app settings, your account and,
// for catalogue admins, the catalogue.
import { useCallback, useState } from 'react';
import { Linking, Platform, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useLive } from '@platform/hooks';
import { LOCALE_NAMES, useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { must, supabase } from '@platform/supabase';
import { useEaters } from '@web/lib/eaters.ts';
import { usePeople } from '@web/lib/people.ts';
import { Icon, List, ListRow, Press, Screen, TabHeader, T } from '@/components/ui.tsx';
import { pushState, type PushState } from '@/lib/push.ts';
import { MemberCard, YouCard } from '@/features/us/People.tsx';
import { radius, space, useTheme } from '@/theme/index.tsx';

export default function Us() {
  const { t, tn, locale } = useI18n();
  const { c, shadow, pref } = useTheme();
  const { userId, session, members, household, isCatalogAdmin } = useSession();
  const { me, others, rules, reload: reloadPeople } = usePeople();
  const { data: eaters } = useEaters();
  const [push, setPush] = useState<PushState | null>(null);
  // The person's choice (us/notifications saves it): read again each time the tab shows.
  const { data: prefs, reload } = useLive<{ push_enabled: boolean }>(`us-push:${userId}`, async () =>
    must(await supabase.from('profiles').select('push_enabled').eq('id', userId!).single()) as { push_enabled: boolean });
  useFocusEffect(useCallback(() => {
    void reload();
    void reloadPeople();
    void pushState().then(setPush).catch(() => setPush('unsupported'));
  }, [reload, reloadPeople]));
  // Off in the phone's settings: name the place, and offer the way there.
  const denied = push === 'denied';
  const pushMeta = denied
    ? <T v="footnote" color="danger">{t(Platform.OS === 'ios' ? 'us.notificationsOffIos' : 'us.notificationsOffAndroid')}</T>
    : prefs ? t(prefs.push_enabled ? 'us.notificationsOn' : 'us.notificationsOff') : undefined;
  const extra = eaters?.length ?? 0;

  return (
    <Screen tabs>
      <TabHeader title={household?.name || t('us.title')} />
      <View style={{ gap: space(5) }}>
        <View style={{ gap: space(3) }}>
          {me && <YouCard person={me} favourites={rules.filter((r) => r.kind === 'love').length} />}
          {others.map((p) => <MemberCard key={p.userId} person={p} />)}
        </View>
        {members.length < 2 && (
          <List>
            <ListRow href="/us/invite" accent chevron={false} icon={<Icon name="plus" color={c['accent-text']} />} title={t('settings.invite')} />
          </List>
        )}

        <List>
          <ListRow key="household" href="/us/household" tile="accent" icon={<Icon name="home" size={18} color={c['accent-text']} />}
            title={t('settings.household')} meta={`${tn('join.members', members.length)}${extra ? ` + ${extra}` : ''}`} />
          <ListRow key="preferences" href="/us/preferences" tile="accent" icon={<Icon name="heart" size={18} color={c['accent-text']} />}
            title={t('us.preferences')} meta={t('us.preferencesHint')} />
          <ListRow key="notifications" href="/us/notifications" tile="accent" icon={<Icon name="bell" size={18} color={c['accent-text']} />}
            title={t('notifications.title')} meta={pushMeta}
            trailing={denied ? (
              <Press onPress={() => void Linking.openSettings()} accessibilityLabel={t('us.turnOn')}
                style={{ minHeight: 32, justifyContent: 'center', paddingHorizontal: space(4), borderRadius: radius.chip, backgroundColor: c.surface, boxShadow: shadow.card }}>
                <T v="callout" color="accent-text" weight="600">{t('us.turnOn')}</T>
              </Press>
            ) : undefined} />
        </List>

        <List>
          <ListRow key="app" href="/us/profile" tile="plain" icon={<Icon name="gear" size={18} color={c['ink-2']} />} title={t('profile.title')}
            meta={`${LOCALE_NAMES[locale]} · ${t(`profile.themeSummary.${pref}`)}`} />
          <ListRow key="account" href="/us/account" tile="plain" icon={<Icon name="key" size={18} color={c['ink-2']} />} title={t('us.account')}
            meta={session?.user.email} />
          {isCatalogAdmin && (
            <ListRow key="catalog" href="/us/catalog" tile="plain" icon={<Icon name="book" size={18} color={c['ink-2']} />} title={t('admin.entry')}
              meta={t('admin.entryHint')} />
          )}
        </List>
      </View>
    </Screen>
  );
}
