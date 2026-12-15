// The Us tab (the web app's screens/Us.tsx): your card first, which opens your
// account, then the settings behind: the household (where the other members
// are), Preferences (us/preferences: allergies, tastes, goals), notifications,
// app settings and, for catalogue admins, the catalogue.
import { useCallback, useState } from 'react';
import { Platform, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useLive } from '@platform/hooks';
import { LANGUAGE_NAMES, useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { must, supabase } from '@platform/supabase';
import { useEaters } from '@web/lib/eaters.ts';
import { usePeople } from '@web/lib/people.ts';
import { Icon, List, ListRow, Press, Screen, TabHeader, T } from '@/components/ui.tsx';
import { PUSH_BLOCKED, pushProblem, pushState, type PushState } from '@/lib/push';
import { PushFix } from '@/features/us/PushFix';
import { YouCard } from '@/features/us/People.tsx';
import { radius, space, useTheme } from '@/theme/index.tsx';

export default function Us() {
  const { t, tn, language } = useI18n();
  const { c, shadow, pref } = useTheme();
  const { userId, members, household, isCatalogAdmin } = useSession();
  const { me, rules, reload: reloadPeople } = usePeople();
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
  // Refused (in the phone's settings, or blocked in the browser): name the place, and offer the way there.
  // In a browser tab (the web build), reminders need the app installed first.
  const problem = pushProblem(push);
  const pushMeta = problem
    ? <T v="footnote" color="danger">{t(problem === 'blocked' ? PUSH_BLOCKED : 'us.notificationsInstall')}</T>
    // On the web, on only where this browser gets them (a phone always can, once allowed).
    : prefs ? t(prefs.push_enabled && (Platform.OS !== 'web' || push === 'on') ? 'us.notificationsOn' : 'us.notificationsOff') : undefined;
  const extra = eaters?.length ?? 0;

  return (
    <Screen tabs>
      <TabHeader title={household?.name || t('us.title')} />
      <View style={{ gap: space(5) }}>
        {me && <YouCard person={me} favourites={rules.filter((r) => r.kind === 'love').length} />}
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
            trailing={problem === 'blocked' ? (
              <PushFix>{(label, onPress) => (
                <Press onPress={onPress} accessibilityLabel={label}
                  style={{ minHeight: 32, justifyContent: 'center', paddingHorizontal: space(4), borderRadius: radius.chip, backgroundColor: c.surface, boxShadow: shadow.card }}>
                  <T v="callout" color="accent-text" weight="600">{label}</T>
                </Press>
              )}</PushFix>
            ) : undefined} />
        </List>

        <List>
          <ListRow key="app" href="/us/profile" tile="plain" icon={<Icon name="gear" size={18} color={c['ink-2']} />} title={t('profile.title')}
            meta={`${LANGUAGE_NAMES[language]} · ${t(`profile.themeSummary.${pref}`)}`} />
          {isCatalogAdmin && (
            <ListRow key="catalog" href="/us/catalog" tile="plain" icon={<Icon name="book" size={18} color={c['ink-2']} />} title={t('admin.entry')}
              meta={t('admin.entryHint')} />
          )}
        </List>
      </View>
    </Screen>
  );
}
