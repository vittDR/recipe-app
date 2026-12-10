import { useState } from 'react';
import { useI18n } from '../i18n/index.tsx';
import { Icon } from './Icon.tsx';

/** Steps one at a time: type a step and add it; edit, move or remove the ones already there. */
/** Keys for the steps: they move, so their index can't be their key. */
let seq = 0;
const newKey = () => ++seq;

export function StepEditor({ steps, onChange }: { steps: string[]; onChange: (steps: string[]) => void }) {
  const { t } = useI18n();
  const [draft, setDraft] = useState('');
  const [keys, setKeys] = useState<number[]>(() => steps.map(newKey));
  // Steps replaced from outside (an import, a new draft): new keys.
  if (keys.length !== steps.length) setKeys(steps.map(newKey));

  const change = (next: string[], nextKeys: number[]) => {
    setKeys(nextKeys);
    onChange(next);
  };
  const add = () => {
    const text = draft.trim();
    if (!text) return;
    change([...steps, text], [...keys, newKey()]);
    setDraft('');
  };
  const edit = (i: number, text: string) => onChange(steps.map((s, j) => (j === i ? text : s)));
  const move = (i: number, by: -1 | 1) => {
    const next = [...steps];
    const nextKeys = [...keys];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    [nextKeys[i], nextKeys[i + by]] = [nextKeys[i + by], nextKeys[i]];
    change(next, nextKeys);
  };
  const remove = (i: number) => change(steps.filter((_, j) => j !== i), keys.filter((_, j) => j !== i));

  return (
    <div className="stack">
      {steps.length > 0 && (
        <ol className="list step-list">
          {steps.map((s, i) => (
            <li key={keys[i] ?? i} className="list-row step-list__row">
              <span className="headline muted step-list__n">{i + 1}</span>
              <textarea className="input step-input" rows={2} value={s} aria-label={t('steps.step', { n: i + 1 })}
                onChange={(e) => edit(i, e.target.value)} onBlur={() => !s.trim() && remove(i)} />
              <div className="step-list__tools">
                <button type="button" className="icon-btn" aria-label={t('steps.up')} disabled={i === 0} onClick={() => move(i, -1)}><Icon name="up" size={18} /></button>
                <button type="button" className="icon-btn" aria-label={t('steps.down')} disabled={i === steps.length - 1} onClick={() => move(i, 1)}><Icon name="down" size={18} /></button>
                <button type="button" className="icon-btn" aria-label={t('steps.remove')} onClick={() => remove(i)}><Icon name="trash" size={18} /></button>
              </div>
            </li>
          ))}
        </ol>
      )}
      <div className="row">
        <textarea className="input step-input" rows={2} value={draft} placeholder={t('steps.addPlaceholder', { n: steps.length + 1 })}
          aria-label={t('steps.add')} onChange={(e) => setDraft(e.target.value)}
          // Enter adds the step; Shift+Enter starts a new line in it.
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); add(); } }} />
        <button type="button" className="icon-btn icon-btn--filled" aria-label={t('steps.add')} disabled={!draft.trim()} onClick={add}>
          <Icon name="plus" />
        </button>
      </div>
    </div>
  );
}
