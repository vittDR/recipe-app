// "I like…" / "I avoid…" (lib/tasteSheet.ts): a search, suggested chips in
// three groups, "Done · 3".
import { useI18n } from '../i18n/index.tsx';
import { useTasteSheet, type TasteItem, type TasteVerdict } from '../lib/tasteSheet.ts';
import type { TasteRule } from '../lib/types.ts';
import { Icon } from './Icon.tsx';
import { Button, Chip, SearchField, Sheet, SheetHeader } from './ui.tsx';

export function TasteSheet({ kind, rules, onClose, onSaved }: {
  /** Which sheet is open; null: closed. */
  kind: TasteVerdict | null;
  rules: TasteRule[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useI18n();
  const verdict = kind ?? 'love';
  const s = useTasteSheet(verdict, rules, kind !== null);
  const title = t(verdict === 'love' ? 'us.like' : 'us.avoid');
  const done = async () => {
    if (!(await s.commit())) return;
    onSaved();
    onClose();
  };
  const chip = (x: TasteItem) => (
    <Chip key={x.key} pressed={s.isOn(x)} onClick={() => s.toggle(x)}>
      {s.isOn(x) && <Icon name={verdict === 'love' ? 'heart' : 'ban'} filled={verdict === 'love'} size={14} />}
      {x.label}
    </Chip>
  );
  return (
    <Sheet open={kind !== null} onClose={onClose} label={title} className="sheet--fixed taste-sheet">
      <SheetHeader title={title} />
      <div className="stack stack--lg">
        <SearchField value={s.query} onChange={s.setQuery} placeholder={t('us.tasteSearch')} label={title}
          onEnter={() => s.results[0] && s.toggle(s.results[0])} />
        {s.results.length > 0 && <div className="chips">{s.results.map(chip)}</div>}
        {s.sections.map((sec) => sec.items.length > 0 && (
          <section key={sec.key} className="stack stack--sm">
            <h3 className="t-label muted m-0">{sec.label}</h3>
            <div className="chips">{sec.items.map(chip)}</div>
          </section>
        ))}
      </div>
      <div className="sheet__actions taste-sheet__done">
        <Button block disabled={s.busy} onClick={() => void done()}>
          {s.count > 0 ? t('us.doneCount', { count: s.count }) : t('app.done')}
        </Button>
      </div>
    </Sheet>
  );
}
