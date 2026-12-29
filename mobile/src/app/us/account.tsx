// Us > Account: the email (read-only), a new password in a sheet, signing out,
// and deleting the account (the delete-account function).
import { useRef, useState, type ComponentRef } from 'react';
import { TextInput, View } from 'react-native';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { changePassword, deleteAccount, PASSWORD_MIN } from '@shared/lib/account.ts';
import { Button, confirmSheet, Field, Icon, List, ListRow, PasswordInput, Screen, Sheet, SheetHeader, T, toast } from '@/components/ui.tsx';
import { ErrorText } from '@/features/onboarding/Step.tsx';
import { space, useTheme } from '@/theme/index.tsx';

export default function UsAccount() {
  const { t } = useI18n();
  const { session, members, signOut } = useSession();
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const leave = async () => {
    setSigningOut(true);
    // The loader runs until the landing page has slid back in.
    if (await signOut({ slide: true }).catch(() => false)) return;
    // Still signed in (offline): say so.
    toast(t('app.error'));
    setSigningOut(false);
  };

  const remove = async () => {
    const alone = members.length <= 1;
    if (!(await confirmSheet(t('us.deleteConfirm'), {
      confirmLabel: t('us.deleteAccount'), detail: t(alone ? 'us.deleteDetailAlone' : 'us.deleteDetail'),
    }))) return;
    setDeleting(true);
    try {
      await deleteAccount();
      // The account is gone: drop the session here too; the gate goes back to the start.
      if (!(await signOut({ slide: true }).catch(() => false))) setDeleting(false);
    } catch {
      toast(t('app.error'));
      setDeleting(false);
    }
  };

  return (
    // Deleting the account stays quiet at the bottom of the screen, away from signing out (it asks first).
    <Screen back="/us" title={t('us.account')} footer={(
      <Button block variant="text" loading={deleting} disabled={signingOut} accessibilityLabel={t('us.deleteAccount')} onPress={() => void remove()}>
        <T v="callout" color="muted" weight="500">{t('us.deleteAccount')}</T>
      </Button>
    )}>
      <List style={{ marginTop: space(6) }}>
        <ListRow key="email" tile="plain" icon="mail" title={t('us.email')} meta={session?.user.email} />
        <ListRow key="password" tile="plain" icon="key" title={t('us.changePassword')}
          chevron onPress={() => setOpen(true)} />
      </List>
      {/* Signing out is a tertiary action (terracotta text). */}
      <Button block variant="text" loading={signingOut} disabled={deleting} onPress={() => void leave()} style={{ marginTop: space(7) }}>
        {t('us.signOut')}
      </Button>
      <PasswordSheet open={open} onClose={() => setOpen(false)} />
    </Screen>
  );
}

function PasswordSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const { c } = useTheme();
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const long = password.length >= PASSWORD_MIN;
  const newField = useRef<ComponentRef<typeof TextInput>>(null);

  const close = () => {
    setCurrent('');
    setPassword('');
    setError(null);
    onClose();
  };
  const save = async () => {
    if (!long || !current) return;
    setBusy(true);
    const result = await changePassword(current, password);
    setBusy(false);
    if (result !== 'saved') {
      setError(result === 'wrong-current' ? t('us.wrongCurrentPassword') : result.error);
      return;
    }
    toast(t('us.passwordChanged'));
    close();
  };

  return (
    <Sheet open={open} onClose={close} label={t('us.changePassword')}>
      <SheetHeader title={t('us.changePassword')} />
      <View style={{ gap: space(4) }}>
        {/* The current password first: a session left open elsewhere can't take the account over. */}
        <Field label={t('us.currentPassword')}>
          <PasswordInput showLabel={t('account.showPassword')} hideLabel={t('account.hidePassword')}
            autoComplete="current-password" textContentType="password" autoFocus value={current}
            onChangeText={(v) => { setCurrent(v); setError(null); }} accessibilityLabel={t('us.currentPassword')}
            returnKeyType="next" onSubmitEditing={() => newField.current?.focus()} />
        </Field>
        <Field label={t('us.newPassword')}>
          <PasswordInput ref={newField} showLabel={t('account.showPassword')} hideLabel={t('account.hidePassword')}
            autoComplete="new-password" textContentType="newPassword" value={password}
            onChangeText={(v) => { setPassword(v); setError(null); }} accessibilityLabel={t('us.newPassword')}
            returnKeyType="done" onSubmitEditing={() => void save()} />
        </Field>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2) }}>
          <View style={{ width: 16, height: 16, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: long ? c['sage-strong'] : c['line-strong'] }}>
            <Icon name="check" size={11} strokeWidth={3} color={c.surface} />
          </View>
          <T v="footnote" color="muted">{t('us.passwordRule', { n: PASSWORD_MIN })}</T>
        </View>
        {error && <ErrorText>{error}</ErrorText>}
        <Button block disabled={!long || !current || busy} onPress={() => void save()} style={{ marginTop: space(4) }}>{t('us.savePassword')}</Button>
      </View>
    </Sheet>
  );
}
