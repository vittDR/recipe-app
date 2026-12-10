// Steps one at a time, as on the web (web/src/components/StepEditor.tsx):
// type a step and add it; edit, move or remove the ones already there.
import { useState } from 'react';
import { View } from 'react-native';
import { useI18n } from '@platform/i18n';
import { IconButton, Input, List, Press, T, Icon } from '@/components/ui.tsx';
import { space, useTheme } from '@/theme/index.tsx';

/** Keys for the steps: they move, so their index can't be their key. */
let seq = 0;
const newKey = () => ++seq;

export function StepEditor({ steps, onChange }: { steps: string[]; onChange: (steps: string[]) => void }) {
  const { t } = useI18n();
  const { c, shadow } = useTheme();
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
  const tool = (name: 'up' | 'down' | 'trash', label: string, onPress: () => void, disabled?: boolean) => (
    <View style={{ opacity: disabled ? 0.3 : 1 }} pointerEvents={disabled ? 'none' : 'auto'}>
      <IconButton name={name} size={18} label={label} onPress={onPress} />
    </View>
  );

  return (
    <View style={{ gap: space(4) }}>
      {steps.length > 0 && (
        <List>
          {steps.map((s, i) => (
            <View key={keys[i] ?? i} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space(3), paddingVertical: space(3), paddingLeft: space(5), paddingRight: space(2) }}>
              <T v="headline" color="muted" style={{ width: 20, marginTop: space(4) }}>{i + 1}</T>
              <Input multiline value={s} accessibilityLabel={t('steps.step', { n: i + 1 })}
                onChangeText={(text) => edit(i, text)} onBlur={() => !s.trim() && remove(i)}
                style={{ flex: 1, minHeight: 64, boxShadow: undefined, backgroundColor: c.sunken, textAlignVertical: 'top' }} />
              <View>
                {tool('up', t('steps.up'), () => move(i, -1), i === 0)}
                {tool('down', t('steps.down'), () => move(i, 1), i === steps.length - 1)}
                {tool('trash', t('steps.remove'), () => remove(i))}
              </View>
            </View>
          ))}
        </List>
      )}
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space(3) }}>
        {/* Return adds the step. */}
        <Input multiline submitBehavior="submit" returnKeyType="done" value={draft} placeholder={t('steps.addPlaceholder', { n: steps.length + 1 })}
          accessibilityLabel={t('steps.add')} onChangeText={setDraft} onSubmitEditing={add}
          style={{ flex: 1, minHeight: 64, textAlignVertical: 'top' }} />
        <Press accessibilityLabel={t('steps.add')} disabled={!draft.trim()} onPress={add}
          style={{ width: 44, height: 44, marginBottom: space(2), borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: draft.trim() ? c.accent : c.line, boxShadow: draft.trim() ? shadow.accent : undefined }}>
          <Icon name="plus" color={draft.trim() ? c['on-accent'] : c.faint} />
        </Press>
      </View>
    </View>
  );
}
