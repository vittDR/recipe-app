// 04b Household name (creator only). Empty at first, with dashed suggestions;
// back here from a later step, the name given, and continuing renames.
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Chip } from '../../components/ui.tsx';
import { useI18n } from '../../i18n/index.tsx';
import { useStepProgress } from '../../lib/onboarding.ts';
import { useSession } from '../../lib/session.tsx';
import { supabase } from '../../lib/supabase.ts';
import { deviceRegion } from '../../lib/region.ts';
import { Step } from './Step.tsx';

export function HouseholdNameScreen() {
  const { t, list } = useI18n();
  const { household, refresh } = useSession();
  const navigate = useNavigate();
  const progress = useStepProgress('household/name');
  const [name, setName] = useState(household?.name ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = async () => {
    setBusy(true);
    setError(null);
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Paris';
    const { error: err } = household
      ? await supabase.from('households').update({ name: name.trim() }).eq('id', household.id)
      : await supabase.rpc('create_household', { p_name: name.trim(), p_timezone: timezone, p_region: deviceRegion() });
    if (err) {
      setError(t('app.error'));
      setBusy(false);
      return;
    }
    await refresh();
    navigate('/onboarding/invite', { replace: true });
  };

  return (
    <Step back="/onboarding/household" progress={progress} title={t('household.nameTitle')}
      action={{ onClick: () => void create(), disabled: busy || !name.trim() }}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); if (name.trim()) void create(); }}>
        <input className="input input--large" required maxLength={60} value={name} aria-label={t('household.name')}
          placeholder={t('household.namePlaceholder')} onChange={(e) => setName(e.target.value)} />
        <div className="chips">
          {list('household.suggestions').map((s) => (
            <Chip key={s} variant="dashed" onClick={() => setName(s)}>{s}</Chip>
          ))}
        </div>
        {error && <p className="error">{error}</p>}
      </form>
    </Step>
  );
}
