// A first name, when the account came without one: the first step under the
// progress bar. Back signs out to the account screen (the gate keeps a
// signed-in person without a name here).
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Avatar, Field, Segmented } from '../../components/ui.tsx';
import { LOCALE_NAMES, LOCALES, useI18n, type Locale } from '../../i18n/index.tsx';
import { pendingInviteCode } from '../../lib/invite.ts';
import { MEMBER_COLORS } from '../../lib/colors.ts';
import { useStepProgress } from '../../lib/onboarding.ts';
import { useSession } from '../../lib/session.tsx';
import { supabase } from '../../lib/supabase.ts';
import { Step } from './Step.tsx';

export function ProfileScreen() {
  const { t, locale, setLocale } = useI18n();
  const { userId, profile, household, refresh, signOut } = useSession();
  const navigate = useNavigate();
  const progress = useStepProgress('profile');
  const [name, setName] = useState(profile?.first_name ?? '');
  const color = profile?.color ?? MEMBER_COLORS[0];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setBusy(true);
    const { error: err } = await supabase.from('profiles')
      .update({ first_name: name.trim(), color, locale }).eq('id', userId!);
    if (err) {
      setError(err.message);
      setBusy(false);
      return;
    }
    await refresh();
    const code = pendingInviteCode();
    // Back here from a later step: on to where they were (a joiner's code is spent).
    const next = code ? `/join/${code}` : household && household.owner_id !== userId ? '/onboarding/diet' : '/onboarding/household';
    navigate(next, { replace: true });
  };
  const back = async () => {
    await signOut();
    navigate('/signin', { replace: true });
  };

  return (
    <Step back={() => void back()} progress={progress} title={t('account.profileTitle')}
      action={{ onClick: () => void save(), disabled: busy || !name.trim() }}>
      <form className="stack stack--lg" onSubmit={(e) => { e.preventDefault(); if (name.trim()) void save(); }}>
        <div className="row">
          <Avatar name={name} color="var(--person-1)" size="lg" />
          <Field label={t('account.firstName')}>
            <input className="input" autoComplete="given-name" required value={name}
              placeholder={t('account.firstNamePlaceholder')} onChange={(e) => setName(e.target.value)} />
          </Field>
        </div>
        <div className="stack">
          <span className="field__label">{t('account.language')}</span>
          <Segmented<Locale> label={t('account.language')} value={locale} onChange={setLocale}
            options={LOCALES.map((l) => ({ value: l, label: LOCALE_NAMES[l] }))} />
        </div>
        {error && <p className="error">{error}</p>}
      </form>
    </Step>
  );
}
