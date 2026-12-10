// Household Warm components: Button, Chip, Segmented, ListRow, Section,
// Checkbox, Switch, Avatar, Screen, Field, SearchField, Stepper, ProgressBar,
// Sheet, SheetHeader, Toast and confirmation sheets.

import { useEffect, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type CSSProperties, type ReactNode, type Ref } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useNavigate } from 'react-router';
import { useI18n } from '../i18n/index.tsx';
import { Icon } from './Icon.tsx';

/**
 * One `primary` per screen. `secondary` is the alternative under it, `iris`
 * an action aimed at the partner, `sage` the compact action of a groceries
 * card, `text` a tertiary link and `danger` a destructive text button.
 */
type ButtonVariant = 'primary' | 'dark' | 'secondary' | 'iris' | 'sage' | 'text' | 'danger';

export function Button({
  variant = 'primary',
  block,
  small,
  className = '',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; block?: boolean; small?: boolean }) {
  const cls = ['btn', `btn--${variant}`, block && 'btn--block', small && 'btn--small', className].filter(Boolean).join(' ');
  return <button type="button" className={cls} {...rest} />;
}

/**
 * Chips are for choosing. `dashed`: a value not set yet or an entry to more
 * options; `suggested`: a value the app filled in; `fact`: a recipe fact
 * (time, difficulty, kcal, protein), read-only.
 */
export function Chip({
  pressed,
  onClick,
  children,
  onRemove,
  removeLabel,
  variant,
}: {
  pressed?: boolean;
  onClick?: () => void;
  children: ReactNode;
  onRemove?: () => void;
  removeLabel?: string;
  variant?: 'dashed' | 'suggested' | 'fact';
}) {
  const cls = `chip${variant ? ` chip--${variant}` : ''}`;
  if (variant === 'fact') return <span className={cls}>{children}</span>;
  if (onRemove) {
    return (
      <span className={pressed ? `${cls} chip--on` : cls}>
        {children}
        <button type="button" className="chip__remove" onClick={onRemove} aria-label={removeLabel}>
          <Icon name="x" size={16} />
        </button>
      </span>
    );
  }
  return (
    <button type="button" className={cls} aria-pressed={pressed ?? false} onClick={onClick}>
      {children}
    </button>
  );
}

/** Read-only state. Colour by meaning: success (sage) = at home, accent = to buy, iris = about the partner, warning (star) = indispensable. */
export function Tag({ children, tone }: { children: ReactNode; tone?: 'success' | 'warning' | 'accent' | 'iris' }) {
  return <span className={`chip chip--tag${tone ? ` chip--${tone}` : ''}`}>{children}</span>;
}

/**
 * One row of a `.list`: an optional leading icon or avatar, a title and a
 * line of detail, then trailing controls or a chevron. A link with `to`, a
 * button with `onClick`, otherwise a plain row (its controls are in `trailing`).
 */
export function ListRow({
  icon,
  title,
  meta,
  to,
  state,
  onClick,
  trailing,
  chevron = !!to,
  accent,
  className = '',
  role,
  selected,
  value,
  tile,
}: {
  icon?: ReactNode;
  title: ReactNode;
  meta?: ReactNode;
  to?: string;
  /** Router state for `to`, e.g. `{ back: '/' }` to override the next screen's back target. */
  state?: unknown;
  onClick?: () => void;
  trailing?: ReactNode;
  chevron?: boolean;
  /** Accent-coloured, for an action row such as "Invite someone". */
  accent?: boolean;
  className?: string;
  role?: 'option' | 'listitem';
  selected?: boolean;
  /** A muted value before the chevron ("17:30", "14 articles"). */
  value?: ReactNode;
  /** Puts the icon in a 34px tile in this section colour (settings rows). */
  tile?: 'accent' | 'sage' | 'iris' | 'plain';
}) {
  const cls = ['list-row', accent && 'list-row--accent', className].filter(Boolean).join(' ');
  const body = (
    <>
      {icon && (tile ? <span className={`icon-tile icon-tile--${tile}`}>{icon}</span> : <span className="list-row__icon">{icon}</span>)}
      <span className="list-row__main">
        <span className="list-row__title">{title}</span>
        {meta && <span className="list-row__meta">{meta}</span>}
      </span>
      {value != null && <span className="list-row__value">{value}</span>}
      {trailing}
      {chevron && <span className="chevron"><Icon name="chevron" size={18} /></span>}
    </>
  );
  if (to) return <Link to={to} state={state} className={cls}>{body}</Link>;
  if (onClick) {
    return (
      <button type="button" className={cls} onClick={onClick} role={role}
        aria-selected={role === 'option' ? (selected ?? false) : undefined}>
        {body}
      </button>
    );
  }
  return <div className={cls} role={role}>{body}</div>;
}

/**
 * "Create “…”": the last row of a results list, when nothing matches exactly.
 * Tinted so it reads as an action rather than one more result. In a
 * `role="list"` it needs `role="listitem"`, which wraps the button.
 */
export function CreateRow({ title, meta, onClick, chevron, role }: {
  title: string;
  meta?: string;
  onClick: () => void;
  chevron?: boolean;
  role?: 'option' | 'listitem';
}) {
  const row = (
    <ListRow className="list-row--create" role={role === 'option' ? role : undefined} icon={<Icon name="squarePlus" />}
      title={title} meta={meta} onClick={onClick} chevron={chevron} trailing={chevron ? undefined : <Icon name="plus" size={20} />} />
  );
  return role === 'listitem' ? <div role="listitem" className="list-item">{row}</div> : row;
}

/** A labelled part of a screen: the small uppercase label, an optional hint, then its content. */
export function Section({ label, hint, action, children, flush, motion }: {
  label: string;
  hint?: string;
  /** A small button on the label's line, e.g. "Add to list". */
  action?: ReactNode;
  children: ReactNode;
  /** No space above the label, e.g. the first section in a card or sheet. */
  flush?: boolean;
  /** A name for the label while things move within the screen (navMotion.ts, withMotion), so it glides rather than crossfades. */
  motion?: string;
}) {
  const named = motion ? { className: 'vt-move', style: { '--vt': motion } as CSSProperties } : {};
  return (
    <section className={`section${flush ? ' section--flush' : ''}`}>
      {action ? (
        <div className="section__head" {...named}>
          <h2 className="section-label">{label}</h2>
          {action}
        </div>
      ) : <h2 className={`section-label${motion ? ' vt-move' : ''}`} style={named.style}>{label}</h2>}
      {hint && <p className="section-hint">{hint}</p>}
      {children}
    </section>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Checkbox({
  checked,
  onChange,
  label,
  color,
  disabled,
  ring,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  color?: string;
  disabled?: boolean;
  /** A 24px box with a muted ring that reads on white (the grocery list), not the faint default. */
  ring?: boolean;
}) {
  return (
    <button
      type="button"
      className="checkbox-hit"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    >
      <span className={ring ? 'checkbox checkbox--ring' : 'checkbox'} aria-checked={checked}
        style={color ? ({ '--check-color': color } as React.CSSProperties) : undefined}>
        {checked && <Icon name="check" size={ring ? 14 : 16} strokeWidth={ring ? 2.6 : 3} />}
      </span>
    </button>
  );
}

export function Switch({ checked, onChange, label, disabled }: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button type="button" role="switch" className="switch" aria-checked={checked} aria-label={label} disabled={disabled}
      onClick={() => onChange(!checked)}>
      <span className="switch__knob" />
    </button>
  );
}

export function Avatar({ name, color, size }: { name: string; color: string; size?: 'sm' | 'lg' }) {
  return (
    <span className={`avatar${size ? ` avatar--${size}` : ''}`} style={{ background: color }} aria-hidden>
      {(name || '?').slice(0, 1).toUpperCase()}
    </span>
  );
}

export function Screen({
  title,
  subtitle,
  back,
  right,
  plain,
  className = '',
  children,
}: {
  title?: string;
  subtitle?: string;
  back?: boolean | string;
  right?: ReactNode;
  plain?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const navigate = useNavigate();
  const { t } = useI18n();
  // A link can override the back target via router state, e.g. `state={{ back: '/' }}`,
  // and pass `backState` along so that screen keeps its own back target in turn.
  const routed = useLocation().state as { back?: string; backState?: unknown } | null;
  const target = routed?.back ?? back;
  return (
    <main className={`screen${plain ? ' screen--plain' : ''}${className ? ` ${className}` : ''}`}>
      {(back || right) && (
        <div className="screen__bar">
          {back ? (
            <button
              type="button"
              className="icon-btn icon-btn--filled"
              aria-label={t('app.back')}
              onClick={() => (typeof target === 'string' ? navigate(target, { state: routed?.backState }) : navigate(-1))}
            >
              <Icon name="back" />
            </button>
          ) : (
            <span />
          )}
          {right}
        </div>
      )}
      {title && <h1 className="screen__title">{title}</h1>}
      {subtitle && <p className="screen__subtitle">{subtitle}</p>}
      {children}
    </main>
  );
}

/** The bar of a full-screen mode (cooking, swiping): close on the left, what's on screen in the middle. */
export function ModeBar({ title, onClose }: { title: ReactNode; onClose: () => void }) {
  const { t } = useI18n();
  return (
    <div className="screen__bar">
      <button type="button" className="icon-btn" aria-label={t('app.close')} onClick={onClose}><Icon name="x" /></button>
      <span className="headline">{title}</span>
      <span className="screen__bar-end" />
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="field">
      <span className="field__label">{label}</span>
      {children}
      {hint && <span className="small muted">{hint}</span>}
    </label>
  );
}

/** The search box: a magnifier, the field, Enter to pick the first result. */
export function SearchField({
  value,
  onChange,
  placeholder,
  label,
  onEnter,
  onFocus,
  autoFocus,
  inputRef,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  label: string;
  onEnter?: () => void;
  onFocus?: () => void;
  autoFocus?: boolean;
  inputRef?: Ref<HTMLInputElement>;
}) {
  return (
    <label className="input search-field">
      <Icon name="search" size={18} />
      <input ref={inputRef} type="search" value={value} placeholder={placeholder} aria-label={label}
        autoComplete="off" enterKeyHint="done" autoFocus={autoFocus} onFocus={onFocus}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && onEnter) { e.preventDefault(); onEnter(); } }} />
    </label>
  );
}

/** A thin bar filled to value / max. `reserve` keeps its space while it is empty. */
export function ProgressBar({ value, max, label, reserve }: { value: number; max: number; label?: string; reserve?: boolean }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div className="progress" role={label ? 'progressbar' : undefined} aria-label={label} aria-hidden={label ? undefined : true}
      aria-valuemin={label ? 0 : undefined} aria-valuemax={label ? max : undefined} aria-valuenow={label ? value : undefined}
      style={reserve && value === 0 ? { visibility: 'hidden' } : undefined}>
      <div style={{ width: `${pct}%` }} />
    </div>
  );
}

export function Stepper({
  value,
  onChange,
  step,
  min,
  max,
  unit,
  label,
}: {
  value: number;
  onChange: (v: number) => void;
  step: number;
  min: number;
  max: number;
  unit: string;
  label: string;
}) {
  return (
    <div className="stepper card" role="group" aria-label={label}>
      <button type="button" className="icon-btn icon-btn--filled" aria-label={`${label} −`}
        onClick={() => onChange(Math.max(min, value - step))}>
        <Icon name="down" />
      </button>
      <div className="center">
        <div className="small muted">{label}</div>
        <div className="stepper__value">
          {value} <span className="small muted">{unit}</span>
        </div>
      </div>
      <button type="button" className="icon-btn icon-btn--filled" aria-label={`${label} +`}
        onClick={() => onChange(Math.min(max, value + step))}>
        <Icon name="up" />
      </button>
    </div>
  );
}

let scrollLocks = 0;

/** Freezes the page behind open sheets: .scroller is the app's scroller. */
function useScrollLock(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const scroller = document.querySelector<HTMLElement>('.scroller');
    if (scrollLocks++ === 0 && scroller) scroller.style.overflow = 'hidden';
    return () => {
      if (--scrollLocks === 0 && scroller) scroller.style.overflow = '';
    };
  }, [active]);
}

/** Dragged this far down (px), or flicked faster than this (px/ms), the sheet closes. */
const SHEET_CLOSE_DISTANCE = 120;
const SHEET_CLOSE_SPEED = 0.6;

/** Moving between a sheet's pages: the same curve as its slide up. */
const SHEET_PAGE_MOTION: KeyframeAnimationOptions = { duration: 280, easing: 'cubic-bezier(0.2, 0.9, 0.3, 1)' };

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

export function Sheet({ open, onClose, children, label, className = '', depth = 0 }: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  label: string;
  /** e.g. sheet--fixed: full height whatever the content. */
  className?: string;
  /**
   * Which page of the sheet is showing, for a sheet that opens a page of its
   * own (a "Don't eat" list inside a person's sheet): 0 is the first. When it
   * changes, the sheet grows or shrinks to the new page, which slides in from
   * the right going deeper and from the left coming back.
   */
  depth?: number;
}) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useScrollLock(open);

  // Stays on screen after `open` turns false, until it has slid down. What
  // it showed is kept for that time: callers often empty it as they close it.
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  const closing = mounted && !open;
  const shownChildren = useRef(children);
  if (open) shownChildren.current = children;
  useEffect(() => {
    if (!closing) return;
    // In case animationend never comes (an animation the browser skipped).
    const timer = window.setTimeout(() => setMounted(false), 400);
    return () => window.clearTimeout(timer);
  }, [closing]);

  // Between pages. The height the sheet had is measured after every commit,
  // so the new page can grow or shrink it from there.
  const shown = useRef({ open, depth, height: 0 });
  useLayoutEffect(() => {
    const sheet = sheetRef.current;
    const before = shown.current;
    shown.current = { open, depth, height: sheet?.offsetHeight ?? 0 };
    if (!sheet || !open || !before.open || before.depth === depth || reducedMotion()) return;
    sheet.scrollTop = 0;
    const height = sheet.offsetHeight;
    if (before.height && before.height !== height) {
      sheet.animate([{ height: `${before.height}px` }, { height: `${height}px` }], SHEET_PAGE_MOTION);
    }
    const from = depth > before.depth ? 40 : -40;
    for (const page of sheet.children) {
      if (page.classList.contains('sheet__grabber')) continue;
      page.animate([{ opacity: 0, transform: `translateX(${from}px)` }, { opacity: 1, transform: 'none' }], SHEET_PAGE_MOTION);
    }
  });

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  // Swipe down to close: from the top of the sheet's content, a downward drag
  // moves the sheet instead of scrolling it. Non-passive listeners, so the
  // drag can stop the page from scrolling underneath.
  useEffect(() => {
    const sheet = sheetRef.current;
    if (!open || !sheet) return;
    let startY = 0;
    let dy = 0;
    // Recent positions, to measure the flick at the end of the drag.
    let samples: { y: number; t: number }[] = [];
    let dragging = false;
    let atTop = false;
    const place = (y: number, animate: boolean) => {
      sheet.style.transition = animate ? 'transform 0.22s ease' : 'none';
      sheet.style.transform = y ? `translate(-50%, ${y}px)` : '';
      if (backdropRef.current) backdropRef.current.style.opacity = y ? String(Math.max(0, 1 - y / 400)) : '';
    };
    const onStart = (e: TouchEvent) => {
      startY = e.touches[0].clientY;
      samples = [{ y: startY, t: e.timeStamp }];
      dy = 0;
      dragging = false;
      atTop = sheet.scrollTop <= 0;
    };
    const onMove = (e: TouchEvent) => {
      dy = e.touches[0].clientY - startY;
      samples = [...samples.filter((s) => e.timeStamp - s.t < 100), { y: e.touches[0].clientY, t: e.timeStamp }];
      if (!dragging && atTop && dy > 6) dragging = true;
      if (!dragging) return;
      e.preventDefault();
      place(Math.max(0, dy), false);
    };
    const onEnd = () => {
      if (!dragging) return;
      dragging = false;
      const first = samples[0];
      const last = samples[samples.length - 1];
      const speed = (last.y - first.y) / Math.max(16, last.t - first.t);
      if (dy > SHEET_CLOSE_DISTANCE || speed > SHEET_CLOSE_SPEED) {
        place(sheet.offsetHeight, true);
        window.setTimeout(() => closeRef.current(), 180);
      } else {
        place(0, true);
      }
    };
    sheet.addEventListener('touchstart', onStart, { passive: true });
    sheet.addEventListener('touchmove', onMove, { passive: false });
    sheet.addEventListener('touchend', onEnd);
    sheet.addEventListener('touchcancel', onEnd);
    return () => {
      sheet.removeEventListener('touchstart', onStart);
      sheet.removeEventListener('touchmove', onMove);
      sheet.removeEventListener('touchend', onEnd);
      sheet.removeEventListener('touchcancel', onEnd);
    };
  }, [open]);

  if (!mounted) return null;
  // On <body>, so a sheet opened from inside another (a keypad over the
  // usuals) isn't positioned against the first one's transform.
  return createPortal(
    <>
      <div className={`sheet-backdrop${closing ? ' sheet-backdrop--closing' : ''}`} ref={backdropRef}
        onClick={closing ? undefined : onClose} />
      <div className={`sheet${closing ? ' sheet--closing' : ''} ${className}`} ref={sheetRef} role="dialog"
        aria-modal={!closing} aria-hidden={closing || undefined} aria-label={label}
        onAnimationEnd={(e) => { if (closing && e.target === e.currentTarget) setMounted(false); }}>
        <div className="sheet__grabber" />
        {open ? children : shownChildren.current}
      </div>
    </>,
    document.body,
  );
}

/** The title of a sheet and an optional line under it. */
export function SheetHeader({ title, subtitle, action }: {
  title: ReactNode;
  subtitle?: ReactNode;
  /** On the title's line, e.g. "OK" for a list that only selects. */
  action?: ReactNode;
}) {
  return (
    <header className={`sheet__header${action ? ' sheet__header--row' : ''}`}>
      <div>
        <h2 className="title2">{title}</h2>
        {subtitle && <p className="muted">{subtitle}</p>}
      </div>
      {action}
    </header>
  );
}

/** The top of a tab screen: an overline, the large title, and something on the right (avatars, a + button). */
export function TabHeader({ overline, title, right }: { overline?: ReactNode; title: string; right?: ReactNode }) {
  return (
    <header className="tab-header">
      <div className="tab-header__text">
        {overline && <span className="tab-header__overline">{overline}</span>}
        <h1 className="tab-header__title">{title}</h1>
      </div>
      {right}
    </header>
  );
}

/** A heading inside a scrolling page, with an optional count badge ("Ingrédients 9"). */
export function SectionHeading({ children, count, action }: { children: ReactNode; count?: number; action?: ReactNode }) {
  return (
    <div className="section-heading">
      <h2 className="t-section m-0">{children}</h2>
      {count != null && <span className="count-badge">{count}</span>}
      {action && <span className="spacer" />}
      {action}
    </div>
  );
}

/** Overlapping avatars of the household, you first. */
export function AvatarPair({ people }: { people: { id: string; name: string; color: string }[] }) {
  return (
    <span className="avatars">
      {people.map((p) => <Avatar key={p.id} name={p.name} color={p.color} />)}
    </span>
  );
}

interface ConfirmOptions {
  /** The button that goes ahead, e.g. "Leave". */
  confirmLabel: string;
  /** A line under the question. */
  detail?: string;
}

let confirmImpl: ((question: string, opts: ConfirmOptions) => Promise<boolean>) | null = null;

/**
 * Asks before something that can't be undone (things that can be undone get
 * an Undo toast instead). Resolves true when the person goes ahead.
 */
export function confirmSheet(question: string, opts: ConfirmOptions): Promise<boolean> {
  return confirmImpl ? confirmImpl(question, opts) : Promise.resolve(false);
}

export function ConfirmHost() {
  const { t } = useI18n();
  const [current, setCurrent] = useState<{ question: string; opts: ConfirmOptions; resolve: (ok: boolean) => void } | null>(null);
  useEffect(() => {
    confirmImpl = (question, opts) => new Promise((resolve) => setCurrent({ question, opts, resolve }));
    return () => {
      confirmImpl = null;
    };
  }, []);
  const answer = (ok: boolean) => {
    current?.resolve(ok);
    setCurrent(null);
  };
  return (
    <Sheet open={!!current} onClose={() => answer(false)} label={current?.question ?? ''}>
      {current && (
        <>
          <SheetHeader title={current.question} subtitle={current.opts.detail} />
          <div className="stack sheet__actions">
            <Button block variant="danger" onClick={() => answer(true)}>{current.opts.confirmLabel}</Button>
            <Button block variant="secondary" onClick={() => answer(false)}>{t('app.cancel')}</Button>
          </div>
        </>
      )}
    </Sheet>
  );
}

interface ToastOptions {
  /** A button in the toast, e.g. Undo or Retry; tapping it closes the toast. */
  action?: { label: string; onClick: () => void };
  /** How long it stays, in ms. */
  duration?: number;
}

let showToastImpl: ((msg: string, opts: ToastOptions) => void) | null = null;
let hideToastImpl: ((msg: string) => void) | null = null;

/** Shows a short confirmation at the top of the screen. */
export function toast(msg: string, opts: ToastOptions = {}) {
  showToastImpl?.(msg, opts);
}

/** Hides the toast showing now, if its message is `msg`. */
export function dismissToast(msg: string) {
  hideToastImpl?.(msg);
}

export function ToastHost() {
  const [current, setCurrent] = useState<{ msg: string; opts: ToastOptions; id: number; leaving?: boolean } | null>(null);
  // Hiding first plays the toast's exit; animationend then removes it.
  const leave = () => setCurrent((c) => (c ? { ...c, leaving: true } : c));
  useEffect(() => {
    let timer: number | undefined;
    hideToastImpl = (msg) => setCurrent((c) => (c?.msg === msg ? { ...c, leaving: true } : c));
    showToastImpl = (msg, opts) => {
      // A new id restarts the entrance when one toast replaces another.
      setCurrent({ msg, opts, id: Date.now() });
      window.clearTimeout(timer);
      timer = window.setTimeout(leave, opts.duration ?? (opts.action ? 5000 : 2400));
    };
    return () => {
      showToastImpl = null;
      hideToastImpl = null;
      window.clearTimeout(timer);
    };
  }, []);
  if (!current) return null;
  const { msg, opts, leaving, id } = current;
  return (
    <div key={id} className={`toast${opts.action ? ' toast--action' : ''}${leaving ? ' toast--leaving' : ''}`} role="status" aria-live="polite"
      onAnimationEnd={() => { if (leaving) setCurrent((c) => (c?.leaving ? null : c)); }}>
      <span>{msg}</span>
      {opts.action && (
        <button type="button" className="toast__action" disabled={leaving} onClick={() => {
          leave();
          opts.action!.onClick();
        }}>
          {opts.action.label}
        </button>
      )}
    </div>
  );
}

export function Spinner() {
  const { t } = useI18n();
  return <div className="spinner" role="progressbar" aria-label={t('app.loading')} />;
}

/** Emoji placeholder for recipes without a photo, stable per title. */
export function recipeEmoji(title: string, tags: string[] = []): string {
  const t = `${title} ${tags.join(' ')}`.toLowerCase();
  const table: [RegExp, string][] = [
    [/curry|dal|dahl/, '🍛'], [/taco|burrito|mexic/, '🌮'], [/pasta|linguine|spaghetti|pâtes|penne/, '🍝'],
    [/salmon|saumon|cod|cabillaud|fish|poisson/, '🐟'], [/prawn|crevette|shrimp/, '🍤'], [/soup|soupe/, '🍲'],
    [/salad|salade|bowl/, '🥗'], [/egg|œuf|oeuf|omelette|shakshuka/, '🍳'], [/chicken|poulet/, '🍗'],
    [/beef|bœuf|boeuf|steak/, '🥩'], [/pork|porc/, '🥓'], [/tofu|noodle|nouille|stir/, '🥢'],
    [/pizza/, '🍕'], [/burger/, '🍔'], [/rice|riz|risotto/, '🍚'], [/veg|légume|au four|oven/, '🥘'],
  ];
  return table.find(([re]) => re.test(t))?.[1] ?? '🍽️';
}

/** The photo's URL when it can be shown: absolute URLs, or photos served by the app itself ("/recipe-photos/…"). */
export function photoUrl(path: string | null): string | null {
  return path && /^(https?:\/\/|blob:|\/(?!\/))/.test(path) ? path : null;
}

export function imageStyle(path: string | null): React.CSSProperties | undefined {
  const url = photoUrl(path);
  return url ? { backgroundImage: `url("${url.replace(/"/g, '%22')}")` } : undefined;
}

/** The small copy of a seed photo (scripts/make_thumbnails.py); other photos as they are. */
export function thumbUrl(path: string | null): string | null {
  return photoUrl(path)?.replace(/^\/recipe-photos\/(?!thumb\/)/, '/recipe-photos/thumb/') ?? null;
}

/** Photo for grids and lists: a thumbnail, fetched only when scrolled near. */
export function RecipeThumb({ recipe }: { recipe: { title: string; tags: string[]; image_path: string | null } }) {
  const src = thumbUrl(recipe.image_path);
  return src ? <img src={src} alt="" loading="lazy" decoding="async" /> : <span aria-hidden>{recipeEmoji(recipe.title, recipe.tags)}</span>;
}
