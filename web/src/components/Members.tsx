// The household's members, as listed in Household settings. Another member's
// row opens their page (/us/member/:id), where the owner can remove them.
import { useI18n } from '../i18n/index.tsx';
import { useSession } from '../lib/session.tsx';
import { Icon } from './Icon.tsx';
import { Avatar, ListRow } from './ui.tsx';

export function MemberList({ invite = true }: {
  /** The "Invite someone" row at the end. */
  invite?: boolean;
}) {
  const { t } = useI18n();
  const { userId, household, members, memberColor } = useSession();
  return (
    <div className="list">
      {members.map((m) => (
        <ListRow key={m.user_id}
          icon={<Avatar name={m.profile.first_name} color={memberColor(m.user_id)} />}
          title={m.user_id === userId ? `${m.profile.first_name} (${t('app.you')})` : m.profile.first_name}
          meta={m.user_id === household?.owner_id ? t('settings.owner') : undefined}
          to={m.user_id === userId ? undefined : `/us/member/${m.user_id}`} />
      ))}
      {invite && <ListRow to="/us/invite" accent chevron={false} icon={<Icon name="plus" />} title={t('settings.invite')} />}
    </div>
  );
}
