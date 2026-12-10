// Us › Account: the email (read-only), a new password in a sheet, signing
// out, and deleting the account (design/HANDOFF-redesign.md §7).
import { useState } from 'react';
import { Icon } from '../components/Icon.tsx';
import { Button, confirmSheet, Field, ListRow, Screen, Sheet, SheetHeader, toast } from '../components/ui.tsx';
import { useI18n } from '../i18n/index.tsx';
import { changePassword, deleteAccount, PASSWORD_MIN } from '../lib/account.ts';
import { useSession } from '../lib/session.tsx';

export function AccountSettingsScreen() {
  const { t } = useI18n();
  const { session, members, signOut } = useSession();
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const remove = async () => {
    const alone = members.length <= 1;
    if (!(await confirmSheet(t('us.deleteConfirm'), {
      confirmLabel: t('us.deleteAccount'), detail: t(alone ? 'us.deleteDetailAlone' : 'us.deleteDetail'),
    }))) return;
    setDeleting(true);
    try {
      await deleteAccount();
      // The account is gone: drop the session here too; the gate goes back to the start.
      await signOut().catch(() => {});
    } catch {
      toast(t('app.error'));
      setDeleting(false);
    }
  };

  return (
    <Screen back="/us" title={t('us.account')}>
      <div className="stack stack--blocks">
        <div className="list">
          <ListRow tile="plain" icon={<Icon name="mail" size={18} />} title={t('us.email')} meta={session?.user.email} />
          <ListRow tile="plain" icon={<Icon name="key" size={18} />} title={t('us.changePassword')} chevron onClick={() => setOpen(true)} />
        </div>
        <div className="stack stack--sm">
          <Button variant="text" className="self-center account-signout" onClick={() => void signOut()}>{t('us.signOut')}</Button>
          <Button variant="danger" className="self-center" disabled={deleting} onClick={() => void remove()}>
            {t('us.deleteAccount')}
          </Button>
        </div>
      </div>
      <PasswordSheet open={open} onClose={() => setOpen(false)} />
    </Screen>
  );
}

function PasswordSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const [password, setPassword] = useState('');
  const [shown, setShown] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const long = password.length >= PASSWORD_MIN;

  const close = () => {
    setPassword('');
    setError(null);
    setShown(false);
    onClose();
  };
  const save = async () => {
    if (!long) return;
    setBusy(true);
    const failed = await changePassword(password);
    setBusy(false);
    if (failed) {
      setError(failed);
      return;
    }
    toast(t('us.passwordChanged'));
    close();
  };

  return (
    <Sheet open={open} onClose={close} label={t('us.changePassword')}>
      <SheetHeader title={t('us.changePassword')} />
      <form className="stack" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <Field label={t('us.newPassword')}>
          <span className="input password-field">
            <input type={shown ? 'text' : 'password'} autoComplete="new-password" value={password} autoFocus
              aria-label={t('us.newPassword')} onChange={(e) => { setPassword(e.target.value); setError(null); }} />
            <button type="button" className="icon-btn" aria-label={t(shown ? 'account.hidePassword' : 'account.showPassword')}
              onClick={() => setShown(!shown)}>
              <Icon name={shown ? 'eyeOff' : 'eye'} size={20} />
            </button>
          </span>
        </Field>
        <p className={`password-rule${long ? ' password-rule--ok' : ''}`}>
          <Icon name="check" size={14} strokeWidth={2.6} /> {t('us.passwordRule')}
        </p>
        {error && <p className="error">{error}</p>}
        <div className="sheet__actions">
          <Button block type="submit" disabled={!long || busy}>{t('us.savePassword')}</Button>
        </div>
      </form>
    </Sheet>
  );
}
