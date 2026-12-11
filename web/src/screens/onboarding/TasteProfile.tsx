// The taste profile: after "Building your profile", before Done. A placeholder
// for now: its title and Next.
import { useNavigate } from 'react-router';
import { Button } from '../../components/ui.tsx';
import { useI18n } from '../../i18n/index.tsx';

export function TasteProfileScreen() {
  const { t } = useI18n();
  const navigate = useNavigate();
  return (
    <main className="screen screen--plain taste-profile">
      <div className="spacer" />
      <h1 className="taste-profile__title">{t('quiz.tasteProfile')}</h1>
      <div className="spacer" />
      <Button block onClick={() => navigate('/onboarding/done', { replace: true })}>{t('app.next')}</Button>
    </main>
  );
}
