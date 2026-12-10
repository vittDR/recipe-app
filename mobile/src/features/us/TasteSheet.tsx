// "I like…" / "I avoid…" (the web app's components/TasteSheet.tsx, logic in
// @web/lib/tasteSheet.ts): a search, suggested chips in three groups, "Done · 3".
import { View } from 'react-native';
import { useI18n } from '@platform/i18n';
import { useTasteSheet, type TasteItem, type TasteVerdict } from '@web/lib/tasteSheet.ts';
import type { TasteRule } from '@web/lib/types.ts';
import { Button, Chip, SearchField, Sheet, SheetHeader, T } from '@/components/ui.tsx';
import { ChipRow } from '@/features/onboarding/Step.tsx';
import { space } from '@/theme/index.tsx';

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
    <Chip key={x.key} pressed={s.isOn(x)} onPress={() => s.toggle(x)}
      icon={s.isOn(x) ? (verdict === 'love' ? 'heart' : 'ban') : undefined}>{x.label}</Chip>
  );
  return (
    <Sheet open={kind !== null} onClose={onClose} label={title} full>
      <SheetHeader title={title} />
      <View style={{ gap: space(5) }}>
        <SearchField value={s.query} onChange={s.setQuery} placeholder={t('us.tasteSearch')} label={title}
          onEnter={() => s.results[0] && s.toggle(s.results[0])} />
        {s.results.length > 0 && <ChipRow>{s.results.map(chip)}</ChipRow>}
        {s.sections.map((sec) => sec.items.length > 0 && (
          <View key={sec.key} style={{ gap: space(3) }}>
            <T v="label" color="muted">{sec.label}</T>
            <ChipRow>{sec.items.map(chip)}</ChipRow>
          </View>
        ))}
        <Button block disabled={s.busy} onPress={() => void done()}>
          {s.count > 0 ? t('us.doneCount', { count: s.count }) : t('app.done')}
        </Button>
      </View>
    </Sheet>
  );
}
