// The household's members, as listed in Household settings (the web app's
// components/Members.tsx). Another member's row opens their page (us/member/[id]).
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { Avatar, Button, Icon, List, ListRow } from '@/components/ui.tsx';
import { useTheme } from '@/theme/index.tsx';

export function MemberList({ onRemove, invite = true }: {
  /** Shown to the owner next to the other members. */
  onRemove?: (userId: string, name: string) => void;
  /** The "Invite someone" row at the end. */
  invite?: boolean;
}) {
  const { t } = useI18n();
  const { c } = useTheme();
  const { userId, household, members, memberColor } = useSession();
  const isOwner = household?.owner_id === userId;
  return (
    <List>
      {members.map((m) => (
        <ListRow key={m.user_id}
          icon={<Avatar name={m.profile.first_name} color={memberColor(m.user_id)} />}
          title={m.user_id === userId ? `${m.profile.first_name} (${t('app.you')})` : m.profile.first_name}
          meta={m.user_id === household?.owner_id ? t('settings.owner') : undefined}
          href={m.user_id === userId ? undefined : `/us/member/${m.user_id}`}
          trailing={onRemove && isOwner && m.user_id !== userId && (
            <Button small variant="danger" onPress={() => onRemove(m.user_id, m.profile.first_name)}>{t('settings.remove')}</Button>
          )} />
      ))}
      {invite && <ListRow key="invite" href="/us/invite" accent chevron={false} icon={<Icon name="plus" color={c['accent-text']} />} title={t('settings.invite')} />}
    </List>
  );
}
