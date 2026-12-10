// 10 Notifications: the permission prompt only works in the installed app,
// so this step is skipped elsewhere (lib/onboarding.ts setupSteps). Reminders
// go out at the household's prompt time (17:30 by default) on cook days.
// The preview banners use the same copy as the real pushes
// (supabase/functions/_shared/push-messages.ts: deck_dealt, match).
import { useState } from 'react';
import { Icon } from '../../components/Icon.tsx';
import { Button } from '../../components/ui.tsx';
import { useI18n } from '../../i18n/index.tsx';
import { useSetup } from '../../lib/onboarding.ts';
import { enablePush } from '../../lib/push.ts';
import { useSession } from '../../lib/session.tsx';
import { Step } from './Step.tsx';

function Banner({ title, time, body, back }: { title: string; time: string; body: string; back?: boolean }) {
  return (
    <div className={`notif-banner${back ? ' notif-banner--back' : ''}`}>
      <span className="notif-banner__icon"><Icon name="bowl" size={20} /></span>
      <span className="notif-banner__text">
        <span className="notif-banner__head"><b>{title}</b><span>{time}</span></span>
        <span>{body}</span>
      </span>
    </div>
  );
}

export function NotifyScreen() {
  const { t } = useI18n();
  const { userId, partners } = useSession();
  const setup = useSetup('notifications');
  const [busy, setBusy] = useState(false);
  const partner = partners[0]?.profile.first_name || t('ob.notify.partner');

  const enable = async () => {
    setBusy(true);
    await enablePush(userId!).catch(() => 'off');
    setBusy(false);
    setup.next();
  };

  return (
    <Step back={setup.back} progress={setup} onSkip={setup.next} title={t('ob.notify.title')} subtitle={t('ob.notify.subtitle')}
      action={{ label: t('ob.notify.enable'), icon: <Icon name="bell" size={18} />, onClick: () => void enable(), disabled: busy }}
      footer={<Button block variant="text" onClick={setup.next}>{t('ob.notify.later')}</Button>}>
      <div className="notif-preview" aria-hidden>
        <Banner title={t('ob.notify.promptTitle', { name: partner })} time="17:31" body={t('ob.notify.promptBody')} />
        <Banner back title={t('ob.notify.decidedTitle')} time="18:02" body={t('ob.notify.decidedBody')} />
      </div>
    </Step>
  );
}
