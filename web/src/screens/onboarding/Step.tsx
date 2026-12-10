// The frame of an onboarding screen: back, the progress bar and "Skip" in
// the top bar, a question as the title, one optional subtitle, and one
// terracotta button at the bottom.
import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { Icon } from '../../components/Icon.tsx';
import { Button } from '../../components/ui.tsx';
import { useI18n } from '../../i18n/index.tsx';

/** Where the bar stood on the screen before, so the next one grows from there. */
let shownFill = 0;

/**
 * One continuous bar from Profile to Notifications: filled to index / count
 * (Profile is 0, the last step full), growing from the previous step's fill
 * over 250ms (the CSS turns it off for reduced motion).
 */
function ProgressBar({ index, count }: { index: number; count: number }) {
  const { t } = useI18n();
  const target = count > 0 ? Math.min(1, Math.max(0, index / count)) : 0;
  const [fill, setFill] = useState(shownFill);
  useEffect(() => {
    shownFill = target;
    const frame = requestAnimationFrame(() => setFill(target));
    return () => cancelAnimationFrame(frame);
  }, [target]);
  return (
    <div className="ob__progress" role="progressbar" aria-valuemin={0} aria-valuemax={count} aria-valuenow={index}
      aria-label={t('ob.progress', { n: index + 1, total: count + 1 })}>
      <i style={{ width: `${fill * 100}%` }} />
    </div>
  );
}

/** Back (a 44px circle), the progress bar and an action on the right ("Skip"). */
export function StepBar({ back = true, progress, right }: {
  back?: boolean | string | (() => void);
  progress?: { index: number; count: number };
  right?: ReactNode;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  return (
    <div className="ob__bar">
      {back ? (
        <button type="button" className="icon-btn icon-btn--filled ob__back" aria-label={t('app.back')}
          onClick={() => (typeof back === 'function' ? back() : typeof back === 'string' ? navigate(back) : navigate(-1))}>
          <Icon name="back" />
        </button>
      ) : <span className="ob__bar-gap" />}
      {progress && <ProgressBar {...progress} />}
      {right ?? (progress ? <span className="ob__bar-gap" /> : null)}
    </div>
  );
}

export function Step({
  title,
  subtitle,
  overline,
  progress,
  back = true,
  onSkip,
  action,
  footer,
  children,
  className = '',
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  overline?: ReactNode;
  /** Where this step sits on the bar: index out of count (lib/setup.ts headerProgress); none outside the flow. */
  progress?: { index: number; count: number };
  /** true: go back in history; a path: go there; a function: call it; false: no back button. */
  back?: boolean | string | (() => void);
  /** Shows "Skip" in the top bar: only on steps that have a default. */
  onSkip?: () => void;
  /** The bottom button: "Continuer" unless given a label. */
  action?: { label?: ReactNode; onClick: () => void; disabled?: boolean; icon?: ReactNode };
  /** Under the bottom button (a text link). */
  footer?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  const { t } = useI18n();
  return (
    <main className={`screen screen--plain ob ${className}`}>
      <StepBar back={back} progress={progress}
        right={onSkip && <button type="button" className="ob__skip" onClick={onSkip}>{t('ob.skip')}</button>} />
      {overline && <span className="ob__overline">{overline}</span>}
      <h1 className="ob__title">{title}</h1>
      {subtitle && <p className="ob__subtitle">{subtitle}</p>}
      {children}
      <div className="spacer spacer--gap" />
      {action && (
        <Button block onClick={action.onClick} disabled={action.disabled}>
          {action.icon}{action.label ?? t('app.continue')}
        </Button>
      )}
      {footer}
    </main>
  );
}
