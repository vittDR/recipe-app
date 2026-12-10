// The household's members, as listed in Household settings (the web app's
// components/Members.tsx). Another member's row opens their page (us/member/[id]),
// where the owner can remove them.
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { Avatar, Icon, List, ListRow } from '@/components/ui.tsx';
import { useTheme } from '@/theme/index.tsx';

export function MemberList({ invite = true }: {
  /** The "Invite someone" row at the end. */
  invite?: boolean;
}) {
  const { t } = useI18n();
  const { c } = useTheme();
  const { userId, household, members, memberColor } = useSession();
  return (
    <List>
      {members.map((m) => (
        <ListRow key={m.user_id}
          icon={<Avatar name={m.profile.first_name} color={memberColor(m.user_id)} />}
          title={m.user_id === userId ? `${m.profile.first_name} (${t('app.you')})` : m.profile.first_name}
          meta={m.user_id === household?.owner_id ? t('settings.owner') : undefined}
          href={m.user_id === userId ? undefined : `/us/member/${m.user_id}`} />
      ))}
      {invite && <ListRow key="invite" href="/us/invite" accent chevron={false} icon={<Icon name="plus" color={c['accent-text']} />} title={t('settings.invite')} />}
    </List>
  );
}
